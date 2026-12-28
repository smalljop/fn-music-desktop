import { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants';
import type { AppConfig, PlaybackState } from '../../shared/types';
import {
  attachRendererCrashRecovery,
  invalidateWindowIfVisible,
  resolvePreloadPath,
  resolveRendererHtmlPath,
} from './windowUtils';

const POSTER_WINDOW_SIZE = {
  width: 416,
  height: 572,
} as const;

/**
 * 歌词分享海报预览与导出窗口（按需懒创建，支持一键复制高清 PNG 到剪贴板或保存到本地）
 */
export class PosterWindow {
  private win: BrowserWindow | null = null;
  private isQuitting = false;
  private isReady = false;
  private pendingOpen = false;

  constructor(private readonly onReadySync?: () => void) {}

  open(): void {
    if (this.win && !this.win.isDestroyed()) {
      if (this.isReady) {
        this.onReadySync?.();
        this.win.show();
        this.win.focus();
      } else {
        this.pendingOpen = true;
      }
      return;
    }

    const win = new BrowserWindow({
      width: POSTER_WINDOW_SIZE.width,
      height: POSTER_WINDOW_SIZE.height,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      title: '歌词分享卡片',
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 14 },
      backgroundColor: '#151320',
      show: false,
      webPreferences: {
        preload: resolvePreloadPath('appPreload'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: true,
      },
    });

    win.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      this.win = null;
      this.isReady = false;
      this.pendingOpen = false;
    });

    win.webContents.on('did-finish-load', () => {
      this.isReady = true;
      this.onReadySync?.();
      if (this.pendingOpen && !win.isDestroyed()) {
        this.pendingOpen = false;
        win.show();
        win.focus();
      }
    });

    attachRendererCrashRecovery(
      win,
      'poster',
      () => this.isQuitting,
      () => {
        this.isReady = false;
      },
    );

    this.win = win;
    this.isReady = false;
    this.pendingOpen = true;
    void win.loadFile(resolveRendererHtmlPath('poster'));
  }

  broadcastPlaybackState(state: PlaybackState, force = false): void {
    if (this.win && !this.win.isDestroyed() && (force || this.win.isVisible())) {
      this.win.webContents.send(IPC_CHANNELS.PLAYBACK_STATE_CHANGED, state);
    }
  }

  broadcastConfig(config: AppConfig, force = false): void {
    if (this.win && !this.win.isDestroyed() && (force || this.win.isVisible())) {
      this.win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, config);
    }
  }

  invalidateIfVisible(): void {
    invalidateWindowIfVisible(this.win);
  }

  markQuitting(): void {
    this.isQuitting = true;
  }
}
