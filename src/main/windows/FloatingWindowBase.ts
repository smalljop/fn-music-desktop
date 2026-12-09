import { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants';
import type { AppConfig, PlaybackState, SleepTimerState } from '../../shared/types';
import {
  attachRendererCrashRecovery,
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

  protected abstract getPageName(): 'popover' | 'mini';
  protected abstract getMacWindowLevel(): 'pop-up-menu' | 'floating';
  protected abstract resolveCreateBounds(): FloatingWindowBounds;
  protected abstract onWindowCreated(win: BrowserWindow): void;
  protected abstract onWindowReady(win: BrowserWindow): void;
  protected abstract onWindowClosed(): void;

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
      webPreferences: {
        preload: resolvePreloadPath('appPreload'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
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
   * 仅在窗口可见时广播播放状态与睡眠定时，避免隐藏常驻窗口持续触发 IPC 与 React 重渲染；
   * 窗口重新显示时由 show 回调立即补发最新快照。
   */
  broadcastPlaybackState(state: PlaybackState, force = false): void {
    if (this.win && !this.win.isDestroyed() && (force || this.win.isVisible())) {
      this.win.webContents.send(IPC_CHANNELS.PLAYBACK_STATE_CHANGED, state);
    }
  }

  broadcastConfig(config: AppConfig): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, config);
    }
  }

  broadcastSleepTimer(state: SleepTimerState, force = false): void {
    if (this.win && !this.win.isDestroyed() && (force || this.win.isVisible())) {
      this.win.webContents.send(IPC_CHANNELS.SLEEP_TIMER_UPDATED, state);
    }
  }

  broadcastSpectrum(bars: number[]): void {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.webContents.send(IPC_CHANNELS.AUDIO_SPECTRUM_UPDATED, bars);
    }
  }

  markQuitting(): void {
    this.isQuitting = true;
  }
}
