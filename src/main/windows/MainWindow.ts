import { BrowserWindow, dialog, shell } from 'electron';
import { areAudioEffectsEqual } from '../../shared/audioEffects';
import { resolveAppDisplayName } from '../../shared/branding';
import {
  DEFAULT_MAIN_WINDOW_SIZE,
  IPC_CHANNELS,
} from '../../shared/constants';
import type {
  AppConfig,
  AudioOutputDevice,
  PlayerCommand,
} from '../../shared/types';
import { extractHostname, normalizeMusicUrl } from '../../shared/url';
import type { ConfigStore } from '../config/ConfigStore';
import {
  attachDebouncedBoundsSaver,
  buildCleanChromeUserAgent,
  invalidateWindowIfVisible,
  resolveElectronVibrancy,
  resolvePreloadPath,
  resolveRendererHtmlPath,
  resolveVisibleBounds,
} from './windowUtils';

const UNRESPONSIVE_PROMPT_DELAY_MS = 10_000;

/**
 * 判定主窗口是否允许开启 Chromium 后台节流：
 * - 窗口可见时绝不节流
 * - 窗口隐藏且正在播放时保持关闭（保障后台音频、切歌、200ms 桌面歌词与 22fps 频谱采样不被 1s 定时器限频），
 *   由桥接层 PageVisibilityController 负责冻结高耗 CSS 动画 / backdrop-filter / rAF
 * - 窗口隐藏且已暂停时允许开启，彻底释放隐藏态渲染器与合成器开销
 */
export function shouldThrottleMainWindowBackground(
  windowVisible: boolean,
  isPlaying: boolean,
): boolean {
  return !windowVisible && !isPlaying;
}

const WAKE_COMMANDS = new Set<PlayerCommand>([
  'toggle',
  'play',
  'next',
  'previous',
  'seek',
  'favorite',
]);

/**
 * 判定下发给主窗口的指令是否需要立即解除后台节流：
 * 隐藏+暂停态下主窗口处于 Chromium backgroundThrottling，若不先解除节流，
 * 播控唤醒后的 setTimeout 状态上报与切歌兜底会被延迟 1s+ 甚至更久。
 */
export function shouldWakeMainWindowForCommand(command: PlayerCommand): boolean {
  return WAKE_COMMANDS.has(command);
}

/**
 * 主窗口控制器（承载启动测速页与飞牛音乐远程 Web 应用）
 */
export class MainWindow {
  private win: BrowserWindow | null = null;
  private isQuitting = false;
  private isUnresponsive = false;
  private pendingRecoveryUrl: string | null = null;
  private unresponsiveTimer: ReturnType<typeof setTimeout> | null = null;
  private showingUnresponsiveDialog = false;
  private lastBackgroundThrottling = false;
  private lastReportedVisible: boolean | null = null;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly onVisibilityChange?: (visible: boolean) => void,
  ) {}

  create(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const config = this.configStore.get();
    const bounds = resolveVisibleBounds(config.mainWindowBounds, DEFAULT_MAIN_WINDOW_SIZE);
    const vibrancy = resolveElectronVibrancy(config.vibrancyMode);

    const win = new BrowserWindow({
      ...bounds,
      minWidth: DEFAULT_MAIN_WINDOW_SIZE.minWidth,
      minHeight: DEFAULT_MAIN_WINDOW_SIZE.minHeight,
      title: resolveAppDisplayName(config.customAppName),
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 12 },
      backgroundColor: vibrancy ? '#00000000' : '#14121b',
      ...(vibrancy ? { vibrancy } : {}),
      show: false,
      webPreferences: {
        preload: resolvePreloadPath('remotePreload'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    });

    const cleanUa = buildCleanChromeUserAgent(win.webContents.getUserAgent());
    win.webContents.setUserAgent(cleanUa);

    // 外部链接交给系统默认浏览器，同源 NAS 链接保留在应用内
    win.webContents.setWindowOpenHandler(({ url }) => {
      const targetHost = extractHostname(url);
      const currentHost = extractHostname(win.webContents.getURL());
      if (targetHost && currentHost && targetHost === currentHost) {
        void win.loadURL(url);
        return { action: 'deny' };
      }
      if (/^https?:\/\//i.test(url)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show();
      }
    });

    win.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });

    attachDebouncedBoundsSaver(
      win,
      (nextBounds) => this.configStore.save({ mainWindowBounds: nextBounds }),
      { watchResize: true, ignoreMinimizedOrFullScreen: true },
    );

    win.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        // 忽略页面跳转中断（ERR_ABORTED）与本地启动页自身，避免死循环
        if (!isMainFrame || errorCode === -3 || validatedURL.startsWith('file:')) {
          return;
        }
        const reason = `无法载入飞牛音乐页面（${errorDescription || `错误码 ${errorCode}`}）`;
        void this.loadLauncher({ reason });
      },
    );

    win.webContents.on('did-finish-load', () => {
      this.isUnresponsive = false;
      this.pendingRecoveryUrl = null;
      this.clearUnresponsiveTimer();
      const visible = this.isVisible();
      this.lastReportedVisible = visible;
      this.sendPlayerCommand('setWindowVisibility', visible);
    });

    win.webContents.on('render-process-gone', (_event, details) => {
      this.isUnresponsive = false;
      this.clearUnresponsiveTimer();
      const recoveryUrl = this.pendingRecoveryUrl;
      this.pendingRecoveryUrl = null;
      if (this.isQuitting || details.reason === 'clean-exit') {
        return;
      }
      if (recoveryUrl && !win.isDestroyed()) {
        void win.loadURL(recoveryUrl).catch(() =>
          this.loadLauncher({ reason: '页面重新载入失败，已返回连接页，请重新进入' }),
        );
        return;
      }
      void this.loadLauncher({ reason: '页面渲染进程异常退出，已返回连接页，请重新进入' });
    });

    win.on('unresponsive', () => {
      this.isUnresponsive = true;
      if (this.isQuitting || this.unresponsiveTimer || this.showingUnresponsiveDialog) return;
      this.unresponsiveTimer = setTimeout(() => {
        this.unresponsiveTimer = null;
        if (this.isQuitting || win.isDestroyed() || !this.isUnresponsive || this.showingUnresponsiveDialog) {
          return;
        }
        // 窗口处于隐藏态时不弹出依附于主窗口的模态 Sheet，待用户重新显示主窗口且仍无响应时再提示
        if (!win.isVisible()) return;
        this.promptUnresponsiveRecovery(win);
      }, UNRESPONSIVE_PROMPT_DELAY_MS);
    });

    win.on('responsive', () => {
      this.isUnresponsive = false;
      this.clearUnresponsiveTimer();
    });

    win.on('show', () => {
      this.emitVisibilityChange(true);
      if (this.isUnresponsive && !this.isQuitting && !this.unresponsiveTimer && !this.showingUnresponsiveDialog) {
        this.promptUnresponsiveRecovery(win);
      }
    });

    win.on('focus', () => {
      if (this.isVisible()) {
        this.emitVisibilityChange(true);
      }
    });

    win.on('restore', () => {
      this.emitVisibilityChange(true);
    });

    win.on('hide', () => {
      this.emitVisibilityChange(false);
    });

    win.on('minimize', () => {
      this.emitVisibilityChange(false);
    });

    win.on('closed', () => {
      this.isUnresponsive = false;
      this.pendingRecoveryUrl = null;
      this.lastBackgroundThrottling = false;
      this.lastReportedVisible = null;
      this.clearUnresponsiveTimer();
      this.win = null;
    });

    this.win = win;
    void this.loadLauncher();
    return win;
  }

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  isVisible(): boolean {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.win.isMinimized());
  }

  setBackgroundThrottling(allowed: boolean): void {
    const win = this.getWindow();
    if (!win) return;
    const next = Boolean(allowed);
    if (this.lastBackgroundThrottling === next) return;
    this.lastBackgroundThrottling = next;
    win.webContents.setBackgroundThrottling(next);
  }

  async loadLauncher(options?: { reason?: string }): Promise<void> {
    const win = this.getWindow() ?? this.create();
    const query = options?.reason ? { reason: options.reason } : undefined;
    await win.loadFile(resolveRendererHtmlPath('launcher'), query ? { query } : undefined);
  }

  async navigateToMusicUrl(rawUrl: string): Promise<void> {
    const normalized = normalizeMusicUrl(rawUrl);
    if (!normalized) {
      throw new Error('飞牛音乐地址无效');
    }
    const win = this.getWindow() ?? this.create();
    await win.loadURL(normalized);
  }

  showAndFocus(): void {
    const win = this.getWindow() ?? this.create();
    if (win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
  }

  toggleVisibility(): void {
    const win = this.getWindow();
    if (!win) {
      this.showAndFocus();
      return;
    }
    if (win.isVisible() && win.isFocused()) {
      win.hide();
    } else {
      this.showAndFocus();
    }
  }

  toggleMaximize(): void {
    const win = this.getWindow();
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  }

  sendPlayerCommand(command: PlayerCommand, value?: unknown): void {
    const win = this.getWindow();
    if (!win) return;
    if (shouldWakeMainWindowForCommand(command)) {
      this.setBackgroundThrottling(false);
    }
    win.webContents.send(IPC_CHANNELS.PLAYBACK_COMMAND, { command, value });
  }

  applyConfig(next: AppConfig, prev: AppConfig): void {
    const win = this.getWindow();
    if (!win) return;

    if (next.vibrancyMode !== prev.vibrancyMode) {
      const vibrancy = resolveElectronVibrancy(next.vibrancyMode);
      win.setBackgroundColor(vibrancy ? '#00000000' : '#14121b');
      if (process.platform === 'darwin') {
        win.setVibrancy(vibrancy);
      }
    }

    if (next.injectMacosCss !== prev.injectMacosCss) {
      this.sendPlayerCommand('setCssEnabled', next.injectMacosCss);
    }

    if (next.audioOutputDeviceId !== prev.audioOutputDeviceId) {
      this.sendPlayerCommand('setAudioOutput', next.audioOutputDeviceId);
    }

    if (!areAudioEffectsEqual(next.audioEffects, prev.audioEffects)) {
      this.sendPlayerCommand('setAudioEffects', next.audioEffects);
    }

    if (next.desktopLyricsOffsetMs !== prev.desktopLyricsOffsetMs) {
      this.sendPlayerCommand('setLyricOffset', next.desktopLyricsOffsetMs);
    }

    if (next.onlineLyricFallback !== prev.onlineLyricFallback) {
      this.sendPlayerCommand('setOnlineLyricFallback', next.onlineLyricFallback);
    }

    if (next.pauseOnDeviceDisconnect !== prev.pauseOnDeviceDisconnect) {
      this.sendPlayerCommand('setPauseOnDisconnect', next.pauseOnDeviceDisconnect);
    }

    if (next.customAppName !== prev.customAppName) {
      win.setTitle(resolveAppDisplayName(next.customAppName));
    }
  }

  /**
   * 枚举当前系统可用的音频输出设备（供 setSinkId 使用）
   */
  async listAudioOutputDevices(): Promise<AudioOutputDevice[]> {
    const win = this.getWindow();
    if (!win) return [];
    try {
      const devices = (await win.webContents.executeJavaScript(
        `(async () => {
          if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
          const list = await navigator.mediaDevices.enumerateDevices();
          return list
            .filter((d) => d.kind === 'audiooutput')
            .map((d, idx) => ({
              deviceId: d.deviceId || '',
              label: d.label || (d.deviceId === 'default' ? '系统默认输出' : '音频输出设备 ' + (idx + 1)),
            }));
        })()`,
        true,
      )) as AudioOutputDevice[];
      return Array.isArray(devices) ? devices : [];
    } catch {
      return [];
    }
  }

  markQuitting(): void {
    this.isQuitting = true;
    this.clearUnresponsiveTimer();
  }

  invalidateIfVisible(): void {
    invalidateWindowIfVisible(this.win);
  }

  private promptUnresponsiveRecovery(win: BrowserWindow): void {
    if (this.isQuitting || win.isDestroyed() || this.showingUnresponsiveDialog) return;
    this.showingUnresponsiveDialog = true;
    const displayName = resolveAppDisplayName(this.configStore.get().customAppName);
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        title: `${displayName}页面无响应`,
        message: '主窗口长时间未响应',
        detail: '页面脚本或渲染合成器可能发生阻塞，你可以继续等待或立即重新载入页面恢复。',
        buttons: ['重新载入页面', '继续等待'],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response !== 0 || this.isQuitting || win.isDestroyed()) return;
        const currentUrl = win.webContents.getURL();
        if (this.isUnresponsive && typeof win.webContents.forcefullyCrashRenderer === 'function') {
          // 渲染主线程已彻底卡死时，常规 reloadIgnoringCache 可能无法送达；强制终止卡死渲染进程后由 render-process-gone 无缝重载原页面
          this.pendingRecoveryUrl = /^https?:\/\//i.test(currentUrl) ? currentUrl : null;
          win.webContents.forcefullyCrashRenderer();
        } else {
          win.webContents.reloadIgnoringCache();
        }
      })
      .catch(() => {})
      .finally(() => {
        this.showingUnresponsiveDialog = false;
      });
  }

  private emitVisibilityChange(visible: boolean): void {
    if (this.lastReportedVisible === visible) return;
    this.lastReportedVisible = visible;
    this.sendPlayerCommand('setWindowVisibility', visible);
    this.onVisibilityChange?.(visible);
  }

  private clearUnresponsiveTimer(): void {
    if (this.unresponsiveTimer) {
      clearTimeout(this.unresponsiveTimer);
      this.unresponsiveTimer = null;
    }
  }
}
