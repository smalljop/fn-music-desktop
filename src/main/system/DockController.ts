import { Menu, app } from 'electron';
import type { AppConfig, PlaybackState, PlayerCommand } from '../../shared/types';
import { formatTrayText } from '../../shared/url';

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
    this.sync(true);
  }

  updateConfig(config: AppConfig): void {
    this.currentConfig = config;
    this.sync(false);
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
