import { BrowserWindow, screen } from 'electron';
import {
  DEFAULT_LYRICS_WINDOW_SIZE,
  IPC_CHANNELS,
} from '../../shared/constants';
import type { AppConfig, PlaybackState } from '../../shared/types';
import type { ConfigStore } from '../config/ConfigStore';
import {
  attachDebouncedBoundsSaver,
  attachRendererCrashRecovery,
  resolvePreloadPath,
  resolveRendererHtmlPath,
  resolveVisibleBounds,
} from './windowUtils';

/**
 * 桌面歌词悬浮窗控制器：
 * - 透明无边框、置顶、支持鼠标穿透锁定
 * - 开启 setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }) 覆盖全屏应用与多桌面
 */
export class LyricsWindow {
  private win: BrowserWindow | null = null;
  private isQuitting = false;

  constructor(
    private readonly configStore: ConfigStore,
    private readonly onShown?: () => void,
  ) {}

  ensureCreated(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      return this.win;
    }

    const config = this.configStore.get();
    const initialBounds = this.resolveInitialBounds(config);

    const win = new BrowserWindow({
      ...initialBounds,
      minWidth: DEFAULT_LYRICS_WINDOW_SIZE.minWidth,
      minHeight: DEFAULT_LYRICS_WINDOW_SIZE.minHeight,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: true,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        preload: resolvePreloadPath('appPreload'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    // 确保歌词在全屏应用与所有 macOS 桌面空间上方保持可见，不被主窗口遮挡
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setAlwaysOnTop(true, 'screen-saver');
    } else {
      win.setAlwaysOnTop(true, 'screen-saver');
    }

    win.setIgnoreMouseEvents(config.desktopLyricsLocked, { forward: true });

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      const latest = this.configStore.get();
      win.setIgnoreMouseEvents(latest.desktopLyricsLocked, { forward: true });
      if (latest.desktopLyricsEnabled) {
        win.showInactive();
      }
    });

    attachDebouncedBoundsSaver(win, (nextBounds) => {
      this.configStore.save({ lyricsWindowBounds: nextBounds });
    });

    attachRendererCrashRecovery(win, 'lyrics', () => this.isQuitting);

    win.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        win.hide();
        this.configStore.save({ desktopLyricsEnabled: false });
      }
    });

    win.on('show', () => {
      this.onShown?.();
    });

    win.on('closed', () => {
      this.win = null;
    });

    this.win = win;
    void win.loadFile(resolveRendererHtmlPath('lyrics'));
    return win;
  }

  applyConfig(config: AppConfig, prev?: AppConfig): void {
    if (
      prev &&
      config.desktopLyricsEnabled === prev.desktopLyricsEnabled &&
      config.desktopLyricsLocked === prev.desktopLyricsLocked &&
      config.desktopLyricsFontSize === prev.desktopLyricsFontSize &&
      config.desktopLyricsOffsetMs === prev.desktopLyricsOffsetMs &&
      config.desktopLyricsTheme === prev.desktopLyricsTheme &&
      config.desktopLyricsColor === prev.desktopLyricsColor &&
      config.themeAccent === prev.themeAccent &&
      config.themeColor === prev.themeColor
    ) {
      return;
    }

    if (config.desktopLyricsEnabled) {
      const isNew = !this.win || this.win.isDestroyed();
      const win = this.ensureCreated();
      this.syncHeightForFontSize(win, config.desktopLyricsFontSize);
      win.setIgnoreMouseEvents(config.desktopLyricsLocked, { forward: true });
      if (!isNew && !win.isVisible()) {
        win.showInactive();
      }
      win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, config);
    } else if (this.win && !this.win.isDestroyed()) {
      this.win.hide();
    }
  }

  broadcastPlaybackState(state: PlaybackState, force = false): void {
    if (this.win && !this.win.isDestroyed() && (force || this.win.isVisible())) {
      this.win.webContents.send(IPC_CHANNELS.PLAYBACK_STATE_CHANGED, state);
    }
  }

  markQuitting(): void {
    this.isQuitting = true;
  }

  private computeRequiredHeight(fontSize: number): number {
    const primaryH = Math.ceil(fontSize * 1.42);
    const secondarySize = Math.max(12, Math.round(fontSize * 0.62));
    const secondaryH = Math.ceil(secondarySize * 1.42);
    return Math.max(DEFAULT_LYRICS_WINDOW_SIZE.height, 58 + primaryH + secondaryH + 18);
  }

  private syncHeightForFontSize(win: BrowserWindow, fontSize: number): void {
    if (win.isDestroyed()) return;
    const requiredHeight = this.computeRequiredHeight(fontSize);
    win.setMinimumSize(DEFAULT_LYRICS_WINDOW_SIZE.minWidth, requiredHeight);
    const bounds = win.getBounds();
    if (bounds.height < requiredHeight) {
      const display = screen.getDisplayMatching(bounds);
      const maxBottom = display.workArea.y + display.workArea.height - 8;
      const nextY =
        bounds.y + requiredHeight > maxBottom
          ? Math.max(display.workArea.y + 8, maxBottom - requiredHeight)
          : bounds.y;
      win.setBounds({ ...bounds, y: nextY, height: requiredHeight }, false);
    }
  }

  private resolveInitialBounds(config: AppConfig): {
    x: number;
    y: number;
    width: number;
    height: number;
  } {
    const saved = resolveVisibleBounds(config.lyricsWindowBounds, DEFAULT_LYRICS_WINDOW_SIZE);
    if (typeof saved.x === 'number' && typeof saved.y === 'number') {
      return {
        x: saved.x,
        y: saved.y,
        width: saved.width,
        height: saved.height,
      };
    }

    // 默认置于主显示器底部居中上方
    const workArea = screen.getPrimaryDisplay().workArea;
    const width = DEFAULT_LYRICS_WINDOW_SIZE.width;
    const height = DEFAULT_LYRICS_WINDOW_SIZE.height;
    return {
      x: Math.round(workArea.x + (workArea.width - width) / 2),
      y: Math.round(workArea.y + workArea.height - height - 42),
      width,
      height,
    };
  }
}
