import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getAppPath: () => '/mock-app' },
  screen: { getAllDisplays: () => [] },
}));

import {
  attachDebouncedBoundsSaver,
  attachRendererCrashRecovery,
  buildCleanChromeUserAgent,
  computeTopCenterBounds,
  invalidateWindowIfVisible,
  resolveElectronVibrancy,
} from '../src/main/windows/windowUtils';
import type { WindowBounds } from '../src/shared/types';

describe('windowUtils 公共窗口工具', () => {
  it('防抖保存窗口几何位置并在窗口关闭时清理未执行定时器', () => {
    vi.useFakeTimers();
    try {
      const handlers = new Map<string, Array<() => void>>();
      let bounds: WindowBounds = { x: 100, y: 200, width: 800, height: 600 };
      let minimized = false;
      let destroyed = false;

      const fakeWin = {
        on(event: string, fn: () => void) {
          const list = handlers.get(event) ?? [];
          list.push(fn);
          handlers.set(event, list);
        },
        isDestroyed: () => destroyed,
        isMinimized: () => minimized,
        isFullScreen: () => false,
        getBounds: () => bounds,
      };

      const emit = (event: string) => {
        for (const fn of handlers.get(event) ?? []) fn();
      };

      const onSave = vi.fn();
      attachDebouncedBoundsSaver(fakeWin as never, onSave, {
        watchResize: true,
        ignoreMinimizedOrFullScreen: true,
        delayMs: 300,
      });

      // 连续移动多次仅触发一次保存
      emit('move');
      vi.advanceTimersByTime(150);
      bounds = { x: 120, y: 220, width: 820, height: 620 };
      emit('resize');
      vi.advanceTimersByTime(299);
      expect(onSave).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave).toHaveBeenCalledWith({ x: 120, y: 220, width: 820, height: 620 });

      // 最小化时忽略保存
      minimized = true;
      emit('move');
      vi.advanceTimersByTime(400);
      expect(onSave).toHaveBeenCalledTimes(1);

      // 窗口销毁前触发的定时器应在 closed 时被取消
      minimized = false;
      emit('move');
      destroyed = true;
      emit('closed');
      vi.advanceTimersByTime(400);
      expect(onSave).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('剔除中文应用名与 Electron 标识生成纯 ASCII Chrome UA', () => {
    const raw =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) 飞牛音乐/2.0.0 Chrome/134.0.0.0 Electron/35.2.0 Safari/537.36';
    const clean = buildCleanChromeUserAgent(raw);
    expect(clean).toBe(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    );
    expect(/^[\x20-\x7E]+$/.test(clean)).toBe(true);
  });

  it('渲染进程崩溃恢复带窗口期重试上限、指数退避与成功加载重置', () => {
    vi.useFakeTimers();
    try {
      const winHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
      const wcHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
      let destroyed = false;
      let quitting = false;
      const loadFile = vi.fn(() => Promise.resolve());
      const onResetReady = vi.fn();

      const fakeWin = {
        on(event: string, fn: (...args: unknown[]) => void) {
          const list = winHandlers.get(event) ?? [];
          list.push(fn);
          winHandlers.set(event, list);
        },
        webContents: {
          on(event: string, fn: (...args: unknown[]) => void) {
            const list = wcHandlers.get(event) ?? [];
            list.push(fn);
            wcHandlers.set(event, list);
          },
        },
        isDestroyed: () => destroyed,
        loadFile,
      };

      const emitWin = (event: string, ...args: unknown[]) => {
        for (const fn of winHandlers.get(event) ?? []) fn(...args);
      };
      const emitWc = (event: string, ...args: unknown[]) => {
        for (const fn of wcHandlers.get(event) ?? []) fn(...args);
      };

      attachRendererCrashRecovery(
        fakeWin as never,
        'popover',
        () => quitting,
        onResetReady,
        { windowMs: 30_000, maxRetries: 3, baseDelayMs: 300 },
      );

      // 第 1 次崩溃：300ms 退避；期间并发触发 did-fail-load 不应重复消耗重试次数
      emitWc('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      emitWc('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'file:///popover', true);
      vi.advanceTimersByTime(299);
      expect(loadFile).toHaveBeenCalledTimes(0);
      vi.advanceTimersByTime(1);
      expect(loadFile).toHaveBeenCalledTimes(1);

      // 忽略 ERR_ABORTED (-3)、子框架加载失败与 clean-exit
      emitWc('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///popover', true);
      emitWc('did-fail-load', {}, -105, 'ERR_FAILED', 'file:///sub', false);
      emitWc('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
      vi.advanceTimersByTime(2000);
      expect(loadFile).toHaveBeenCalledTimes(1);

      // 第 2 次失败：600ms 退避
      emitWc('did-fail-load', {}, -105, 'ERR_FAILED', 'file:///popover', true);
      vi.advanceTimersByTime(599);
      expect(loadFile).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(loadFile).toHaveBeenCalledTimes(2);

      // 第 3 次失败：1200ms 退避
      emitWc('render-process-gone', {}, { reason: 'oom', exitCode: 1 });
      vi.advanceTimersByTime(1199);
      expect(loadFile).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1);
      expect(loadFile).toHaveBeenCalledTimes(3);

      // 第 4 次在 30s 窗口内超过上限，停止重载
      emitWc('did-fail-load', {}, -105, 'ERR_FAILED', 'file:///popover', true);
      vi.advanceTimersByTime(5000);
      expect(loadFile).toHaveBeenCalledTimes(3);

      // 超过 30s 时间窗口后重新允许按基准退避重试；若期间 did-finish-load 到达则取消待执行重载
      vi.advanceTimersByTime(30_000);
      emitWc('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      vi.advanceTimersByTime(100);
      emitWc('did-finish-load');
      vi.advanceTimersByTime(500);
      expect(loadFile).toHaveBeenCalledTimes(3);

      // 成功加载后重置计数，可重新按 300ms 基准退避重试
      emitWc('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      vi.advanceTimersByTime(300);
      expect(loadFile).toHaveBeenCalledTimes(4);

      // 窗口关闭后取消待执行重载
      emitWc('did-fail-load', {}, -105, 'ERR_FAILED', 'file:///popover', true);
      destroyed = true;
      emitWin('closed');
      vi.advanceTimersByTime(2000);
      expect(loadFile).toHaveBeenCalledTimes(4);

      // 退出中不触发重载
      destroyed = false;
      quitting = true;
      emitWc('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
      vi.advanceTimersByTime(2000);
      expect(loadFile).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('正确映射毛玻璃配置并在窗口可见且未销毁时请求重绘', () => {
    expect(resolveElectronVibrancy('under-window')).toBe('under-window');
    expect(resolveElectronVibrancy('sidebar')).toBe('sidebar');
    expect(resolveElectronVibrancy('none')).toBeNull();

    const invalidate = vi.fn();
    expect(invalidateWindowIfVisible(null)).toBe(false);
    expect(
      invalidateWindowIfVisible({
        isDestroyed: () => true,
        isVisible: () => true,
        webContents: { invalidate },
      } as never),
    ).toBe(false);
    expect(
      invalidateWindowIfVisible({
        isDestroyed: () => false,
        isVisible: () => false,
        webContents: { invalidate },
      } as never),
    ).toBe(false);
    expect(invalidate).not.toHaveBeenCalled();

    expect(
      invalidateWindowIfVisible({
        isDestroyed: () => false,
        isVisible: () => true,
        webContents: { invalidate },
      } as never),
    ).toBe(true);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('计算刘海屏灵动岛在显示器物理顶端的水平居中坐标', () => {
    const bounds = computeTopCenterBounds(
      { x: 0, y: 0, width: 1512, height: 982 },
      { width: 420, height: 152 },
    );
    expect(bounds).toEqual({ x: 546, y: 0, width: 420, height: 152 });
  });
});
