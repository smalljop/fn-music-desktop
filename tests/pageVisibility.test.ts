import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(),
  dialog: { showMessageBox: vi.fn() },
  shell: { openExternal: vi.fn() },
  screen: {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }),
    getAllDisplays: () => [],
  },
  app: { getAppPath: () => '/mock-app' },
}));

import { DomInjector } from '../src/bridge/domInjector';
import { MacosAppearanceController } from '../src/bridge/features/macosAppearance';
import {
  HIDDEN_RAF_INTERVAL_MS,
  MAX_PENDING_RAF_CALLBACKS,
  PAGE_HIDDEN_CLASS,
  PageVisibilityController,
} from '../src/bridge/features/pageVisibility';
import { buildLyricsPlaybackSignature } from '../src/main/windows/LyricsWindow';
import {
  shouldThrottleMainWindowBackground,
  shouldWakeMainWindowForCommand,
} from '../src/main/windows/MainWindow';
import type { PlaybackState } from '../src/shared/types';

function createFakeDomEnvironment() {
  const styles = new Map<string, { id: string; textContent: string; remove: () => void }>();
  const classes = new Set<string>();
  const listeners = new Map<string, Set<() => void>>();
  let docHidden = false;

  const head = {
    appendChild(el: { id: string; textContent: string; remove: () => void }) {
      styles.set(el.id, el);
      return el;
    },
  };

  const documentElement = {
    classList: {
      toggle(cls: string, force?: boolean) {
        if (force === undefined) {
          if (classes.has(cls)) classes.delete(cls);
          else classes.add(cls);
        } else if (force) {
          classes.add(cls);
        } else {
          classes.delete(cls);
        }
      },
      remove(cls: string) {
        classes.delete(cls);
      },
      contains(cls: string) {
        return classes.has(cls);
      },
    },
  };

  const fakeDoc = {
    readyState: 'complete',
    get hidden() {
      return docHidden;
    },
    head,
    documentElement,
    createElement(tag: string) {
      const el = {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        remove() {
          styles.delete(this.id);
        },
      };
      return el;
    },
    getElementById(id: string) {
      return styles.get(id) ?? null;
    },
    addEventListener(type: string, fn: () => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
  };

  const nativeRafQueue = new Map<number, FrameRequestCallback>();
  let nextNativeId = 1;
  const nativeRaf = vi.fn((cb: FrameRequestCallback) => {
    const id = nextNativeId++;
    nativeRafQueue.set(id, cb);
    return id;
  });
  const nativeCancelRaf = vi.fn((id: number) => {
    nativeRafQueue.delete(id);
  });

  const fakeWin = {
    requestAnimationFrame: nativeRaf,
    cancelAnimationFrame: nativeCancelRaf,
  };

  return {
    fakeDoc,
    fakeWin,
    styles,
    classes,
    nativeRaf,
    nativeCancelRaf,
    setDocHidden(hidden: boolean) {
      docHidden = hidden;
      for (const fn of listeners.get('visibilitychange') ?? []) {
        fn();
      }
    },
    dispatchDomContentLoaded() {
      for (const fn of Array.from(listeners.get('DOMContentLoaded') ?? [])) {
        fn();
      }
    },
    flushNativeRaf(timestamp = 16) {
      const entries = Array.from(nativeRafQueue.entries());
      nativeRafQueue.clear();
      for (const [, cb] of entries) {
        cb(timestamp);
      }
    },
  };
}

describe('PageVisibilityController 隐藏态省电与 rAF 低频节流', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('主窗口隐藏时注入省电样式（不篡改全局 transition），以低频保活执行 rAF 且恢复可见后立即归还原生帧', () => {
    vi.useFakeTimers();
    const env = createFakeDomEnvironment();
    vi.stubGlobal('document', env.fakeDoc);
    vi.stubGlobal('window', env.fakeWin);

    const onHiddenChange = vi.fn();
    const controller = new PageVisibilityController({
      initialWindowVisible: true,
      onHiddenChange,
    });
    controller.install();

    expect(controller.isHidden()).toBe(false);
    expect(env.classes.has(PAGE_HIDDEN_CLASS)).toBe(false);

    // 可见态直接透传原生 rAF
    const visibleCb = vi.fn();
    const visibleId = window.requestAnimationFrame(visibleCb);
    expect(visibleId).toBe(1);
    expect(env.nativeRaf).toHaveBeenCalledTimes(1);
    env.flushNativeRaf(10);
    expect(visibleCb).toHaveBeenCalledWith(10);

    // 模拟主进程通知主窗口隐藏（document.hidden 仍为 false）
    controller.setWindowVisible(false);
    expect(controller.isHidden()).toBe(true);
    expect(env.classes.has(PAGE_HIDDEN_CLASS)).toBe(true);
    expect(env.styles.size).toBe(1);
    const hiddenCss = Array.from(env.styles.values())[0]?.textContent ?? '';
    expect(hiddenCss).toContain('backdrop-filter: none');
    expect(hiddenCss).toContain('animation-play-state: paused');
    expect(hiddenCss).not.toContain('transition-duration');
    expect(hiddenCss).not.toContain('transition-delay');
    expect(onHiddenChange).toHaveBeenCalledWith(true);

    // 隐藏态调用 rAF 不应触发原生 nativeRaf，而是在 HIDDEN_RAF_INTERVAL_MS 后低频执行（避免宿主状态机卡死）
    const hiddenOrder: string[] = [];
    const hiddenA = window.requestAnimationFrame(() => hiddenOrder.push('A'));
    const hiddenB = window.requestAnimationFrame(() => {
      hiddenOrder.push('B');
      throw new Error('page animation error');
    });
    const hiddenC = window.requestAnimationFrame(() => hiddenOrder.push('C'));
    expect(hiddenA).toBeGreaterThan(0);
    expect(hiddenB).toBeGreaterThan(hiddenA);
    expect(env.nativeRaf).toHaveBeenCalledTimes(1);

    // 隐藏态取消 A 应从队列移除且不调用原生 cancelAnimationFrame
    window.cancelAnimationFrame(hiddenA);
    expect(env.nativeCancelRaf).not.toHaveBeenCalled();

    // 经过 HIDDEN_RAF_INTERVAL_MS 后低频执行队列，B 抛错不阻断 C
    vi.advanceTimersByTime(HIDDEN_RAF_INTERVAL_MS);
    expect(hiddenOrder).toEqual(['B', 'C']);

    // 未满 HIDDEN_RAF_INTERVAL_MS 即恢复可见：取消低频定时器并交由原生 rAF 一次性按序执行（不重复执行）
    const resumeOrder: string[] = [];
    window.requestAnimationFrame(() => resumeOrder.push('R1'));
    window.requestAnimationFrame(() => resumeOrder.push('R2'));
    vi.advanceTimersByTime(HIDDEN_RAF_INTERVAL_MS / 2);
    expect(resumeOrder).toEqual([]);

    controller.setWindowVisible(true);
    expect(controller.isHidden()).toBe(false);
    expect(env.classes.has(PAGE_HIDDEN_CLASS)).toBe(false);
    expect(onHiddenChange).toHaveBeenCalledWith(false);
    expect(env.nativeRaf).toHaveBeenCalledTimes(2);

    env.flushNativeRaf(32);
    expect(resumeOrder).toEqual(['R1', 'R2']);

    // 再推进定时器也不会重复触发已执行回调
    vi.advanceTimersByTime(HIDDEN_RAF_INTERVAL_MS);
    expect(resumeOrder).toEqual(['R1', 'R2']);

    // 隐藏态排队的任务在 dispose 后不应再触发，且恢复原生 rAF
    controller.setWindowVisible(false);
    const disposedCb = vi.fn();
    window.requestAnimationFrame(disposedCb);
    controller.dispose();
    vi.advanceTimersByTime(HIDDEN_RAF_INTERVAL_MS);
    expect(disposedCb).not.toHaveBeenCalled();
    expect(env.styles.size).toBe(0);
    expect(window.requestAnimationFrame).toBe(env.nativeRaf);
  });

  it('响应 document.hidden 的 visibilitychange 切换并在再次隐藏时取消待 flush 的原生 rAF', () => {
    const env = createFakeDomEnvironment();
    vi.stubGlobal('document', env.fakeDoc);
    vi.stubGlobal('window', env.fakeWin);

    const controller = new PageVisibilityController({ initialWindowVisible: true });
    controller.install();

    env.setDocHidden(true);
    expect(controller.isHidden()).toBe(true);

    const cb = vi.fn();
    window.requestAnimationFrame(cb);
    expect(env.nativeRaf).toHaveBeenCalledTimes(0);

    // 短暂恢复可见触发 flush 调度，但未到下一帧又立即隐藏
    env.setDocHidden(false);
    expect(env.nativeRaf).toHaveBeenCalledTimes(1);
    env.setDocHidden(true);
    expect(env.nativeCancelRaf).toHaveBeenCalledTimes(1);

    env.flushNativeRaf(48);
    expect(cb).not.toHaveBeenCalled();

    // 再次恢复可见后正常执行
    env.setDocHidden(false);
    env.flushNativeRaf(64);
    expect(cb).toHaveBeenCalledWith(64);

    controller.dispose();
  });

  it('隐藏态持续堆积 rAF 时受容量上限保护，且 flush 途中再次隐藏时立即中止剩余回调', () => {
    const env = createFakeDomEnvironment();
    vi.stubGlobal('document', env.fakeDoc);
    vi.stubGlobal('window', env.fakeWin);

    const controller = new PageVisibilityController({ initialWindowVisible: false });
    controller.install();

    const executed: number[] = [];
    const total = MAX_PENDING_RAF_CALLBACKS + 10;
    for (let i = 0; i < total; i++) {
      window.requestAnimationFrame(() => executed.push(i));
    }

    controller.setWindowVisible(true);
    env.flushNativeRaf(100);
    // 最旧的 10 条应被淘汰，仅执行最新的 MAX_PENDING_RAF_CALLBACKS 条
    expect(executed.length).toBe(MAX_PENDING_RAF_CALLBACKS);
    expect(executed[0]).toBe(10);
    expect(executed[executed.length - 1]).toBe(total - 1);

    // 验证 flush 途中回调同步触发再次隐藏时，剩余回调不再执行
    controller.setWindowVisible(false);
    const secondRun: string[] = [];
    window.requestAnimationFrame(() => {
      secondRun.push('first');
      controller.setWindowVisible(false);
    });
    window.requestAnimationFrame(() => {
      secondRun.push('second');
    });

    controller.setWindowVisible(true);
    env.flushNativeRaf(116);
    expect(secondRun).toEqual(['first']);

    // 再次恢复可见后，之前被中断的 second 仍应被正常执行
    controller.setWindowVisible(true);
    env.flushNativeRaf(132);
    expect(secondRun).toEqual(['first', 'second']);

    controller.dispose();
  });

  it('loading 态下未触发 DOMContentLoaded 就 dispose 时不应再向 DOM 插入省电样式', () => {
    const env = createFakeDomEnvironment();
    env.fakeDoc.readyState = 'loading';
    vi.stubGlobal('document', env.fakeDoc);
    vi.stubGlobal('window', env.fakeWin);

    const controller = new PageVisibilityController({ initialWindowVisible: false });
    controller.install();
    controller.dispose();

    // 模拟延迟触发 DOMContentLoaded，不应遗留监听器或重新插入样式
    env.dispatchDomContentLoaded();
    expect(env.styles.size).toBe(0);
    expect(env.classes.has(PAGE_HIDDEN_CLASS)).toBe(false);
  });
});

describe('MacosAppearanceController 隐藏态观察者断链', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('setExternalHidden(true) 断开 MutationObserver，恢复可见后重新挂载', () => {
    let observeCount = 0;
    let disconnectCount = 0;

    class FakeMutationObserver {
      observe() {
        observeCount += 1;
      }
      disconnect() {
        disconnectCount += 1;
      }
    }

    const elements = new Map<string, { id: string; textContent: string; remove: () => void }>();
    const appendEl = (el: { id: string; textContent: string; remove: () => void }) => {
      elements.set(el.id, el);
      return el;
    };
    const fakeDoc = {
      readyState: 'complete',
      head: { appendChild: appendEl },
      body: { appendChild: appendEl },
      documentElement: {},
      createElement() {
        return {
          id: '',
          textContent: '',
          remove() {
            elements.delete(this.id);
          },
        };
      },
      getElementById(id: string) {
        return elements.get(id) ?? null;
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('MutationObserver', FakeMutationObserver);

    const appearance = new MacosAppearanceController(true);
    appearance.install();
    const initialObserves = observeCount;
    expect(initialObserves).toBeGreaterThan(0);

    appearance.setExternalHidden(true);
    expect(disconnectCount).toBe(1);

    appearance.setExternalHidden(false);
    expect(observeCount).toBeGreaterThan(initialObserves);

    appearance.dispose();
  });
});

describe('DomInjector 外部隐藏态联动', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('即使 document.hidden 为 false，setExternalHidden(true) 也会断开 MutationObserver 并在恢复后补同步', () => {
    let disconnectCount = 0;
    let observeCount = 0;

    class FakeMutationObserver {
      constructor(private readonly cb: () => void) {}
      observe() {
        observeCount += 1;
      }
      disconnect() {
        disconnectCount += 1;
      }
      takeRecords() {
        return [];
      }
      trigger() {
        this.cb();
      }
    }

    const fakeDoc = {
      readyState: 'complete',
      hidden: false,
      head: { appendChild: vi.fn() },
      body: {},
      documentElement: {},
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('MutationObserver', FakeMutationObserver);

    const injector = new DomInjector({ observeDebounceMs: 0 });
    injector.start();
    expect(observeCount).toBe(1);
    const disconnectBeforeHide = disconnectCount;

    injector.setExternalHidden(true);
    expect(disconnectCount).toBe(disconnectBeforeHide + 1);

    injector.setExternalHidden(false);
    expect(observeCount).toBe(2);

    injector.stop();
  });
});

describe('主窗口后台节流策略与桌面歌词广播签名去重', () => {
  it('shouldThrottleMainWindowBackground 仅在隐藏且暂停态返回 true', () => {
    expect(shouldThrottleMainWindowBackground(true, true)).toBe(false);
    expect(shouldThrottleMainWindowBackground(true, false)).toBe(false);
    expect(shouldThrottleMainWindowBackground(false, true)).toBe(false);
    expect(shouldThrottleMainWindowBackground(false, false)).toBe(true);
  });

  it('shouldWakeMainWindowForCommand 仅对播放/交互唤醒指令返回 true', () => {
    expect(shouldWakeMainWindowForCommand('play')).toBe(true);
    expect(shouldWakeMainWindowForCommand('toggle')).toBe(true);
    expect(shouldWakeMainWindowForCommand('next')).toBe(true);
    expect(shouldWakeMainWindowForCommand('previous')).toBe(true);
    expect(shouldWakeMainWindowForCommand('seek')).toBe(true);
    expect(shouldWakeMainWindowForCommand('favorite')).toBe(true);
    expect(shouldWakeMainWindowForCommand('pause')).toBe(false);
    expect(shouldWakeMainWindowForCommand('setWindowVisibility')).toBe(false);
    expect(shouldWakeMainWindowForCommand('syncOverlayState')).toBe(false);
  });

  it('buildLyricsPlaybackSignature 忽略 position/duration/artworkUrl/isFavorite，仅对歌词相关字段敏感', () => {
    const base: PlaybackState = {
      title: '晴天',
      artist: '周杰伦',
      album: '叶惠美',
      artworkUrl: 'https://example.com/a.jpg',
      isPlaying: true,
      position: 10,
      duration: 269,
      isFavorite: false,
      currentLyric: '故事的小黄花',
      nextLyric: '从出生那年就飘着',
      translatedLyric: '',
    };

    const sig1 = buildLyricsPlaybackSignature(base);
    const sig2 = buildLyricsPlaybackSignature({
      ...base,
      position: 11,
      duration: 270,
      artworkUrl: 'https://example.com/b.jpg',
      isFavorite: true,
    });
    expect(sig2).toBe(sig1);

    const sig3 = buildLyricsPlaybackSignature({ ...base, currentLyric: '从出生那年就飘着' });
    expect(sig3).not.toBe(sig1);

    const sig4 = buildLyricsPlaybackSignature({ ...base, isPlaying: false });
    expect(sig4).not.toBe(sig1);
  });
});
