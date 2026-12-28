import { createHash } from 'node:crypto';
import { ipcMain, shell } from 'electron';
import { resolveThemePalette } from '../../shared/theme';
import { IPC_CHANNELS } from '../../shared/constants';
import type {
  AppConfig,
  AudioEffectsConfig,
  BridgeRuntimeOptions,
  CustomIconTarget,
  PlaybackState,
  PlayerCommandPayload,
  SleepTimerCommand,
  StatsTimeRange,
} from '../../shared/types';
import type { ConfigStore } from '../config/ConfigStore';
import type { OnlineLyricService } from '../lyrics/OnlineLyricService';
import { probeNasEndpoints } from '../network/NetworkService';
import type { UpdateService } from '../network/UpdateService';
import type { PlaybackStore } from '../state/PlaybackStore';
import type { SleepTimerService } from '../state/SleepTimerService';
import type { ListeningStatsStore } from '../stats/ListeningStatsStore';
import type { CustomIconService } from '../system/CustomIconService';
import type { PosterExportService } from '../system/PosterExportService';
import type { ShortcutManager } from '../system/ShortcutManager';
import type { MainWindow } from '../windows/MainWindow';
import type { MiniPlayerWindow } from '../windows/MiniPlayerWindow';
import type { PosterWindow } from '../windows/PosterWindow';
import type { SettingsWindow } from '../windows/SettingsWindow';
import type { TrayPopoverWindow } from '../windows/TrayPopoverWindow';

export interface IpcDependencies {
  configStore: ConfigStore;
  playbackStore: PlaybackStore;
  sleepTimerService: SleepTimerService;
  listeningStatsStore: ListeningStatsStore;
  onlineLyricService: OnlineLyricService;
  updateService: UpdateService;
  customIconService: CustomIconService;
  posterExportService: PosterExportService;
  shortcutManager: ShortcutManager;
  mainWindow: MainWindow;
  miniPlayerWindow: MiniPlayerWindow;
  posterWindow: PosterWindow;
  settingsWindow: SettingsWindow;
  popoverWindow: TrayPopoverWindow;
  onSpectrumBars?: (bars: number[]) => void;
  onNotchHoverChanged: (expanded: boolean) => void;
  onClearSessionData: () => Promise<void>;
  onQuitApp: () => void;
}

/**
 * 注册全部主进程 IPC 通道
 */
export function registerIpcHandlers(deps: IpcDependencies): void {
  const {
    configStore,
    playbackStore,
    sleepTimerService,
    listeningStatsStore,
    onlineLyricService,
    updateService,
    customIconService,
    posterExportService,
    shortcutManager,
    mainWindow,
    miniPlayerWindow,
    posterWindow,
    settingsWindow,
    popoverWindow,
    onNotchHoverChanged,
    onClearSessionData,
    onQuitApp,
  } = deps;

  // 配置查询与保存
  ipcMain.handle(IPC_CHANNELS.CONFIG_GET, () => configStore.get());

  ipcMain.handle(IPC_CHANNELS.CONFIG_SAVE, (_event, nextConfig: Partial<AppConfig>) =>
    configStore.save(nextConfig),
  );

  ipcMain.handle(IPC_CHANNELS.SHORTCUTS_GET_STATUS, () => shortcutManager.getRegistrationStatus());

  // 供远程页 preload 同步读取初始桥接参数
  ipcMain.on(IPC_CHANNELS.CONFIG_GET_BRIDGE_OPTIONS, (event) => {
    const cfg = configStore.get();
    const options: BridgeRuntimeOptions = {
      macosCssEnabled: cfg.injectMacosCss,
      audioEffects: cfg.audioEffects,
      desktopLyricsEnabled: cfg.desktopLyricsEnabled,
      desktopLyricsOffsetMs: cfg.desktopLyricsOffsetMs,
      onlineLyricFallback: cfg.onlineLyricFallback,
      pauseOnDeviceDisconnect: cfg.pauseOnDeviceDisconnect,
      miniPlayerVisible: miniPlayerWindow.isVisible(),
      sleepTimer: sleepTimerService.getState(),
      spectrumActive: popoverWindow.isVisible() || miniPlayerWindow.isVisible(),
      windowVisible: mainWindow.isVisible(),
    };
    event.returnValue = options;
  });

  // 供桥接层为主动拉取 /lyric/list 计算 authx 签名（纯 MD5 计算，不暴露任何敏感能力）
  const FN_AUTHX_SECRET = 'NDzZTVxnRKP8Z0jXg1VAMonaG8akvh';
  const FN_AUTHX_API_KEY = '6D5602D4-A342-4799-A0F0-BB795E7167D0';
  const md5 = (input: string) => createHash('md5').update(input).digest('hex');

  ipcMain.handle(IPC_CHANNELS.BRIDGE_SIGN_AUTHX, (_event, pathname: string, query: string) => {
    const safePath = typeof pathname === 'string' ? pathname : '';
    const safeQuery = typeof query === 'string' ? query : '';
    const nonce = String(Math.floor(Math.random() * 9e5) + 1e5);
    const timestamp = String(Date.now());
    let decodedQuery = safeQuery;
    try {
      decodedQuery = decodeURIComponent(safeQuery.replace(/%(?![0-9A-Fa-f]{2})/g, '%25'));
    } catch {
      decodedQuery = safeQuery;
    }
    const raw = [FN_AUTHX_SECRET, safePath, nonce, timestamp, md5(decodedQuery), FN_AUTHX_API_KEY].join('_');
    return `nonce=${nonce}&timestamp=${timestamp}&sign=${md5(raw)}`;
  });

  // NAS 内外网探测与跳转
  ipcMain.handle(IPC_CHANNELS.NETWORK_PROBE_AND_CONNECT, async (_event, autoNavigate = true) => {
    const result = await probeNasEndpoints(configStore.get());
    if (autoNavigate && result.selectedUrl) {
      await mainWindow.navigateToMusicUrl(result.selectedUrl);
    }
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.NETWORK_NAVIGATE, async (_event, url: string) => {
    await mainWindow.navigateToMusicUrl(url);
  });

  ipcMain.handle(IPC_CHANNELS.SESSION_CLEAR_DATA, async () => {
    await onClearSessionData();
  });

  // 播放状态读写与指令分发
  ipcMain.handle(IPC_CHANNELS.PLAYBACK_GET_STATE, () => playbackStore.get());

  ipcMain.on(IPC_CHANNELS.PLAYBACK_REPORT_STATE, (_event, state: Partial<PlaybackState>) => {
    playbackStore.update(state);
  });

  // 接收远程飞牛音乐页面上报的当前主题色，仅在值变化时落盘并广播给所有本地窗口
  ipcMain.on(IPC_CHANNELS.THEME_REPORT, (_event, payload: { accent?: unknown; color?: unknown }) => {
    if (!payload || typeof payload !== 'object') return;
    const palette = resolveThemePalette(payload.accent, payload.color);
    const current = configStore.get();
    if (current.themeAccent === palette.id && current.themeColor === palette.primary) {
      return;
    }
    configStore.save({
      themeAccent: palette.id,
      themeColor: palette.primary,
    });
  });

  ipcMain.handle(IPC_CHANNELS.PLAYBACK_COMMAND, (_event, payload: PlayerCommandPayload) => {
    if (payload?.command) {
      mainWindow.sendPlayerCommand(payload.command, payload.value);
    }
  });

  // 专业音效与频谱
  ipcMain.handle(IPC_CHANNELS.AUDIO_SET_EFFECTS, (_event, effects: Partial<AudioEffectsConfig>) =>
    configStore.save({ audioEffects: effects as AudioEffectsConfig }).audioEffects,
  );

  ipcMain.on(IPC_CHANNELS.AUDIO_SPECTRUM_REPORT, (_event, bars: number[]) => {
    if (!Array.isArray(bars)) return;
    popoverWindow.broadcastSpectrum(bars);
    miniPlayerWindow.broadcastSpectrum(bars);
    deps.onSpectrumBars?.(bars);
  });

  // 睡眠定时关闭
  ipcMain.handle(IPC_CHANNELS.SLEEP_TIMER_GET, () => sleepTimerService.getState());

  ipcMain.handle(IPC_CHANNELS.SLEEP_TIMER_SET, (_event, cmd: SleepTimerCommand) =>
    sleepTimerService.applyCommand(cmd),
  );

  // 窗口、迷你播放器与桌面歌词控制
  ipcMain.handle(IPC_CHANNELS.WINDOW_SHOW_MAIN, () => {
    popoverWindow.hide();
    mainWindow.showAndFocus();
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_OPEN_SETTINGS, () => {
    popoverWindow.hide();
    settingsWindow.open();
  });

  ipcMain.handle(IPC_CHANNELS.MINI_PLAYER_TOGGLE, () => miniPlayerWindow.toggle());

  ipcMain.handle(IPC_CHANNELS.MINI_PLAYER_SET_VISIBLE, (_event, visible: boolean) =>
    visible ? miniPlayerWindow.show() : miniPlayerWindow.hide(),
  );

  ipcMain.handle(IPC_CHANNELS.MINI_PLAYER_GET_VISIBLE, () => miniPlayerWindow.isVisible());

  ipcMain.on(IPC_CHANNELS.NOTCH_SET_HOVER, (_event, expanded: boolean) => {
    onNotchHoverChanged(Boolean(expanded));
  });

  ipcMain.handle(IPC_CHANNELS.POSTER_OPEN, () => {
    popoverWindow.hide();
    posterWindow.open();
  });

  ipcMain.handle(IPC_CHANNELS.POSTER_FETCH_IMAGE_DATA_URL, (_event, url: string) =>
    posterExportService.fetchImageAsDataUrl(url),
  );

  ipcMain.handle(IPC_CHANNELS.POSTER_COPY_IMAGE, (_event, dataUrl: string) =>
    posterExportService.copyImageDataUrl(dataUrl),
  );

  ipcMain.handle(
    IPC_CHANNELS.POSTER_SAVE_IMAGE,
    (_event, dataUrl: string, defaultName: string) =>
      posterExportService.saveImageDataUrl(dataUrl, defaultName),
  );

  ipcMain.handle(IPC_CHANNELS.STATS_GET_SUMMARY, (_event, range: StatsTimeRange) => {
    const validRange: StatsTimeRange =
      range === 'week' || range === 'month' || range === 'all' ? range : 'week';
    return listeningStatsStore.getSummary(validRange);
  });

  ipcMain.handle(IPC_CHANNELS.STATS_CLEAR, () => listeningStatsStore.clear());

  ipcMain.handle(IPC_CHANNELS.APP_QUIT, () => {
    onQuitApp();
  });

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_EXTERNAL, async (_event, url: string) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) {
      return;
    }
    await shell.openExternal(url.trim());
  });

  ipcMain.handle(IPC_CHANNELS.APP_PICK_CUSTOM_ICON, (_event, target: CustomIconTarget) => {
    if (target !== 'dock' && target !== 'tray') {
      return { cancelled: true, error: '无效的图标目标' };
    }
    return customIconService.pickAndSaveIcon(target, settingsWindow.getWindow());
  });

  ipcMain.handle(IPC_CHANNELS.APP_GET_CUSTOM_ICON_PREVIEW, (_event, target: CustomIconTarget) => {
    if (target !== 'dock' && target !== 'tray') {
      return '';
    }
    return customIconService.getIconPreviewDataUrl(target);
  });

  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, () => updateService.checkForUpdates());

  ipcMain.on(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, () => {
    mainWindow.toggleMaximize();
  });

  ipcMain.handle(IPC_CHANNELS.LYRICS_SET_VISIBLE, (_event, visible?: boolean) => {
    const nextVisible =
      typeof visible === 'boolean' ? visible : !configStore.get().desktopLyricsEnabled;
    configStore.save({ desktopLyricsEnabled: nextVisible });
  });

  ipcMain.handle(
    IPC_CHANNELS.LYRICS_FETCH_ONLINE,
    async (_event, title: string, artist: string, duration?: number) => {
      const cfg = configStore.get();
      if (!cfg.onlineLyricFallback) return '';
      return onlineLyricService.fetchSyncedLyric(title, artist, duration, cfg.onlineLyricApiUrl);
    },
  );
}
