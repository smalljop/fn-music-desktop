import { type BrowserWindow, screen } from 'electron';
import { DEFAULT_MINI_PLAYER_SIZE, DEFAULT_MINI_VINYL_SIZE } from '../../shared/constants';
import type { MiniPlayerSkin } from '../../shared/types';
import type { ConfigStore } from '../config/ConfigStore';
import { FloatingWindowBase, type FloatingWindowBounds } from './FloatingWindowBase';
import { attachDebouncedBoundsSaver, resolveVisibleBounds } from './windowUtils';

function getSkinWindowSize(skin: MiniPlayerSkin): { width: number; height: number } {
  return skin === 'vinyl' ? DEFAULT_MINI_VINYL_SIZE : DEFAULT_MINI_PLAYER_SIZE;
}

/**
 * 迷你悬浮播放器窗口（支持经典卡片 328x100 与复古黑胶唱机 344x136 双皮肤切换）
 */
export class MiniPlayerWindow extends FloatingWindowBase {
  private pendingShow = false;
  private lastAppliedSkin: MiniPlayerSkin | null = null;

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
    const skin = this.configStore.get().miniPlayerSkin;
    this.lastAppliedSkin = skin;
    const size = getSkinWindowSize(skin);
    const saved = resolveVisibleBounds(this.configStore.get().miniPlayerBounds, size);
    if (typeof saved.x === 'number' && typeof saved.y === 'number') {
      return {
        x: saved.x,
        y: saved.y,
        width: size.width,
        height: size.height,
      };
    }

    // 默认停靠在主屏幕右下角留白处
    const workArea = screen.getPrimaryDisplay().workArea;
    return {
      x: Math.round(workArea.x + workArea.width - size.width - 20),
      y: Math.round(workArea.y + workArea.height - size.height - 20),
      width: size.width,
      height: size.height,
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

  syncSkinSize(skin: MiniPlayerSkin): void {
    if (this.lastAppliedSkin === skin) return;
    this.lastAppliedSkin = skin;
    if (!this.win || this.win.isDestroyed()) return;
    const size = getSkinWindowSize(skin);
    this.win.setSize(size.width, size.height, false);
  }
}
