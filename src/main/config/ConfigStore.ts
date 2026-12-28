import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  DEFAULT_LAN_URL,
  DEFAULT_LOCAL_API_PORT,
  DEFAULT_LYRICS_FONT_SIZE,
  DEFAULT_PROBE_TIMEOUT_MS,
  MAX_LOCAL_API_PORT,
  MAX_LYRICS_FONT_SIZE,
  MAX_LYRICS_OFFSET_MS,
  MAX_PROBE_TIMEOUT_MS,
  MIN_LOCAL_API_PORT,
  MIN_LYRICS_FONT_SIZE,
  MIN_LYRICS_OFFSET_MS,
  MIN_PROBE_TIMEOUT_MS,
} from '../../shared/constants';
import {
  sanitizeCustomAppName,
  sanitizeCustomIconPath,
} from '../../shared/branding';
import {
  createDefaultAudioEffectsConfig,
  sanitizeAudioEffectsConfig,
  type AudioEffectsConfig,
} from '../../shared/audioEffects';
import { DEFAULT_SHORTCUTS, sanitizeShortcuts } from '../../shared/shortcuts';
import {
  DEFAULT_THEME_ACCENT,
  DEFAULT_THEME_COLOR,
  resolveThemePalette,
} from '../../shared/theme';
import { DEFAULT_VISUALIZER_STYLE, sanitizeVisualizerStyle } from '../../shared/visualizer';
import type {
  AppConfig,
  LyricThemeId,
  MiniPlayerSkin,
  VibrancyMode,
  WindowBounds,
} from '../../shared/types';
import { normalizeMusicUrl } from '../../shared/url';

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

const VALID_VIBRANCY_MODES = new Set<VibrancyMode>(['none', 'under-window', 'sidebar']);
const VALID_MINI_SKINS = new Set<MiniPlayerSkin>(['card', 'vinyl']);
const VALID_LYRIC_THEMES = new Set<LyricThemeId>([
  'theme-white',
  'theme-gold',
  'theme-rose',
  'theme-ice',
  'theme-emerald',
  'theme-violet',
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeBounds(bounds: unknown): WindowBounds | null {
  if (!bounds || typeof bounds !== 'object') return null;
  const candidate = bounds as Record<string, unknown>;
  const x = Number(candidate.x);
  const y = Number(candidate.y);
  const width = Number(candidate.width);
  const height = Number(candidate.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 100 ||
    height < 60
  ) {
    return null;
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function createDefaultConfig(): AppConfig {
  return {
    lanUrl: DEFAULT_LAN_URL,
    wanUrl: '',
    probeTimeoutMs: DEFAULT_PROBE_TIMEOUT_MS,
    showTrayLyric: true,
    desktopLyricsEnabled: false,
    desktopLyricsLocked: false,
    desktopLyricsFontSize: DEFAULT_LYRICS_FONT_SIZE,
    desktopLyricsOffsetMs: 0,
    desktopLyricsTheme: 'theme-white',
    desktopLyricsColor: '',
    onlineLyricFallback: true,
    onlineLyricApiUrl: '',
    autostart: false,
    injectMacosCss: true,
    vibrancyMode: 'none',
    pauseOnDeviceDisconnect: true,
    pauseOnMicActive: false,
    resumeAfterMicIdle: true,
    trackChangeHudEnabled: true,
    notchPlayerEnabled: false,
    miniPlayerSkin: 'card',
    listeningStatsEnabled: true,
    localApiEnabled: false,
    localApiPort: DEFAULT_LOCAL_API_PORT,
    audioEffects: createDefaultAudioEffectsConfig(),
    shortcuts: { ...DEFAULT_SHORTCUTS },
    themeAccent: DEFAULT_THEME_ACCENT,
    themeColor: DEFAULT_THEME_COLOR,
    visualizerStyle: DEFAULT_VISUALIZER_STYLE,
    customAppName: '',
    customDockIconPath: '',
    customTrayIconPath: '',
    customTrayIconTemplate: false,
    mainWindowBounds: null,
    lyricsWindowBounds: null,
    miniPlayerBounds: null,
  };
}

export type RawAppConfigInput = Omit<Partial<AppConfig>, 'audioEffects'> & {
  audioEffects?: Partial<AudioEffectsConfig>;
};

/**
 * 规范化配置对象，兜底非法数值、空白地址与异常枚举值
 */
export function sanitizeConfig(raw: RawAppConfigInput | null | undefined): AppConfig {
  const defaults = createDefaultConfig();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const probeTimeout = Number(raw.probeTimeoutMs);
  const fontSize = Number(raw.desktopLyricsFontSize);
  const lyricOffset = Number(raw.desktopLyricsOffsetMs);
  const vibrancy =
    typeof raw.vibrancyMode === 'string' && VALID_VIBRANCY_MODES.has(raw.vibrancyMode as VibrancyMode)
      ? (raw.vibrancyMode as VibrancyMode)
      : defaults.vibrancyMode;
  const lyricTheme =
    typeof raw.desktopLyricsTheme === 'string' &&
    VALID_LYRIC_THEMES.has(raw.desktopLyricsTheme as LyricThemeId)
      ? (raw.desktopLyricsTheme as LyricThemeId)
      : defaults.desktopLyricsTheme;
  const miniSkin =
    typeof raw.miniPlayerSkin === 'string' && VALID_MINI_SKINS.has(raw.miniPlayerSkin as MiniPlayerSkin)
      ? (raw.miniPlayerSkin as MiniPlayerSkin)
      : defaults.miniPlayerSkin;
  const localApiPortNum = Number(raw.localApiPort);
  const themePalette = resolveThemePalette(raw.themeAccent, raw.themeColor);

  return {
    lanUrl: typeof raw.lanUrl === 'string' ? normalizeMusicUrl(raw.lanUrl) : defaults.lanUrl,
    wanUrl: typeof raw.wanUrl === 'string' ? normalizeMusicUrl(raw.wanUrl) : defaults.wanUrl,
    probeTimeoutMs: Number.isFinite(probeTimeout)
      ? clamp(Math.round(probeTimeout), MIN_PROBE_TIMEOUT_MS, MAX_PROBE_TIMEOUT_MS)
      : defaults.probeTimeoutMs,
    showTrayLyric: typeof raw.showTrayLyric === 'boolean' ? raw.showTrayLyric : defaults.showTrayLyric,
    desktopLyricsEnabled:
      typeof raw.desktopLyricsEnabled === 'boolean'
        ? raw.desktopLyricsEnabled
        : defaults.desktopLyricsEnabled,
    desktopLyricsLocked:
      typeof raw.desktopLyricsLocked === 'boolean'
        ? raw.desktopLyricsLocked
        : defaults.desktopLyricsLocked,
    desktopLyricsFontSize: Number.isFinite(fontSize)
      ? clamp(Math.round(fontSize), MIN_LYRICS_FONT_SIZE, MAX_LYRICS_FONT_SIZE)
      : defaults.desktopLyricsFontSize,
    desktopLyricsOffsetMs: Number.isFinite(lyricOffset)
      ? clamp(Math.round(lyricOffset), MIN_LYRICS_OFFSET_MS, MAX_LYRICS_OFFSET_MS)
      : defaults.desktopLyricsOffsetMs,
    desktopLyricsTheme: lyricTheme,
    desktopLyricsColor:
      typeof raw.desktopLyricsColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.desktopLyricsColor.trim())
        ? raw.desktopLyricsColor.trim().toLowerCase()
        : '',
    onlineLyricFallback:
      typeof raw.onlineLyricFallback === 'boolean'
        ? raw.onlineLyricFallback
        : defaults.onlineLyricFallback,
    onlineLyricApiUrl: sanitizeHttpUrl(raw.onlineLyricApiUrl),
    autostart: typeof raw.autostart === 'boolean' ? raw.autostart : defaults.autostart,
    injectMacosCss:
      typeof raw.injectMacosCss === 'boolean' ? raw.injectMacosCss : defaults.injectMacosCss,
    vibrancyMode: vibrancy,
    pauseOnDeviceDisconnect:
      typeof raw.pauseOnDeviceDisconnect === 'boolean'
        ? raw.pauseOnDeviceDisconnect
        : defaults.pauseOnDeviceDisconnect,
    pauseOnMicActive:
      typeof raw.pauseOnMicActive === 'boolean'
        ? raw.pauseOnMicActive
        : defaults.pauseOnMicActive,
    resumeAfterMicIdle:
      typeof raw.resumeAfterMicIdle === 'boolean'
        ? raw.resumeAfterMicIdle
        : defaults.resumeAfterMicIdle,
    trackChangeHudEnabled:
      typeof raw.trackChangeHudEnabled === 'boolean'
        ? raw.trackChangeHudEnabled
        : defaults.trackChangeHudEnabled,
    notchPlayerEnabled:
      typeof raw.notchPlayerEnabled === 'boolean'
        ? raw.notchPlayerEnabled
        : defaults.notchPlayerEnabled,
    miniPlayerSkin: miniSkin,
    listeningStatsEnabled:
      typeof raw.listeningStatsEnabled === 'boolean'
        ? raw.listeningStatsEnabled
        : defaults.listeningStatsEnabled,
    localApiEnabled:
      typeof raw.localApiEnabled === 'boolean'
        ? raw.localApiEnabled
        : defaults.localApiEnabled,
    localApiPort: Number.isFinite(localApiPortNum)
      ? clamp(Math.round(localApiPortNum), MIN_LOCAL_API_PORT, MAX_LOCAL_API_PORT)
      : defaults.localApiPort,
    audioEffects: sanitizeAudioEffectsConfig(raw.audioEffects),
    shortcuts: sanitizeShortcuts(raw.shortcuts),
    themeAccent: themePalette.id,
    themeColor: themePalette.primary,
    visualizerStyle: sanitizeVisualizerStyle(raw.visualizerStyle),
    customAppName: sanitizeCustomAppName(raw.customAppName),
    customDockIconPath: sanitizeCustomIconPath(raw.customDockIconPath),
    customTrayIconPath: sanitizeCustomIconPath(raw.customTrayIconPath),
    customTrayIconTemplate:
      typeof raw.customTrayIconTemplate === 'boolean'
        ? raw.customTrayIconTemplate
        : defaults.customTrayIconTemplate,
    mainWindowBounds: sanitizeBounds(raw.mainWindowBounds),
    lyricsWindowBounds: sanitizeBounds(raw.lyricsWindowBounds),
    miniPlayerBounds: sanitizeBounds(raw.miniPlayerBounds),
  };
}

type ConfigListener = (next: AppConfig, prev: AppConfig) => void;

/**
 * 本地 JSON 配置持久化仓库：
 * - 初始化建目录，日常异步串行原子写入（临时文件 + rename，多发自动合并），退出前支持 flushSync 同步冲刷
 * - 单次序列化对比，配置未发生实际变更时跳过磁盘 IO 与订阅广播
 */
export class ConfigStore {
  private readonly filePath: string;
  private readonly tempPath: string;
  private readonly syncTempPath: string;
  private current: AppConfig;
  private lastSerialized: string;
  private pendingWriteContent: string | null = null;
  private writeGeneration = 0;
  private dirty = false;
  private writeChain: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<ConfigListener>();

  constructor(filePath: string) {
    this.filePath = filePath;
    this.tempPath = `${filePath}.tmp`;
    this.syncTempPath = `${filePath}.sync.tmp`;
    mkdirSync(dirname(filePath), { recursive: true });
    this.current = this.loadFromDisk();
    this.lastSerialized = `${JSON.stringify(this.current, null, 2)}\n`;
  }

  get(): AppConfig {
    return { ...this.current };
  }

  save(next: RawAppConfigInput): AppConfig {
    const prev = this.current;
    const merged = sanitizeConfig({ ...prev, ...next });
    const serialized = `${JSON.stringify(merged, null, 2)}\n`;
    if (serialized === this.lastSerialized) {
      return this.get();
    }
    this.current = merged;
    this.lastSerialized = serialized;
    this.writeGeneration += 1;
    this.dirty = true;
    this.enqueueDiskWrite(serialized);
    this.emit(prev);
    return this.get();
  }

  update(updater: (prev: AppConfig) => AppConfig): AppConfig {
    return this.save(updater(this.get()));
  }

  subscribe(listener: ConfigListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 等待所有异步磁盘写入完成 */
  flush(): Promise<void> {
    return this.writeChain;
  }

  /** 应用退出前同步冲刷尚未落盘的配置，使用独立临时文件并递增写代际避免与在途异步写入竞态 */
  flushSync(): void {
    if (!this.dirty) return;
    this.writeGeneration += 1;
    this.pendingWriteContent = null;
    try {
      writeFileSync(this.syncTempPath, this.lastSerialized, 'utf8');
      renameSync(this.syncTempPath, this.filePath);
      this.dirty = false;
    } catch {
      // 忽略退出期磁盘权限或文件系统异常，避免抛出未捕获错误阻断应用退出
    }
  }

  private loadFromDisk(): AppConfig {
    if (!existsSync(this.filePath)) {
      return createDefaultConfig();
    }
    try {
      const text = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(text) as Partial<AppConfig>;
      return sanitizeConfig(parsed);
    } catch {
      return createDefaultConfig();
    }
  }

  private enqueueDiskWrite(content: string): void {
    const alreadyQueued = this.pendingWriteContent !== null;
    this.pendingWriteContent = content;
    if (alreadyQueued) return;

    this.writeChain = this.writeChain.then(async () => {
      while (this.pendingWriteContent !== null) {
        const nextContent = this.pendingWriteContent;
        const generation = this.writeGeneration;
        this.pendingWriteContent = null;
        try {
          await writeFile(this.tempPath, nextContent, 'utf8');
          // 若在异步写入期间已有更新保存或 flushSync 落盘，丢弃过时内容避免旧值覆盖新值
          if (generation !== this.writeGeneration) continue;
          await rename(this.tempPath, this.filePath);
          if (generation === this.writeGeneration) {
            this.dirty = false;
          }
        } catch {
          // 忽略偶发磁盘权限或竞态异常
        }
      }
    });
  }

  private emit(prev: AppConfig): void {
    const nextSnapshot = this.get();
    const prevSnapshot = { ...prev };
    for (const listener of this.listeners) {
      listener(nextSnapshot, prevSnapshot);
    }
  }
}
