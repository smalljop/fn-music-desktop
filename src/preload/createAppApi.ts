import { ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '../shared/constants';
import type { ShortcutRegistrationStatus } from '../shared/shortcuts';
import type {
  AppConfig,
  AudioEffectsConfig,
  CustomIconTarget,
  FnMusicAppApi,
  ListeningStatsSummary,
  PickCustomIconResult,
  PlaybackState,
  PlayerCommand,
  ProbeResult,
  SleepTimerCommand,
  SleepTimerState,
  StatsTimeRange,
  UpdateCheckResult,
} from '../shared/types';

/**
 * 创建本地渲染页面（启动页 / 桌面歌词 / 偏好设置 / 托盘弹窗 / 迷你播放器）共享的预加载 API
 */
export function createAppApi(): FnMusicAppApi {
  return {
    getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.CONFIG_GET) as Promise<AppConfig>,

    saveConfig: (config: Partial<AppConfig>) =>
      ipcRenderer.invoke(IPC_CHANNELS.CONFIG_SAVE, config) as Promise<AppConfig>,

    getShortcutStatus: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SHORTCUTS_GET_STATUS) as Promise<ShortcutRegistrationStatus>,

    probeAndConnect: (autoNavigate = true) =>
      ipcRenderer.invoke(IPC_CHANNELS.NETWORK_PROBE_AND_CONNECT, autoNavigate) as Promise<ProbeResult>,

    navigateToUrl: (url: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.NETWORK_NAVIGATE, url) as Promise<void>,

    clearSessionData: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SESSION_CLEAR_DATA) as Promise<void>,

    showMainWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SHOW_MAIN) as Promise<void>,

    openSettings: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_SETTINGS) as Promise<void>,

    openExternalUrl: (url: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_EXTERNAL, url) as Promise<void>,

    pickCustomIcon: (target: CustomIconTarget) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_PICK_CUSTOM_ICON, target) as Promise<PickCustomIconResult>,

    getCustomIconPreview: (target: CustomIconTarget) =>
      ipcRenderer.invoke(IPC_CHANNELS.APP_GET_CUSTOM_ICON_PREVIEW, target) as Promise<string>,

    checkForUpdates: () =>
      ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK) as Promise<UpdateCheckResult>,

    quitApp: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT) as Promise<void>,

    getPlaybackState: () =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYBACK_GET_STATE) as Promise<PlaybackState>,

    dispatchPlayerCommand: (command: PlayerCommand, value?: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.PLAYBACK_COMMAND, { command, value }) as Promise<void>,

    setDesktopLyricsVisible: (visible: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LYRICS_SET_VISIBLE, visible) as Promise<void>,

    setAudioEffects: (effects: AudioEffectsConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_EFFECTS, effects) as Promise<AudioEffectsConfig>,

    getSleepTimer: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SLEEP_TIMER_GET) as Promise<SleepTimerState>,

    setSleepTimer: (cmd: SleepTimerCommand) =>
      ipcRenderer.invoke(IPC_CHANNELS.SLEEP_TIMER_SET, cmd) as Promise<SleepTimerState>,

    toggleMiniPlayer: () =>
      ipcRenderer.invoke(IPC_CHANNELS.MINI_PLAYER_TOGGLE) as Promise<boolean>,

    setMiniPlayerVisible: (visible: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.MINI_PLAYER_SET_VISIBLE, visible) as Promise<boolean>,

    getMiniPlayerVisible: () =>
      ipcRenderer.invoke(IPC_CHANNELS.MINI_PLAYER_GET_VISIBLE) as Promise<boolean>,

    setNotchHover: (expanded: boolean) => {
      ipcRenderer.send(IPC_CHANNELS.NOTCH_SET_HOVER, Boolean(expanded));
    },

    openLyricPoster: () => ipcRenderer.invoke(IPC_CHANNELS.POSTER_OPEN) as Promise<void>,

    fetchImageAsDataUrl: (url: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.POSTER_FETCH_IMAGE_DATA_URL, url) as Promise<string>,

    copyImageDataUrl: (dataUrl: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.POSTER_COPY_IMAGE, dataUrl) as Promise<boolean>,

    saveImageDataUrl: (dataUrl: string, defaultName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.POSTER_SAVE_IMAGE, dataUrl, defaultName) as Promise<boolean>,

    getListeningStatsSummary: (range: StatsTimeRange) =>
      ipcRenderer.invoke(IPC_CHANNELS.STATS_GET_SUMMARY, range) as Promise<ListeningStatsSummary>,

    clearListeningStats: () =>
      ipcRenderer.invoke(IPC_CHANNELS.STATS_CLEAR) as Promise<ListeningStatsSummary>,

    onPlaybackStateChanged(listener: (state: PlaybackState) => void): () => void {
      const wrapped = (_event: Electron.IpcRendererEvent, state: PlaybackState) => listener(state);
      ipcRenderer.on(IPC_CHANNELS.PLAYBACK_STATE_CHANGED, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.PLAYBACK_STATE_CHANGED, wrapped);
    },

    onConfigUpdated(listener: (config: AppConfig) => void): () => void {
      const wrapped = (_event: Electron.IpcRendererEvent, config: AppConfig) => listener(config);
      ipcRenderer.on(IPC_CHANNELS.CONFIG_UPDATED, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.CONFIG_UPDATED, wrapped);
    },

    onSleepTimerUpdated(listener: (state: SleepTimerState) => void): () => void {
      const wrapped = (_event: Electron.IpcRendererEvent, state: SleepTimerState) => listener(state);
      ipcRenderer.on(IPC_CHANNELS.SLEEP_TIMER_UPDATED, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.SLEEP_TIMER_UPDATED, wrapped);
    },

    onSpectrumUpdated(listener: (bars: number[]) => void): () => void {
      const wrapped = (_event: Electron.IpcRendererEvent, bars: number[]) => listener(bars);
      ipcRenderer.on(IPC_CHANNELS.AUDIO_SPECTRUM_UPDATED, wrapped);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.AUDIO_SPECTRUM_UPDATED, wrapped);
    },

    onMiniPlayerVisibilityChanged(listener: (visible: boolean) => void): () => void {
      const wrapped = (_event: Electron.IpcRendererEvent, visible: boolean) =>
        listener(Boolean(visible));
      ipcRenderer.on(IPC_CHANNELS.MINI_PLAYER_VISIBILITY_CHANGED, wrapped);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.MINI_PLAYER_VISIBILITY_CHANGED, wrapped);
    },
  };
}
