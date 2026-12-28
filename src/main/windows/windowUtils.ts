import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app, type BrowserWindow, screen } from 'electron';
import type { VibrancyMode, WindowBounds } from '../../shared/types';

export type RendererPage =
  | 'launcher'
  | 'lyrics'
  | 'settings'
  | 'popover'
  | 'mini'
  | 'notch'
  | 'hud'
  | 'poster';

/**
 * 计算刘海屏灵动岛窗口在主屏幕物理顶端的居中坐标（纯函数便于单测）
 */
export function computeTopCenterBounds(
  displayBounds: { x: number; y: number; width: number; height: number },
  windowSize: { width: number; height: number },
): WindowBounds {
  return {
    x: Math.round(displayBounds.x + (displayBounds.width - windowSize.width) / 2),
    y: displayBounds.y,
    width: windowSize.width,
    height: windowSize.height,
  };
}

/**
 * 解析打包资源路径（兼容开发态与 asarUnpack 打包态）
 */
export function resolveResourcePath(fileName: string): string {
  const candidates = [
    join(process.resourcesPath, 'app.asar.unpacked', 'resources', fileName),
    join(process.resourcesPath, 'resources', fileName),
    join(app.getAppPath(), 'resources', fileName),
    join(__dirname, '../../resources', fileName),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1];
}

/**
 * 解析本地 HTML 渲染页面路径
 */
export function resolveRendererHtmlPath(page: RendererPage): string {
  return join(app.getAppPath(), 'dist', 'renderer', page, 'index.html');
}

/**
 * 解析 Preload 脚本路径
 */
export function resolvePreloadPath(name: 'appPreload' | 'remotePreload'): string {
  return join(app.getAppPath(), 'dist', 'preload', `${name}.cjs`);
}

/**
 * 校验并修正已保存的窗口坐标，避免外接显示器拔出后窗口落在屏幕外
 */
export function resolveVisibleBounds(
  saved: WindowBounds | null | undefined,
  fallbackSize: { width: number; height: number },
): Partial<WindowBounds> & { width: number; height: number } {
  if (!saved) {
    return { width: fallbackSize.width, height: fallbackSize.height };
  }

  const displays = screen.getAllDisplays();
  const isVisibleOnAnyDisplay = displays.some(({ workArea }) => {
    const overlapX =
      Math.min(saved.x + saved.width, workArea.x + workArea.width) - Math.max(saved.x, workArea.x);
    const overlapY =
      Math.min(saved.y + saved.height, workArea.y + workArea.height) -
      Math.max(saved.y, workArea.y);
    return overlapX >= 80 && overlapY >= 50;
  });

  if (!isVisibleOnAnyDisplay) {
    return { width: fallbackSize.width, height: fallbackSize.height };
  }

  return {
    x: saved.x,
    y: saved.y,
    width: saved.width,
    height: saved.height,
  };
}

/**
 * 生成纯 ASCII 的标准 Chrome User-Agent：
 * 1. 剔除 Electron 标识与本应用名（含中文 `飞牛音乐/x.y.z` 等非 ASCII token，避免触发飞牛服务端 500 Internal Server Error）
 * 2. 确保飞牛音乐「液态玻璃」等 Chrome 浏览器特性检测 100% 通过
 */
export function buildCleanChromeUserAgent(rawUserAgent: string): string {
  return rawUserAgent
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*fn-music-desktop\/[^\s]+/gi, '')
    .replace(/\s*[^\x20-\x7E]+\/[^\s]*/g, '')
    .replace(/[^\x20-\x7E]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export interface BoundsSaverOptions {
  watchResize?: boolean;
  ignoreMinimizedOrFullScreen?: boolean;
  delayMs?: number;
}

/**
 * 为窗口绑定防抖的几何位置持久化监听，并在窗口销毁时自动清理定时器
 */
export function attachDebouncedBoundsSaver(
  win: BrowserWindow,
  onSave: (bounds: WindowBounds) => void,
  options: BoundsSaverOptions = {},
): void {
  const { watchResize = true, ignoreMinimizedOrFullScreen = false, delayMs = 300 } = options;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const schedule = () => {
    if (win.isDestroyed()) return;
    if (ignoreMinimizedOrFullScreen && (win.isMinimized() || win.isFullScreen())) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (win.isDestroyed()) return;
      onSave(win.getBounds());
    }, delayMs);
  };

  win.on('move', schedule);
  if (watchResize) {
    win.on('resize', schedule);
  }
  win.on('closed', () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  });
}

export interface RendererCrashRecoveryOptions {
  /** 统计重试次数的时间窗口（毫秒），默认 30 秒 */
  windowMs?: number;
  /** 时间窗口内允许的最大重载次数，默认 3 次 */
  maxRetries?: number;
  /** 首次重试的基准退避延迟（毫秒），后续按指数翻倍，默认 300ms */
  baseDelayMs?: number;
}

/**
 * 为本地渲染窗口挂载渲染进程崩溃 / 加载失败自动重载恢复机制：
 * - 带时间窗口重试上限与指数退避延迟，避免持续故障陷入无限重载循环
 * - 页面成功加载（did-finish-load）后重置计数，窗口销毁时清理重试定时器
 */
export function attachRendererCrashRecovery(
  win: BrowserWindow,
  page: RendererPage,
  isQuitting: () => boolean,
  onResetReady?: () => void,
  options: RendererCrashRecoveryOptions = {},
): void {
  const { windowMs = 30_000, maxRetries = 3, baseDelayMs = 300 } = options;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimestamps: number[] = [];

  const clearRetryTimer = () => {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const scheduleReload = () => {
    if (isQuitting() || win.isDestroyed()) return;
    onResetReady?.();
    if (retryTimer) return;

    const now = Date.now();
    retryTimestamps = retryTimestamps.filter((ts) => now - ts < windowMs);
    if (retryTimestamps.length >= maxRetries) {
      return;
    }
    retryTimestamps.push(now);
    const delayMs = baseDelayMs * 2 ** (retryTimestamps.length - 1);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!isQuitting() && !win.isDestroyed()) {
        void win.loadFile(resolveRendererHtmlPath(page));
      }
    }, delayMs);
  };

  win.webContents.on('did-finish-load', () => {
    clearRetryTimer();
    retryTimestamps = [];
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    if (details?.reason === 'clean-exit') return;
    scheduleReload();
  });
  win.webContents.on(
    'did-fail-load',
    (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
      if (isMainFrame === false || errorCode === -3) return;
      scheduleReload();
    },
  );
  win.on('closed', clearRetryTimer);
}

/**
 * 将应用配置中的毛玻璃模式转换为 Electron BrowserWindow vibrancy 参数
 */
export function resolveElectronVibrancy(
  mode: VibrancyMode,
): 'under-window' | 'sidebar' | null {
  if (mode === 'under-window' || mode === 'sidebar') {
    return mode;
  }
  return null;
}

/**
 * 窗口存活且可见时请求 Chromium 重新提交合成帧（用于 GPU 进程异常恢复后消除空白空壳）
 */
export function invalidateWindowIfVisible(win: BrowserWindow | null | undefined): boolean {
  if (!win || win.isDestroyed() || !win.isVisible()) {
    return false;
  }
  win.webContents.invalidate();
  return true;
}
