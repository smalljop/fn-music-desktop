import { type BrowserWindow, screen } from 'electron';
import { DEFAULT_NOTCH_WINDOW_SIZE } from '../../shared/constants';
import { FloatingWindowBase, type FloatingWindowBounds } from './FloatingWindowBase';
import { computeTopCenterBounds } from './windowUtils';

/**
 * 刘海屏灵动岛窗口（紧贴主显示器物理顶端居中，透明区 forward 鼠标穿透，悬停胶囊展开控制面板）
 */
export class NotchWindow extends FloatingWindowBase {
  private pendingShow = false;
  private expanded = false;
  private displayListenersAttached = false;
  private readonly handleDisplayChange = () => {
    this.repositionToTopCenter();
  };

  protected getPageName(): 'notch' {
    return 'notch';
  }

  protected getMacWindowLevel(): 'screen-saver' {
    return 'screen-saver';
  }

  protected getExtraWindowOptions(): Partial<Electron.BrowserWindowConstructorOptions> {
    return {
      focusable: false,
      hasShadow: false,
      enableLargerThanScreen: true,
    };
  }

  protected resolveCreateBounds(): FloatingWindowBounds {
    const primary = screen.getPrimaryDisplay();
    return computeTopCenterBounds(primary.bounds, DEFAULT_NOTCH_WINDOW_SIZE);
  }

  protected onWindowCreated(win: BrowserWindow): void {
    // 默认收起态开启 forward 鼠标穿透：透明外围绝不阻挡菜单栏与下方应用点击，鼠标移入顶部胶囊时再解除穿透
    win.setIgnoreMouseEvents(true, { forward: true });
    this.attachDisplayListeners();
  }

  protected onWindowReady(win: BrowserWindow): void {
    if (!this.pendingShow) return;
    this.pendingShow = false;
    this.repositionToTopCenter();
    win.showInactive();
    win.webContents.invalidate();
  }

  protected onWindowClosed(): void {
    this.pendingShow = false;
    this.expanded = false;
    this.detachDisplayListeners();
  }

  setEnabled(enabled: boolean): void {
    if (enabled) {
      this.show();
    } else {
      this.hide();
    }
  }

  setHoverExpanded(expanded: boolean): void {
    this.expanded = Boolean(expanded);
    if (!this.win || this.win.isDestroyed()) return;
    if (this.expanded) {
      this.win.setIgnoreMouseEvents(false);
    } else {
      this.win.setIgnoreMouseEvents(true, { forward: true });
    }
  }

  isExpanded(): boolean {
    return this.isVisible() && this.expanded;
  }

  show(): void {
    const win = this.ensureCreated();
    this.repositionToTopCenter();
    if (!this.isReady) {
      this.pendingShow = true;
      return;
    }
    win.showInactive();
    win.webContents.invalidate();
  }

  hide(): void {
    this.pendingShow = false;
    this.expanded = false;
    if (this.win && !this.win.isDestroyed()) {
      this.win.setIgnoreMouseEvents(true, { forward: true });
      if (this.win.isVisible()) {
        this.win.hide();
      }
    }
  }

  override markQuitting(): void {
    super.markQuitting();
    this.detachDisplayListeners();
  }

  private repositionToTopCenter(): void {
    if (!this.win || this.win.isDestroyed()) return;
    const target = computeTopCenterBounds(
      screen.getPrimaryDisplay().bounds,
      DEFAULT_NOTCH_WINDOW_SIZE,
    );
    this.win.setBounds(target, false);
  }

  private attachDisplayListeners(): void {
    if (this.displayListenersAttached) return;
    this.displayListenersAttached = true;
    screen.on('display-metrics-changed', this.handleDisplayChange);
    screen.on('display-added', this.handleDisplayChange);
    screen.on('display-removed', this.handleDisplayChange);
  }

  private detachDisplayListeners(): void {
    if (!this.displayListenersAttached) return;
    this.displayListenersAttached = false;
    screen.removeListener('display-metrics-changed', this.handleDisplayChange);
    screen.removeListener('display-added', this.handleDisplayChange);
    screen.removeListener('display-removed', this.handleDisplayChange);
  }
}
