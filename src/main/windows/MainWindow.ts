import { BrowserWindow, shell } from 'electron';
import { areAudioEffectsEqual } from '../../shared/audioEffects';
import {
  APP_DISPLAY_NAME,
  DEFAULT_MAIN_WINDOW_SIZE,
  IPC_CHANNELS,
} from '../../shared/constants';
import type {
  AppConfig,
  AudioOutputDevice,
  PlayerCommand,
  VibrancyMode,
} from '../../shared/types';
import { extractHostname, normalizeMusicUrl } from '../../shared/url';
import type { ConfigStore } from '../config/ConfigStore';
import {
  attachDebouncedBoundsSaver,
  buildCleanChromeUserAgent,
  resolvePreloadPath,
  resolveRendererHtmlPath,
  resolveVisibleBounds,
} from './windowUtils';

/**
 * 主窗口控制器（承载启动测速页与飞牛音乐远程 Web 应用）
 */
export class MainWindow {
  private win: BrowserWindow | null = null;
  private isQuitting = false;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly onShow?: () => void,
  ) {}

  create(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const config = this.configStore.get();
    const bounds = resolveVisibleBounds(config.mainWindowBounds, DEFAULT_MAIN_WINDOW_SIZE);
    const vibrancy = this.toElectronVibrancy(config.vibrancyMode);

    const win = new BrowserWindow({
      ...bounds,
      minWidth: DEFAULT_MAIN_WINDOW_SIZE.minWidth,
      minHeight: DEFAULT_MAIN_WINDOW_SIZE.minHeight,
      title: APP_DISPLAY_NAME,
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

    win.webContents.on('render-process-gone', (_event, details) => {
      if (this.isQuitting || details.reason === 'clean-exit') {
        return;
      }
      void this.loadLauncher({ reason: '页面渲染进程异常退出，已返回连接页，请重新进入' });
    });

    win.on('show', () => {
      this.onShow?.();
    });

    win.on('closed', () => {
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
    return Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible());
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
    win.webContents.send(IPC_CHANNELS.PLAYBACK_COMMAND, { command, value });
  }

  applyConfig(next: AppConfig, prev: AppConfig): void {
    const win = this.getWindow();
    if (!win) return;

    if (next.vibrancyMode !== prev.vibrancyMode) {
      const vibrancy = this.toElectronVibrancy(next.vibrancyMode);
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
  }

  private toElectronVibrancy(
    mode: VibrancyMode,
  ): 'under-window' | 'sidebar' | null {
    if (mode === 'under-window' || mode === 'sidebar') {
      return mode;
    }
    return null;
  }
}
