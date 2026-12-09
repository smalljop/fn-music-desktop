import { BrowserWindow } from 'electron';
import { resolveAppDisplayName } from '../../shared/branding';
import {
  DEFAULT_SETTINGS_WINDOW_SIZE,
  IPC_CHANNELS,
} from '../../shared/constants';
import type { AppConfig } from '../../shared/types';
import type { ConfigStore } from '../config/ConfigStore';
import { resolvePreloadPath, resolveRendererHtmlPath } from './windowUtils';

/**
 * 偏好设置窗口控制器（单例）
 */
export class SettingsWindow {
  private win: BrowserWindow | null = null;

  constructor(private readonly configStore: ConfigStore) {}

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  open(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }

    const displayName = resolveAppDisplayName(this.configStore.get().customAppName);
    const win = new BrowserWindow({
      width: DEFAULT_SETTINGS_WINDOW_SIZE.width,
      height: DEFAULT_SETTINGS_WINDOW_SIZE.height,
      minWidth: DEFAULT_SETTINGS_WINDOW_SIZE.minWidth,
      minHeight: DEFAULT_SETTINGS_WINDOW_SIZE.minHeight,
      title: `${displayName} · 偏好设置`,
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 16 },
      backgroundColor: process.platform === 'darwin' ? '#00000000' : '#171520',
      ...(process.platform === 'darwin'
        ? { vibrancy: 'under-window' as const, visualEffectState: 'active' as const }
        : {}),
      show: false,
      webPreferences: {
        preload: resolvePreloadPath('appPreload'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.show();
      }
    });

    win.on('closed', () => {
      this.win = null;
    });

    this.win = win;
    void win.loadFile(resolveRendererHtmlPath('settings'));
    return win;
  }

  applyConfig(next: AppConfig, prev: AppConfig): void {
    const win = this.getWindow();
    if (!win) return;
    if (next.customAppName !== prev.customAppName) {
      win.setTitle(`${resolveAppDisplayName(next.customAppName)} · 偏好设置`);
    }
  }

  broadcastConfig(config: AppConfig): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send(IPC_CHANNELS.CONFIG_UPDATED, config);
    }
  }
}
