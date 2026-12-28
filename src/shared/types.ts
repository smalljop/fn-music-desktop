import type { AudioEffectsConfig } from './audioEffects';
import type { ShortcutMap, ShortcutRegistrationStatus } from './shortcuts';
import type { ListeningStatsSummary, StatsTimeRange } from './stats';
import type { ThemeAccentId } from './theme';
import type { VisualizerStyleId } from './visualizer';

/**
 * 飞牛音乐 Electron 桌面端共享类型定义
 */

export type {
  AudioEffectsConfig,
  EqPresetId,
  QuickSoundSceneId,
  ReverbRoomId,
} from './audioEffects';
export type { ShortcutActionKey, ShortcutMap } from './shortcuts';
export type {
  ListeningStatsData,
  ListeningStatsSummary,
  StatsTimeRange,
  TopArtistSummaryItem,
  TopTrackSummaryItem,
} from './stats';
export type { ThemeAccentId, ThemeColorPalette } from './theme';
export type { VisualizerStyleId, VisualizerStylePreset } from './visualizer';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type VibrancyMode = 'none' | 'under-window' | 'sidebar';

export type MiniPlayerSkin = 'card' | 'vinyl';

export type CustomIconTarget = 'dock' | 'tray';

export interface PickCustomIconResult {
  cancelled: boolean;
  path?: string;
  previewDataUrl?: string;
  error?: string;
}

export type LyricThemeId =
  | 'theme-white'
  | 'theme-gold'
  | 'theme-rose'
  | 'theme-ice'
  | 'theme-emerald'
  | 'theme-violet';

export type SleepTimerMode = 'off' | 'countdown' | 'after-track';

export interface SleepTimerState {
  mode: SleepTimerMode;
  remainingSec: number;
  endAtMs: number | null;
  durationMinutes?: number;
}

export interface SleepTimerCommand {
  mode: SleepTimerMode;
  minutes?: number;
}

export interface BridgeOverlayState {
  desktopLyricsEnabled: boolean;
  miniPlayerVisible: boolean;
  sleepTimer: SleepTimerState;
  spectrumActive?: boolean;
}

export interface AppConfig {
  lanUrl: string;
  wanUrl: string;
  probeTimeoutMs: number;
  showTrayLyric: boolean;
  desktopLyricsEnabled: boolean;
  desktopLyricsLocked: boolean;
  desktopLyricsFontSize: number;
  desktopLyricsOffsetMs: number;
  desktopLyricsTheme: LyricThemeId;
  desktopLyricsColor: string;
  onlineLyricFallback: boolean;
  onlineLyricApiUrl: string;
  autostart: boolean;
  injectMacosCss: boolean;
  vibrancyMode: VibrancyMode;
  pauseOnDeviceDisconnect: boolean;
  pauseOnMicActive: boolean;
  resumeAfterMicIdle: boolean;
  trackChangeHudEnabled: boolean;
  notchPlayerEnabled: boolean;
  miniPlayerSkin: MiniPlayerSkin;
  listeningStatsEnabled: boolean;
  localApiEnabled: boolean;
  localApiPort: number;
  audioEffects: AudioEffectsConfig;
  shortcuts: ShortcutMap;
  themeAccent: ThemeAccentId;
  themeColor: string;
  visualizerStyle: VisualizerStyleId;
  customAppName: string;
  customDockIconPath: string;
  customTrayIconPath: string;
  customTrayIconTemplate: boolean;
  mainWindowBounds?: WindowBounds | null;
  lyricsWindowBounds?: WindowBounds | null;
  miniPlayerBounds?: WindowBounds | null;
}

export interface PlaybackState {
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  isPlaying: boolean;
  position: number;
  duration: number;
  isFavorite: boolean;
  currentLyric: string;
  nextLyric: string;
  translatedLyric: string;
}

export interface ProbeAttempt {
  label: string;
  url: string;
  reachable: boolean;
  latencyMs: number | null;
  error: string | null;
}

export interface ProbeResult {
  selectedUrl: string | null;
  selectedMode: 'lan' | 'wan' | 'none';
  attempts: ProbeAttempt[];
}

export interface UpdateCheckResult {
  status: 'up-to-date' | 'update-available' | 'error';
  currentVersion: string;
  latestVersion: string | null;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string;
  mirrorDownloadUrl: string;
  source: 'github' | 'mirror' | 'none';
  sourceLabel: string;
  error?: string;
}

export interface LyricLine {
  time: number;
  text: string;
  translation?: string;
}

export type PlayerCommand =
  | 'toggle'
  | 'play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'seek'
  | 'favorite'
  | 'setCssEnabled'
  | 'resyncAudioOutput'
  | 'setAudioEffects'
  | 'setAudioEffectsBypass'
  | 'setLyricOffset'
  | 'setOnlineLyricFallback'
  | 'setPauseOnDisconnect'
  | 'syncOverlayState'
  | 'setWindowVisibility';

export interface PlayerCommandPayload {
  command: PlayerCommand;
  value?: unknown;
}

export interface BridgeRuntimeOptions {
  macosCssEnabled: boolean;
  audioEffects: AudioEffectsConfig;
  desktopLyricsEnabled: boolean;
  desktopLyricsOffsetMs: number;
  onlineLyricFallback: boolean;
  pauseOnDeviceDisconnect: boolean;
  miniPlayerVisible: boolean;
  sleepTimer: SleepTimerState;
  spectrumActive?: boolean;
  windowVisible?: boolean;
}

/**
 * 本地渲染进程（启动页 / 桌面歌词 / 偏好设置 / 托盘弹窗 / 迷你播放器）可用的预加载 API
 */
export interface FnMusicAppApi {
  getConfig(): Promise<AppConfig>;
  saveConfig(config: Partial<AppConfig>): Promise<AppConfig>;
  getShortcutStatus(): Promise<ShortcutRegistrationStatus>;
  probeAndConnect(autoNavigate?: boolean): Promise<ProbeResult>;
  navigateToUrl(url: string): Promise<void>;
  clearSessionData(): Promise<void>;
  showMainWindow(): Promise<void>;
  openSettings(): Promise<void>;
  openExternalUrl(url: string): Promise<void>;
  pickCustomIcon(target: CustomIconTarget): Promise<PickCustomIconResult>;
  getCustomIconPreview(target: CustomIconTarget): Promise<string>;
  checkForUpdates(): Promise<UpdateCheckResult>;
  quitApp(): Promise<void>;
  getPlaybackState(): Promise<PlaybackState>;
  dispatchPlayerCommand(command: PlayerCommand, value?: unknown): Promise<void>;
  setDesktopLyricsVisible(visible: boolean): Promise<void>;
  setAudioEffects(effects: AudioEffectsConfig): Promise<AudioEffectsConfig>;
  getSleepTimer(): Promise<SleepTimerState>;
  setSleepTimer(cmd: SleepTimerCommand): Promise<SleepTimerState>;
  toggleMiniPlayer(): Promise<boolean>;
  setMiniPlayerVisible(visible: boolean): Promise<boolean>;
  getMiniPlayerVisible(): Promise<boolean>;
  setNotchHover(expanded: boolean): void;
  openLyricPoster(): Promise<void>;
  fetchImageAsDataUrl(url: string): Promise<string>;
  copyImageDataUrl(dataUrl: string): Promise<boolean>;
  saveImageDataUrl(dataUrl: string, defaultName: string): Promise<boolean>;
  getListeningStatsSummary(range: StatsTimeRange): Promise<ListeningStatsSummary>;
  clearListeningStats(): Promise<ListeningStatsSummary>;
  onPlaybackStateChanged(listener: (state: PlaybackState) => void): () => void;
  onConfigUpdated(listener: (config: AppConfig) => void): () => void;
  onSleepTimerUpdated(listener: (state: SleepTimerState) => void): () => void;
  onSpectrumUpdated(listener: (bars: number[]) => void): () => void;
  onMiniPlayerVisibilityChanged(listener: (visible: boolean) => void): () => void;
}

/**
 * 注入到远程飞牛音乐页面的受限桥接 API
 */
export interface FnMusicRemoteBridgeApi {
  reportPlaybackState(state: PlaybackState): void;
  reportSpectrum(bars: number[]): void;
  reportTheme(accent: string, color: string): void;
  toggleMaximize(): void;
  getInitialOptions(): BridgeRuntimeOptions;
  signAuthx(pathname: string, query: string): Promise<string> | string;
  saveAudioEffects(effects: AudioEffectsConfig): Promise<AudioEffectsConfig>;
  toggleDesktopLyrics(): Promise<void>;
  setSleepTimer(cmd: SleepTimerCommand): Promise<SleepTimerState>;
  toggleMiniPlayer(): Promise<boolean>;
  openSettings(): Promise<void>;
  fetchOnlineLyric(title: string, artist: string, duration?: number): Promise<string>;
}
