import { type BrowserWindow, screen } from 'electron';
import {
  DEFAULT_HUD_WINDOW_SIZE,
  HUD_DISPLAY_DURATION_MS,
} from '../../shared/constants';
import type { PlaybackState } from '../../shared/types';
import { FloatingWindowBase, type FloatingWindowBounds } from './FloatingWindowBase';

/**
 * 后台切歌轻提示浮窗（右上角毛玻璃胶囊，全程鼠标穿透、不抢焦点，展示后自动隐藏零空转）
 */
export class HudWindow extends FloatingWindowBase {
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingState: PlaybackState | null = null;

  protected getPageName(): 'hud' {
    return 'hud';
  }

  protected getMacWindowLevel(): 'pop-up-menu' {
    return 'pop-up-menu';
  }

  protected getExtraWindowOptions(): Partial<Electron.BrowserWindowConstructorOptions> {
    return {
      focusable: false,
      hasShadow: false,
    };
  }

  protected resolveCreateBounds(): FloatingWindowBounds {
    const workArea = screen.getPrimaryDisplay().workArea;
    return {
      x: Math.round(workArea.x + workArea.width - DEFAULT_HUD_WINDOW_SIZE.width - 18),
      y: Math.round(workArea.y + 14),
      width: DEFAULT_HUD_WINDOW_SIZE.width,
      height: DEFAULT_HUD_WINDOW_SIZE.height,
    };
  }

  protected onWindowCreated(win: BrowserWindow): void {
    win.setIgnoreMouseEvents(true);
  }

  protected onWindowReady(win: BrowserWindow): void {
    if (this.pendingState) {
      const state = this.pendingState;
      this.pendingState = null;
      this.presentNow(win, state);
    }
  }

  protected onWindowClosed(): void {
    this.clearHideTimer();
    this.pendingState = null;
  }

  notifyTrackChange(state: PlaybackState): void {
    const win = this.ensureCreated();
    this.repositionToTopRight(win);

    if (!this.isReady) {
      this.pendingState = state;
      return;
    }
    this.presentNow(win, state);
  }

  hide(): void {
    this.clearHideTimer();
    this.pendingState = null;
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.hide();
    }
  }

  override markQuitting(): void {
    super.markQuitting();
    this.clearHideTimer();
  }

  private presentNow(win: BrowserWindow, state: PlaybackState): void {
    this.clearHideTimer();
    win.setIgnoreMouseEvents(true);
    this.broadcastPlaybackState(state, true);
    if (!win.isVisible()) {
      win.showInactive();
    }
    win.webContents.invalidate();

    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
        this.win.hide();
      }
    }, HUD_DISPLAY_DURATION_MS);
  }

  private repositionToTopRight(win: BrowserWindow): void {
    if (win.isDestroyed()) return;
    const next = this.resolveCreateBounds();
    if (typeof next.x === 'number' && typeof next.y === 'number') {
      win.setPosition(next.x, next.y, false);
    }
  }

  private clearHideTimer(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }
}
