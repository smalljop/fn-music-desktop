import { type BrowserWindow, screen } from 'electron';
import { DEFAULT_MINI_PLAYER_SIZE } from '../../shared/constants';
import type { ConfigStore } from '../config/ConfigStore';
import { FloatingWindowBase, type FloatingWindowBounds } from './FloatingWindowBase';
import { attachDebouncedBoundsSaver, resolveVisibleBounds } from './windowUtils';

/**
 * 迷你悬浮播放器窗口（~328x100，桌面角落常驻、置顶、毛玻璃圆角卡片）
 */
export class MiniPlayerWindow extends FloatingWindowBase {
  private pendingShow = false;

  constructor(
    private readonly configStore: ConfigStore,
    onVisibilityChanged?: (visible: boolean) => void,
  ) {
    super(onVisibilityChanged);
  }

  protected getPageName(): 'mini' {
    return 'mini';
  }

  protected getMacWindowLevel(): 'floating' {
    return 'floating';
  }

  protected resolveCreateBounds(): FloatingWindowBounds {
    const saved = resolveVisibleBounds(this.configStore.get().miniPlayerBounds, DEFAULT_MINI_PLAYER_SIZE);
    if (typeof saved.x === 'number' && typeof saved.y === 'number') {
      return {
        x: saved.x,
        y: saved.y,
        width: DEFAULT_MINI_PLAYER_SIZE.width,
        height: DEFAULT_MINI_PLAYER_SIZE.height,
      };
    }

    // 默认停靠在主屏幕右下角留白处
    const workArea = screen.getPrimaryDisplay().workArea;
    return {
      x: Math.round(workArea.x + workArea.width - DEFAULT_MINI_PLAYER_SIZE.width - 20),
      y: Math.round(workArea.y + workArea.height - DEFAULT_MINI_PLAYER_SIZE.height - 20),
      width: DEFAULT_MINI_PLAYER_SIZE.width,
      height: DEFAULT_MINI_PLAYER_SIZE.height,
    };
  }

  protected onWindowCreated(win: BrowserWindow): void {
    attachDebouncedBoundsSaver(
      win,
      (nextBounds) => this.configStore.save({ miniPlayerBounds: nextBounds }),
      { watchResize: false },
    );
  }

  protected onWindowReady(win: BrowserWindow): void {
    if (!this.pendingShow) return;
    this.pendingShow = false;
    win.showInactive();
    win.webContents.invalidate();
  }

  protected onWindowClosed(): void {
    this.pendingShow = false;
  }

  show(): boolean {
    const win = this.ensureCreated();
    if (!this.isReady) {
      this.pendingShow = true;
      return true;
    }
    win.showInactive();
    win.webContents.invalidate();
    return true;
  }

  hide(): boolean {
    this.pendingShow = false;
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.hide();
    }
    return false;
  }

  toggle(): boolean {
    return this.isVisible() ? this.hide() : this.show();
  }
}
