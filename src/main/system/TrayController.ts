import { existsSync } from 'node:fs';
import { Menu, type Rectangle, Tray, nativeImage } from 'electron';
import { resolveAppDisplayName } from '../../shared/branding';
import type { AppConfig, PlaybackState, PlayerCommand } from '../../shared/types';
import { formatTrayText } from '../../shared/url';
import { resolveDefaultTrayIconPath } from './CustomIconService';

export interface TrayCallbacks {
  onTrayClick: (bounds: Rectangle) => void;
  onShowMain: () => void;
  onOpenSettings: () => void;
  onProbeAndConnect: () => void;
  onPlayerCommand: (cmd: PlayerCommand) => void;
  onToggleTrayLyric: () => void;
  onToggleDesktopLyrics: () => void;
  onToggleDesktopLyricsLock: () => void;
  onQuit: () => void;
}

/**
 * 菜单栏托盘与单行歌词控制器（左键点击弹出快捷控制面板，右键弹出系统菜单）
 */
export class TrayController {
  private tray: Tray | null = null;
  private contextMenu: Menu | null = null;
  private lastTitle = '';
  private lastMenuSignature = '';
  private currentConfig: AppConfig;
  private currentState: PlaybackState;

  constructor(
    initialConfig: AppConfig,
    initialState: PlaybackState,
    private readonly callbacks: TrayCallbacks,
  ) {
    this.currentConfig = initialConfig;
    this.currentState = initialState;
  }

  init(): void {
    if (this.tray) return;
    this.tray = new Tray(this.buildTrayIcon());
    this.tray.setToolTip(resolveAppDisplayName(this.currentConfig.customAppName));
    this.tray.on('click', () => {
      if (this.tray) {
        this.callbacks.onTrayClick(this.tray.getBounds());
      }
    });
    this.tray.on('right-click', () => {
      if (this.tray && this.contextMenu) {
        this.tray.popUpContextMenu(this.contextMenu);
      }
    });
    this.syncTitle();
    this.syncMenu(true);
  }

  updateConfig(config: AppConfig): void {
    const prev = this.currentConfig;
    this.currentConfig = config;
    if (
      config.customTrayIconPath !== prev.customTrayIconPath ||
      config.customTrayIconTemplate !== prev.customTrayIconTemplate
    ) {
      this.tray?.setImage(this.buildTrayIcon());
    }
    if (config.customAppName !== prev.customAppName) {
      this.tray?.setToolTip(resolveAppDisplayName(config.customAppName));
    }
    this.syncTitle();
    this.syncMenu(false);
  }

  private buildTrayIcon(): Electron.NativeImage {
    const customPath = this.currentConfig.customTrayIconPath;
    const useCustom = Boolean(customPath && existsSync(customPath));
    const iconPath = useCustom ? customPath : resolveDefaultTrayIconPath();
    const rawIcon = nativeImage.createFromPath(iconPath);
    const icon = rawIcon.isEmpty()
      ? nativeImage.createEmpty()
      : rawIcon.resize({ width: 18, height: 18, quality: 'best' });
    if (process.platform === 'darwin') {
      icon.setTemplateImage(useCustom ? this.currentConfig.customTrayIconTemplate : true);
    }
    return icon;
  }

  updatePlaybackState(state: PlaybackState): void {
    this.currentState = state;
    this.syncTitle();
    this.syncMenu(false);
  }

  destroy(): void {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }

  private computeTrayTitle(): string {
    if (!this.currentConfig.showTrayLyric) {
      return '';
    }
    const { currentLyric, title, artist } = this.currentState;
    if (currentLyric) {
      return formatTrayText(currentLyric, 28);
    }
    if (title && artist) {
      return formatTrayText(`${title} - ${artist}`, 26);
    }
    if (title) {
      return formatTrayText(title, 26);
    }
    return '';
  }

  private syncTitle(): void {
    if (!this.tray || process.platform !== 'darwin') return;
    const nextTitle = this.computeTrayTitle();
    if (nextTitle === this.lastTitle) return;
    this.lastTitle = nextTitle;
    this.tray.setTitle(nextTitle ? ` ${nextTitle}` : '', { fontType: 'monospacedDigit' });
  }

  private syncMenu(force: boolean): void {
    if (!this.tray) return;

    const s = this.currentState;
    const c = this.currentConfig;
    const displayName = resolveAppDisplayName(c.customAppName);
    const signature = [
      s.title,
      s.artist,
      s.isPlaying ? '1' : '0',
      s.isFavorite ? '1' : '0',
      c.showTrayLyric ? '1' : '0',
      c.desktopLyricsEnabled ? '1' : '0',
      c.desktopLyricsLocked ? '1' : '0',
      displayName,
    ].join('|');

    if (!force && signature === this.lastMenuSignature) return;
    this.lastMenuSignature = signature;

    const trackLabel = s.title
      ? formatTrayText(s.artist ? `${s.title} - ${s.artist}` : s.title, 34)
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
      {
        label: s.isFavorite ? '♥ 取消收藏当前歌曲' : '♡ 收藏当前歌曲',
        click: () => this.callbacks.onPlayerCommand('favorite'),
      },
      { type: 'separator' },
      {
        label: '菜单栏显示单行歌词',
        type: 'checkbox',
        checked: c.showTrayLyric,
        click: () => this.callbacks.onToggleTrayLyric(),
      },
      {
        label: '显示桌面歌词浮窗',
        type: 'checkbox',
        checked: c.desktopLyricsEnabled,
        click: () => this.callbacks.onToggleDesktopLyrics(),
      },
      {
        label: '锁定桌面歌词',
        type: 'checkbox',
        checked: c.desktopLyricsLocked,
        enabled: c.desktopLyricsEnabled,
        click: () => this.callbacks.onToggleDesktopLyricsLock(),
      },
      { type: 'separator' },
      {
        label: '重新探测并切换 NAS 线路',
        click: () => this.callbacks.onProbeAndConnect(),
      },
      {
        label: '偏好设置...',
        click: () => this.callbacks.onOpenSettings(),
      },
      {
        label: '显示主窗口',
        click: () => this.callbacks.onShowMain(),
      },
      { type: 'separator' },
      {
        label: `退出${displayName}`,
        click: () => this.callbacks.onQuit(),
      },
    ]);

    this.contextMenu = menu;
  }
}
