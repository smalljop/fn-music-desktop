const HIDDEN_STYLE_ID = 'fn-music-hidden-power-save-css';
export const PAGE_HIDDEN_CLASS = 'fn-music-page-hidden';

/**
 * 主窗口隐藏到后台时的 CSS 省电样式：
 * - 暂停所有 @keyframes 动画（唱片旋转、流体背景、液态玻璃光斑等）
 * - 关闭高耗 GPU 离屏模糊合成（backdrop-filter）
 * - 将过渡时长压缩至 0.001ms（零帧渲染且仍可正常触发 transitionend，不卡死 SPA 状态机）
 */
const HIDDEN_POWER_SAVE_CSS = `
html.${PAGE_HIDDEN_CLASS},
html.${PAGE_HIDDEN_CLASS} *,
html.${PAGE_HIDDEN_CLASS} *::before,
html.${PAGE_HIDDEN_CLASS} *::after {
  animation-play-state: paused !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
`;

const VIRTUAL_RAF_ID_BASE = 0x40000000;
/** 隐藏态低频保活节流周期（1fps），避免永久挂起或淘汰导致宿主状态机死锁 */
export const HIDDEN_RAF_INTERVAL_MS = 1000;
/** 隐藏态最多保留的待恢复 rAF 回调数，防止后台长时间运行下事件/定时器反复入队导致内存堆积与恢复卡顿 */
export const MAX_PENDING_RAF_CALLBACKS = 256;

export interface PageVisibilityControllerOptions {
  /** 主窗口初始可见性（由主进程注入，弥补 backgroundThrottling: false 下 document.hidden 不可靠的问题） */
  initialWindowVisible?: boolean;
  /** 有效隐藏态变更回调（供 DomInjector / ThemeSync / LyricCoordinator 联动） */
  onHiddenChange?: (hidden: boolean) => void;
}

/**
 * 远程页面隐藏态省电控制器：
 * - 聚合主进程窗口可见性与 Page Visibility API，准确判定页面是否处于后台隐藏态
 * - 隐藏态自动暂停高耗 CSS 动画 / backdrop-filter 并挂起 window.requestAnimationFrame 循环，
 *   在不影响后台音频播放、切歌、200ms 歌词同步与频谱采样的前提下将 GPU 与渲染开销压至最低
 */
export class PageVisibilityController {
  private windowVisible: boolean;
  private effectiveHidden = false;
  private installed = false;
  private visibilityListenerAttached = false;
  private rafPatched = false;
  private nativeRaf: typeof window.requestAnimationFrame | null = null;
  private nativeCancelRaf: typeof window.cancelAnimationFrame | null = null;
  private nextVirtualRafId = VIRTUAL_RAF_ID_BASE;
  private readonly pendingRafCallbacks = new Map<number, FrameRequestCallback>();
  private flushRafId: number | null = null;
  private hiddenRafTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly handleVisibilityChange = () => {
    this.recomputeHidden(true);
  };
  private readonly handleDomContentLoaded = () => {
    if (!this.installed) return;
    this.ensurePowerSaveStyle();
    this.syncHiddenClass();
  };

  constructor(private readonly options: PageVisibilityControllerOptions = {}) {
    this.windowVisible = options.initialWindowVisible ?? true;
  }

  install(): void {
    if (this.installed || typeof document === 'undefined' || typeof window === 'undefined') return;
    this.installed = true;

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', this.handleDomContentLoaded, { once: true });
    } else {
      this.handleDomContentLoaded();
    }

    this.patchRaf();

    if (!this.visibilityListenerAttached && typeof document.addEventListener === 'function') {
      this.visibilityListenerAttached = true;
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.recomputeHidden(false);
  }

  setWindowVisible(visible: boolean): void {
    const next = Boolean(visible);
    if (this.windowVisible === next) return;
    this.windowVisible = next;
    this.recomputeHidden(true);
  }

  isHidden(): boolean {
    return this.effectiveHidden;
  }

  dispose(): void {
    if (!this.installed) return;
    this.installed = false;

    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('DOMContentLoaded', this.handleDomContentLoaded);
      if (this.visibilityListenerAttached) {
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
        this.visibilityListenerAttached = false;
      }
    }

    if (this.flushRafId !== null && this.nativeCancelRaf) {
      this.nativeCancelRaf.call(window, this.flushRafId);
      this.flushRafId = null;
    }
    this.clearHiddenRafTimer();
    this.pendingRafCallbacks.clear();
    this.restoreRaf();

    if (typeof document !== 'undefined') {
      document.documentElement?.classList.remove(PAGE_HIDDEN_CLASS);
      document.getElementById(HIDDEN_STYLE_ID)?.remove();
    }
    this.effectiveHidden = false;
  }

  private recomputeHidden(notifyIfChanged: boolean): void {
    const docHidden = typeof document !== 'undefined' && Boolean(document.hidden);
    const nextHidden = !this.windowVisible || docHidden;
    const changed = nextHidden !== this.effectiveHidden;
    this.effectiveHidden = nextHidden;

    if (nextHidden) {
      if (this.flushRafId !== null && this.nativeCancelRaf) {
        this.nativeCancelRaf.call(window, this.flushRafId);
        this.flushRafId = null;
      }
      this.ensurePowerSaveStyle();
      if (this.pendingRafCallbacks.size > 0) {
        this.scheduleHiddenRafTick();
      }
    } else {
      this.clearHiddenRafTimer();
    }
    this.syncHiddenClass();

    if (!nextHidden && this.pendingRafCallbacks.size > 0) {
      this.scheduleFlushPendingRaf();
    }

    if (changed && notifyIfChanged) {
      this.options.onHiddenChange?.(nextHidden);
    }
  }

  private ensurePowerSaveStyle(): void {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById(HIDDEN_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = HIDDEN_STYLE_ID;
    style.textContent = HIDDEN_POWER_SAVE_CSS;
    document.head.appendChild(style);
  }

  private syncHiddenClass(): void {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.classList.toggle(PAGE_HIDDEN_CLASS, this.effectiveHidden);
  }

  private patchRaf(): void {
    if (this.rafPatched || typeof window === 'undefined') return;
    if (typeof window.requestAnimationFrame !== 'function' || typeof window.cancelAnimationFrame !== 'function') {
      return;
    }

    this.nativeRaf = window.requestAnimationFrame;
    this.nativeCancelRaf = window.cancelAnimationFrame;
    this.rafPatched = true;

    const controller = this;
    window.requestAnimationFrame = function patchedRequestAnimationFrame(
      callback: FrameRequestCallback,
    ): number {
      if (controller.effectiveHidden) {
        const virtualId = controller.nextVirtualRafId++;
        if (controller.nextVirtualRafId >= 0x7fffffff) {
          controller.nextVirtualRafId = VIRTUAL_RAF_ID_BASE;
        }
        // 容量上限保护：淘汰最早入队的过期帧回调，防止后台长时运行堆积导致恢复瞬间卡死
        if (controller.pendingRafCallbacks.size >= MAX_PENDING_RAF_CALLBACKS) {
          const oldestId = controller.pendingRafCallbacks.keys().next().value;
          if (oldestId !== undefined) {
            controller.pendingRafCallbacks.delete(oldestId);
          }
        }
        controller.pendingRafCallbacks.set(virtualId, callback);
        controller.scheduleHiddenRafTick();
        return virtualId;
      }
      return controller.nativeRaf!.call(window, callback);
    };

    window.cancelAnimationFrame = function patchedCancelAnimationFrame(handle: number): void {
      if (controller.pendingRafCallbacks.delete(handle)) {
        if (controller.pendingRafCallbacks.size === 0) {
          controller.clearHiddenRafTimer();
        }
        return;
      }
      controller.nativeCancelRaf!.call(window, handle);
    };
  }

  private restoreRaf(): void {
    if (!this.rafPatched || typeof window === 'undefined') return;
    if (this.nativeRaf) {
      window.requestAnimationFrame = this.nativeRaf;
    }
    if (this.nativeCancelRaf) {
      window.cancelAnimationFrame = this.nativeCancelRaf;
    }
    this.nativeRaf = null;
    this.nativeCancelRaf = null;
    this.rafPatched = false;
  }

  private clearHiddenRafTimer(): void {
    if (this.hiddenRafTimer !== null) {
      clearTimeout(this.hiddenRafTimer);
      this.hiddenRafTimer = null;
    }
  }

  /**
   * 隐藏态以 1fps 低频推进 rAF 队列，既保留绝大多数后台省电收益，又防止依赖 rAF 的宿主状态机死锁
   */
  private scheduleHiddenRafTick(): void {
    if (
      this.hiddenRafTimer !== null ||
      !this.effectiveHidden ||
      !this.installed ||
      this.pendingRafCallbacks.size === 0
    ) {
      return;
    }
    this.hiddenRafTimer = setTimeout(() => {
      this.hiddenRafTimer = null;
      if (!this.effectiveHidden || !this.installed) return;

      const queuedIds = Array.from(this.pendingRafCallbacks.keys());
      const timestamp =
        typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now();

      for (const id of queuedIds) {
        if (!this.effectiveHidden || !this.installed) break;
        const cb = this.pendingRafCallbacks.get(id);
        if (!cb) continue;
        this.pendingRafCallbacks.delete(id);
        try {
          cb(timestamp);
        } catch {
          // 单个页面动画回调异常不得阻断其余待执行回调
        }
      }

      if (this.effectiveHidden && this.installed && this.pendingRafCallbacks.size > 0) {
        this.scheduleHiddenRafTick();
      }
    }, HIDDEN_RAF_INTERVAL_MS);
  }

  private scheduleFlushPendingRaf(): void {
    if (this.flushRafId !== null || !this.nativeRaf) return;
    this.flushRafId = this.nativeRaf.call(window, (timestamp) => {
      this.flushRafId = null;
      if (this.effectiveHidden) return;
      // 仅取出当前批次的虚拟 ID 快照，回调内新注册的 rAF 将自然进入下一帧
      const queuedIds = Array.from(this.pendingRafCallbacks.keys());
      for (const id of queuedIds) {
        if (this.effectiveHidden || !this.installed) break;
        const cb = this.pendingRafCallbacks.get(id);
        if (!cb) continue;
        this.pendingRafCallbacks.delete(id);
        try {
          cb(timestamp);
        } catch {
          // 单个页面动画回调异常不得阻断其余待恢复回调
        }
      }
    });
  }
}
