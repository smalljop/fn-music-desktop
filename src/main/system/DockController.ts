import { existsSync } from 'node:fs';
import { Menu, app, nativeImage } from 'electron';
import type { AppConfig, PlaybackState, PlayerCommand } from '../../shared/types';
import { formatTrayText } from '../../shared/url';
import { resolveDefaultDockIconPath } from './CustomIconService';

export interface DockCallbacks {
  onPlayerCommand: (cmd: PlayerCommand) => void;
  onToggleDesktopLyrics: () => void;
  onOpenSettings: () => void;
}

/**
 * macOS Dock 图标右键快捷菜单控制器
 */
export class DockController {
  private lastSignature = '';
  private lastIconPath = '';
  private currentConfig: AppConfig;
  private currentState: PlaybackState;

  constructor(
    initialConfig: AppConfig,
    initialState: PlaybackState,
    private readonly callbacks: DockCallbacks,
  ) {
    this.currentConfig = initialConfig;
    this.currentState = initialState;
  }

  init(): void {
    this.applyDockIcon(true);
    this.sync(true);
  }

  updateConfig(config: AppConfig): void {
    const iconChanged = config.customDockIconPath !== this.currentConfig.customDockIconPath;
    this.currentConfig = config;
    if (iconChanged) {
      this.applyDockIcon(false);
    }
    this.sync(false);
  }

  private applyDockIcon(force: boolean): void {
    if (process.platform !== 'darwin' || !app.dock) return;
    const customPath = this.currentConfig.customDockIconPath;
    const hasCustom = Boolean(customPath && existsSync(customPath));
    // 正式版未自定义图标且初始启动时保持 .app 包内默认 icns，避免冗余设置
    if (!hasCustom && app.isPackaged && !this.lastIconPath && force) {
      return;
    }

    const targetPath = hasCustom ? customPath : resolveDefaultDockIconPath();
    if (!force && targetPath === this.lastIconPath) return;

    if (targetPath && existsSync(targetPath)) {
      const icon = nativeImage.createFromPath(targetPath);
      if (!icon.isEmpty()) {
        app.dock.setIcon(icon);
        this.lastIconPath = targetPath;
      }
    }
  }

  updatePlaybackState(state: PlaybackState): void {
    this.currentState = state;
    this.sync(false);
  }

  private sync(force: boolean): void {
    if (process.platform !== 'darwin' || !app.dock) return;

    const s = this.currentState;
    const c = this.currentConfig;
    const signature = `${s.title}|${s.artist}|${s.isPlaying ? 1 : 0}|${c.desktopLyricsEnabled ? 1 : 0}`;
    if (!force && signature === this.lastSignature) return;
    this.lastSignature = signature;

    const trackLabel = s.title
      ? formatTrayText(s.artist ? `${s.title} - ${s.artist}` : s.title, 32)
      : '未在播放';

    const menu = Menu.buildFromTemplate([
      { label: `♫ ${trackLabel}`, enabled: false },
      { type: 'separator' },
      {
        label: s.isPlaying ? '暂停播放' : '继续播放',
        click: () => this.callbacks.onPlayerCommand('toggle'),
      },
      {
        label: '上一首',
        click: () => this.callbacks.onPlayerCommand('previous'),
      },
      {
        label: '下一首',
        click: () => this.callbacks.onPlayerCommand('next'),
      },
      { type: 'separator' },
      {
        label: c.desktopLyricsEnabled ? '隐藏桌面歌词' : '显示桌面歌词',
        click: () => this.callbacks.onToggleDesktopLyrics(),
      },
      {
        label: '偏好设置...',
        click: () => this.callbacks.onOpenSettings(),
      },
    ]);

    app.dock.setMenu(menu);
  }
}
