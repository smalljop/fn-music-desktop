/**
 * 远程 SPA 页面通用 DOM 注入与保活工具类
 *
 * 设计目标：
 * 1. 支持按优先级声明多个挂载目标（如主目标 `.music-player-glass` + 回退目标 `document.body`）；
 * 2. 节点实例持久化复用：在目标出现、切换或被 SPA 重建时直接迁移同一节点，不重复创建 DOM 或丢失事件监听；
 * 3. 已挂载在最高优先级且仍连通的锚点时直接 O(1) 短路，避免 SPA 高频 DOM 变更触发全页重查。
 */

export type DomInjectPosition = 'append' | 'prepend' | 'before' | 'after';

export type DomTargetResolver = string | (() => HTMLElement | null);

export interface DomSlotTarget {
  /** 挂载模式标识，会自动写入注入节点的 data-fn-mount-mode 属性 */
  mode: string;
  /** 目标宿主节点解析器：CSS 选择器或自定义查找函数 */
  resolve: DomTargetResolver;
  /** 相对目标宿主节点的插入方式，默认 append */
  position?: DomInjectPosition;
}

export interface DomSlotConfig {
  /** 注入节点的全局唯一 ID */
  id: string;
  /** 创建节点的工厂函数（仅首次创建或节点不存在时调用） */
  create: () => HTMLElement;
  /** 按优先级排序的挂载目标列表，命中第一个存在的目标 */
  targets: DomSlotTarget[];
  /** 节点首次挂载、切换宿主模式或宿主重建后重新挂载时触发 */
  onMount?: (element: HTMLElement, mode: string, anchor: HTMLElement) => void;
  /** 节点已挂载在非主目标（如 fallback）且宿主 DOM 变更时触发，用于动态刷新位置 */
  onSync?: (element: HTMLElement, mode: string, anchor: HTMLElement) => void;
  /** 当所有目标均不可用或节点卸载时触发 */
  onUnmount?: (element: HTMLElement, prevAnchor: HTMLElement | null) => void;
}

export interface DomInjectorOptions {
  /** 监听 SPA DOM 变更的防抖间隔（毫秒），默认 160ms */
  observeDebounceMs?: number;
  /** 高频 DOM 变更下的最大等待同步上限（毫秒），默认 320ms，防止防抖饥饿 */
  observeMaxWaitMs?: number;
  /** 是否深度监听子树变化（用于感知局部容器如播放条被 SPA 卸载/重建），默认 true */
  observeSubtree?: boolean;
}

interface ManagedStyle {
  id: string;
  css: string;
}

interface ManagedSlot {
  config: DomSlotConfig;
  element: HTMLElement | null;
  currentMode: string | null;
  currentAnchor: HTMLElement | null;
}

const DEFAULT_OBSERVE_DEBOUNCE_MS = 160;
const DEFAULT_OBSERVE_MAX_WAIT_MS = 320;
const MOUNT_MODE_ATTR = 'data-fn-mount-mode';

function resolveTargetElement(resolver: DomTargetResolver): HTMLElement | null {
  if (typeof resolver === 'function') {
    try {
      return resolver();
    } catch {
      return null;
    }
  }
  return document.querySelector<HTMLElement>(resolver);
}

/**
 * 判断元素是否已经挂载在目标锚点的期望位置（用于幂等短路，避免无谓 DOM 操作）
 */
function isAlreadyMountedAt(
  element: HTMLElement,
  anchor: HTMLElement,
  position: DomInjectPosition,
): boolean {
  const parent = element.parentElement;
  if (!parent) return false;

  // 同容器内可能挂载多个 append/prepend 槽位（如睡眠菜单与 EQ 面板均挂在 document.body），
  // 只要仍在目标父容器内即视为已就位，避免多槽位互相争抢末尾位置反复 appendChild 打断点击与拖拽。
  if (position === 'append' || position === 'prepend') {
    return parent === anchor;
  }
  if (position === 'before') {
    return parent === anchor.parentElement && element.nextElementSibling === anchor;
  }
  return parent === anchor.parentElement && anchor.nextElementSibling === element;
}

function insertElementAt(
  element: HTMLElement,
  anchor: HTMLElement,
  position: DomInjectPosition,
): boolean {
  if (position === 'append') {
    anchor.appendChild(element);
    return true;
  }
  if (position === 'prepend') {
    anchor.insertBefore(element, anchor.firstChild);
    return true;
  }

  const anchorParent = anchor.parentElement;
  if (!anchorParent) return false;

  if (position === 'before') {
    anchorParent.insertBefore(element, anchor);
    return true;
  }
  anchorParent.insertBefore(element, anchor.nextSibling);
  return true;
}

/**
 * 远程页面 DOM 注入与保活管理器
 */
export class DomInjector {
  private readonly styles = new Map<string, ManagedStyle>();
  private readonly slots = new Map<string, ManagedSlot>();
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly observeSubtree: boolean;
  private observer: MutationObserver | null = null;
  private observedRoot: Node | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private isSyncing = false;
  private externalHidden = false;
  private pendingSyncOnVisible = false;
  private visibilityListenerAttached = false;
  private readonly handleVisibilityChange = () => {
    this.syncVisibilityState();
  };

  constructor(options: DomInjectorOptions = {}) {
    this.debounceMs = options.observeDebounceMs ?? DEFAULT_OBSERVE_DEBOUNCE_MS;
    this.maxWaitMs =
      this.debounceMs <= 0
        ? 0
        : (options.observeMaxWaitMs ?? Math.max(this.debounceMs, DEFAULT_OBSERVE_MAX_WAIT_MS));
    this.observeSubtree = options.observeSubtree ?? true;
  }

  /** 注册需要注入并保活的样式表 */
  registerStyle(id: string, css: string): this {
    this.styles.set(id, { id, css });
    if (this.started) this.ensureStyle(id, css);
    return this;
  }

  /** 注册需要注入并保活的 DOM 槽位 */
  registerSlot(config: DomSlotConfig): this {
    this.slots.set(config.id, {
      config,
      element: null,
      currentMode: null,
      currentAnchor: null,
    });
    if (this.started) this.syncSlot(this.slots.get(config.id)!);
    return this;
  }

  /** 卸载指定槽位并从 DOM 中移除 */
  unregisterSlot(id: string): void {
    const slot = this.slots.get(id);
    if (!slot) return;
    if (slot.element) {
      slot.element.remove();
      slot.config.onUnmount?.(slot.element, slot.currentAnchor);
    }
    this.slots.delete(id);
  }

  /** 启动注入与保活监听 */
  start(): void {
    if (this.started || typeof document === 'undefined') return;
    this.started = true;

    const bootstrap = () => {
      if (this.isEffectivelyHidden()) {
        this.pendingSyncOnVisible = true;
      } else {
        this.sync();
        this.attachObserver();
      }
      this.attachVisibilityListener();
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
    } else {
      bootstrap();
    }
  }

  /** 由外部窗口可见性控制器同步隐藏态（弥补 backgroundThrottling: false 下 document.hidden 不可靠的问题） */
  setExternalHidden(hidden: boolean): void {
    const next = Boolean(hidden);
    if (this.externalHidden === next) return;
    this.externalHidden = next;
    this.syncVisibilityState();
  }

  /** 停止监听并清理待执行定时器 */
  stop(): void {
    this.started = false;
    this.pendingSyncOnVisible = false;
    this.clearPendingSyncTimers();
    this.detachObserver();
    if (
      this.visibilityListenerAttached &&
      typeof document !== 'undefined' &&
      typeof document.removeEventListener === 'function'
    ) {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityListenerAttached = false;
    }
  }

  /** 立即执行一次全量同步（幂等） */
  sync(): void {
    if (typeof document === 'undefined' || this.isSyncing) return;
    this.isSyncing = true;
    try {
      for (const style of this.styles.values()) {
        this.ensureStyle(style.id, style.css);
      }
      for (const slot of this.slots.values()) {
        this.syncSlot(slot);
      }
    } finally {
      // 清空本次同步自身引起的 MutationRecord，避免微任务回调再次触发无意义重同步
      this.observer?.takeRecords();
      this.isSyncing = false;
    }
  }

  /** 获取指定槽位当前管理的 DOM 元素 */
  getElement(id: string): HTMLElement | null {
    return this.slots.get(id)?.element ?? document.getElementById(id);
  }

  /** 获取指定槽位当前命中的挂载模式 */
  getMode(id: string): string | null {
    return this.slots.get(id)?.currentMode ?? null;
  }

  private attachObserver(): void {
    if (typeof MutationObserver !== 'function') return;
    const root = document.documentElement ?? document.body;
    if (!root) return;

    if (!this.observer) {
      this.observer = new MutationObserver(() => {
        if (this.isSyncing) return;
        this.scheduleSync();
      });
    }

    if (this.observedRoot !== root) {
      this.observer.disconnect();
      this.observedRoot = root;
      this.observer.observe(root, {
        childList: true,
        subtree: this.observeSubtree,
      });
    }
  }

  private detachObserver(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observedRoot = null;
    }
  }

  private attachVisibilityListener(): void {
    if (
      this.visibilityListenerAttached ||
      typeof document === 'undefined' ||
      typeof document.addEventListener !== 'function'
    ) {
      return;
    }
    this.visibilityListenerAttached = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private isEffectivelyHidden(): boolean {
    return this.externalHidden || (typeof document !== 'undefined' && Boolean(document.hidden));
  }

  private syncVisibilityState(): void {
    if (!this.started || typeof document === 'undefined') return;
    if (this.isEffectivelyHidden()) {
      // 主窗口隐藏到后台时主动断开 MutationObserver，避免 SPA 高频 DOM 变更持续分配 MutationRecord 与触发回调
      this.clearPendingSyncTimers();
      this.pendingSyncOnVisible = true;
      this.detachObserver();
      return;
    }
    this.attachObserver();
    if (this.pendingSyncOnVisible) {
      this.pendingSyncOnVisible = false;
      this.scheduleSync();
    }
  }

  private clearPendingSyncTimers(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.maxWaitTimer) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }

  private runScheduledSync(): void {
    this.clearPendingSyncTimers();
    if (!this.started) return;
    if (this.isEffectivelyHidden()) {
      this.pendingSyncOnVisible = true;
      return;
    }
    this.sync();
  }

  private scheduleSync(): void {
    // 主窗口隐藏到后台时跳过 DOM 重同步与布局查询，恢复可见后再补一次同步
    if (this.isEffectivelyHidden()) {
      this.pendingSyncOnVisible = true;
      return;
    }
    if (this.debounceMs <= 0) {
      this.sync();
      return;
    }
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.runScheduledSync();
    }, this.debounceMs);
    if (this.maxWaitMs > this.debounceMs && !this.maxWaitTimer) {
      this.maxWaitTimer = setTimeout(() => {
        this.runScheduledSync();
      }, this.maxWaitMs);
    }
  }

  private ensureStyle(id: string, css: string): void {
    if (!document.head || document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = css;
    document.head.appendChild(style);
  }

  private syncSlot(slot: ManagedSlot): void {
    // 热点短路：已挂载在最高优先级目标且锚点仍连通时，跳过全部选择器查询与布局读取
    const primaryTarget = slot.config.targets[0];
    if (
      primaryTarget &&
      slot.element &&
      slot.currentAnchor &&
      slot.currentMode === primaryTarget.mode &&
      slot.currentAnchor.isConnected &&
      isAlreadyMountedAt(slot.element, slot.currentAnchor, primaryTarget.position ?? 'append')
    ) {
      return;
    }

    let matchedTarget: DomSlotTarget | null = null;
    let matchedAnchor: HTMLElement | null = null;

    for (const target of slot.config.targets) {
      const anchor = resolveTargetElement(target.resolve);
      if (anchor) {
        matchedTarget = target;
        matchedAnchor = anchor;
        break;
      }
    }

    // 所有目标均不可用时卸载节点，保留实例以便目标重新出现时无损恢复
    if (!matchedTarget || !matchedAnchor) {
      if (slot.element && slot.currentAnchor) {
        const prevAnchor = slot.currentAnchor;
        slot.element.remove();
        slot.currentAnchor = null;
        slot.currentMode = null;
        slot.config.onUnmount?.(slot.element, prevAnchor);
      }
      return;
    }

    const position: DomInjectPosition = matchedTarget.position ?? 'append';
    if (!slot.element) {
      slot.element = document.getElementById(slot.config.id) ?? slot.config.create();
      if (!slot.element.id) {
        slot.element.id = slot.config.id;
      }
    }

    const element = slot.element;
    if (
      slot.currentAnchor === matchedAnchor &&
      slot.currentMode === matchedTarget.mode &&
      isAlreadyMountedAt(element, matchedAnchor, position)
    ) {
      slot.config.onSync?.(element, matchedTarget.mode, matchedAnchor);
      return;
    }

    const prevAnchor = slot.currentAnchor;
    if (!insertElementAt(element, matchedAnchor, position)) return;

    if (prevAnchor && prevAnchor !== matchedAnchor) {
      slot.config.onUnmount?.(element, prevAnchor);
    }

    element.setAttribute(MOUNT_MODE_ATTR, matchedTarget.mode);
    slot.currentAnchor = matchedAnchor;
    slot.currentMode = matchedTarget.mode;
    slot.config.onMount?.(element, matchedTarget.mode, matchedAnchor);
  }
}
