import { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants';
import type { AppConfig, PlaybackState, SleepTimerState } from '../../shared/types';
import {
  type RendererPage,
  attachRendererCrashRecovery,
  invalidateWindowIfVisible,
  resolvePreloadPath,
  resolveRendererHtmlPath,
} from './windowUtils';

export interface FloatingWindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

/**
 * 透明无边框置顶浮窗基类（托盘弹窗与迷你播放器共享）：
 * - 统一管理纯透明窗口创建（严禁同时启用 vibrancy）、did-finish-load 就绪门控、渲染进程崩溃自愈
 * - 统一提供隐藏态零空转的可见性守卫广播
 */
export abstract class FloatingWindowBase {
  protected win: BrowserWindow | null = null;
  protected isQuitting = false;
  protected isReady = false;

  constructor(protected readonly onVisibilityChanged?: (visible: boolean) => void) {}

  protected abstract getPageName(): RendererPage;
  protected abstract getMacWindowLevel(): 'pop-up-menu' | 'floating' | 'screen-saver';
  protected abstract resolveCreateBounds(): FloatingWindowBounds;
  protected abstract onWindowCreated(win: BrowserWindow): void;
  protected abstract onWindowReady(win: BrowserWindow): void;
  protected abstract onWindowClosed(): void;

  protected getExtraWindowOptions(): Partial<Electron.BrowserWindowConstructorOptions> {
    return {};
  }

  ensureCreated(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const bounds = this.resolveCreateBounds();
    const pageName = this.getPageName();

    const win = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: true,
      show: false,
      ...this.getExtraWindowOptions(),
      webPreferences: {
        preload: resolvePreloadPath('appPreload'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        // 允许隐藏态后台节流：确保 win.hide() 后 Chromium 原生暂停 VSync/rAF 并触发 document.hidden，杜绝常驻浮窗后台空转
        backgroundThrottling: true,
      },
    });

    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setAlwaysOnTop(true, this.getMacWindowLevel());
    }

    win.on('show', () => this.onVisibilityChanged?.(true));
    win.on('hide', () => this.onVisibilityChanged?.(false));

    win.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      this.win = null;
      this.isReady = false;
      this.onWindowClosed();
      this.onVisibilityChanged?.(false);
    });

    win.webContents.on('did-finish-load', () => {
      this.isReady = true;
      if (!win.isDestroyed()) {
        this.onWindowReady(win);
      }
    });

    attachRendererCrashRecovery(
      win,
      pageName,
      () => this.isQuitting,
      () => {
        this.isReady = false;
      },
    );

    this.onWindowCreated(win);
    this.win = win;
    this.isReady = false;
    void win.loadFile(resolveRendererHtmlPath(pageName));
    return win;
  }

  isVisible(): boolean {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible());
  }

  /**
   * 仅在窗口可见时广播状态，避免隐藏常驻窗口持续触发 IPC 与 React 重渲染；
   * 窗口重新显示时由 show 回调立即补发最新快照。
   */
  protected sendToWindow(channel: string, payload: unknown, force = false): void {
    if (this.win && !this.win.isDestroyed() && (force || this.win.isVisible())) {
      this.win.webContents.send(channel, payload);
    }
  }

  broadcastPlaybackState(state: PlaybackState, force = false): void {
    this.sendToWindow(IPC_CHANNELS.PLAYBACK_STATE_CHANGED, state, force);
  }

  broadcastConfig(config: AppConfig, force = false): void {
    this.sendToWindow(IPC_CHANNELS.CONFIG_UPDATED, config, force);
  }

  broadcastSleepTimer(state: SleepTimerState, force = false): void {
    this.sendToWindow(IPC_CHANNELS.SLEEP_TIMER_UPDATED, state, force);
  }

  broadcastSpectrum(bars: number[]): void {
    this.sendToWindow(IPC_CHANNELS.AUDIO_SPECTRUM_UPDATED, bars, false);
  }

  invalidateIfVisible(): void {
    invalidateWindowIfVisible(this.win);
  }

  markQuitting(): void {
    this.isQuitting = true;
  }
}
