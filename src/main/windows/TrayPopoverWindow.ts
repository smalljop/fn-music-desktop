import { type BrowserWindow, type Rectangle, screen } from 'electron';
import {
  DEFAULT_POPOVER_WINDOW_SIZE,
  IPC_CHANNELS,
  TRAY_POPOVER_BLUR_TOGGLE_GUARD_MS,
} from '../../shared/constants';
import { FloatingWindowBase, type FloatingWindowBounds } from './FloatingWindowBase';

/**
 * 菜单栏左键点击弹出的毛玻璃快捷控制面板
 */
export class TrayPopoverWindow extends FloatingWindowBase {
  private pendingShow: Rectangle | null = null;
  private lastBlurHiddenAt = 0;

  protected getPageName(): 'popover' {
    return 'popover';
  }

  protected getMacWindowLevel(): 'pop-up-menu' {
    return 'pop-up-menu';
  }

  protected resolveCreateBounds(): FloatingWindowBounds {
    return {
      width: DEFAULT_POPOVER_WINDOW_SIZE.width,
      height: DEFAULT_POPOVER_WINDOW_SIZE.height,
    };
  }

  protected onWindowCreated(win: BrowserWindow): void {
    win.on('blur', () => {
      if (this.isVisible()) {
        this.lastBlurHiddenAt = Date.now();
        this.hide();
      }
    });
  }

  protected onWindowReady(win: BrowserWindow): void {
    if (!this.pendingShow) return;
    const trayBounds = this.pendingShow;
    this.pendingShow = null;
    this.presentNearTray(win, trayBounds);
  }

  protected onWindowClosed(): void {
    this.pendingShow = null;
  }

  onTrayClick(trayBounds: Rectangle): void {
    if (this.isVisible()) {
      this.hide();
      return;
    }
    // 面板展开时再次点击托盘会先触发 blur 隐藏，短时间窗口内忽略紧随其后的 click 避免重新闪开
    if (Date.now() - this.lastBlurHiddenAt < TRAY_POPOVER_BLUR_TOGGLE_GUARD_MS) {
      return;
    }
    this.showNearTray(trayBounds);
  }

  hide(): void {
    this.pendingShow = null;
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.hide();
    }
  }

  broadcastMiniPlayerVisibility(visible: boolean): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send(IPC_CHANNELS.MINI_PLAYER_VISIBILITY_CHANGED, visible);
    }
  }

  private showNearTray(trayBounds: Rectangle): void {
    const win = this.ensureCreated();
    if (!this.isReady) {
      this.pendingShow = trayBounds;
      return;
    }
    this.presentNearTray(win, trayBounds);
  }

  private presentNearTray(win: BrowserWindow, trayBounds: Rectangle): void {
    const { width, height } = DEFAULT_POPOVER_WINDOW_SIZE;
    const display = screen.getDisplayNearestPoint({
      x: Math.round(trayBounds.x + trayBounds.width / 2),
      y: Math.round(trayBounds.y),
    });
    const area = display.workArea;

    // 水平居中对齐托盘图标并限制在屏幕工作区内，垂直紧贴菜单栏下方
    const rawX = Math.round(trayBounds.x + trayBounds.width / 2 - width / 2);
    const x = Math.max(area.x + 8, Math.min(rawX, area.x + area.width - width - 8));
    const y = Math.max(area.y + 4, Math.round(trayBounds.y + trayBounds.height + 6));

    const currentBounds = win.getBounds();
    if (
      currentBounds.x !== x ||
      currentBounds.y !== y ||
      currentBounds.width !== width ||
      currentBounds.height !== height
    ) {
      win.setBounds({ x, y, width, height }, false);
    }
    win.show();
    win.focus();
    win.webContents.invalidate();
  }
}
