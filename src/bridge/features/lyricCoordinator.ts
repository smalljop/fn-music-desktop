import { findActiveLyricIndex, parseLyrics } from '../../shared/lrc';
import type { FnMusicRemoteBridgeApi, LyricLine, PlaybackState } from '../../shared/types';

export interface PositionAnchor {
  position: number;
  updatedAtMs: number;
  playbackRate: number;
}

export function nowMs(): number {
  return performance.now();
}

function readDomFallbackLyric(): string {
  if (typeof document === 'undefined' || document.hidden) return '';
  const selectors = [
    '[class*="lyric" i] [class*="active" i]',
    '[class*="lyric" i] [data-active="true"]',
    '[class*="lyric" i] [aria-current="true"]',
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text && text.length < 160) return text;
    }
  }
  return '';
}

export interface LyricCoordinatorOptions {
  state: PlaybackState;
  electronBridge?: FnMusicRemoteBridgeApi;
  initialOffsetMs: number;
  initialOnlineFallback: boolean;
  getActivePlayableAudio: () => HTMLMediaElement | null;
  onPlaybackSync?: () => void;
}

/**
 * 歌词时间协调器：
 * - 维护歌词行列表、时间锚点（兼容普通 <audio> 与 FFmpeg WASM）、时间偏移与防抖状态上报
 * - 支持曲目切换时防误清（1.5s 新鲜歌词保护）及在线歌词自动兜底
 */
export class LyricCoordinator {
  private lyricLines: LyricLine[] = [];
  private lastLyricFetchedAtMs = 0;
  private lyricOffsetMs: number;
  private onlineLyricFallback: boolean;
  private lastOnlineLyricTrackKey = '';
  private onlineLyricTimer: ReturnType<typeof setTimeout> | null = null;
  private lastReportedSignature = '';
  private reportTimer: ReturnType<typeof setTimeout> | null = null;
  private progressTimer: ReturnType<typeof setInterval> | null = null;
  private progressLoopEnabled = false;
  private externalHidden = false;
  private lastDomFallbackAtMs = 0;
  private readonly positionAnchor: PositionAnchor = {
    position: 0,
    updatedAtMs: 0,
    playbackRate: 1,
  };

  constructor(private readonly options: LyricCoordinatorOptions) {
    this.lyricOffsetMs = Number(options.initialOffsetMs) || 0;
    this.onlineLyricFallback = Boolean(options.initialOnlineFallback);
  }

  hasLyrics(): boolean {
    return this.lyricLines.length > 0;
  }

  setPositionAnchor(pos: number, rate?: number): void {
    if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0) {
      this.positionAnchor.position = pos;
      this.positionAnchor.updatedAtMs = nowMs();
      if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
        this.positionAnchor.playbackRate = rate;
      }
    }
  }

  setLyricsFromRaw(raw: string, forceReport = true): void {
    const parsed = parseLyrics(raw);
    if (parsed.length === 0) return;
    this.lyricLines = parsed;
    this.lastLyricFetchedAtMs = nowMs();
    this.scheduleReport(forceReport);
  }

  onTrackChanged(): void {
    const isFreshlyFetchedLyric =
      this.lyricLines.length > 0 && nowMs() - this.lastLyricFetchedAtMs <= 1500;
    if (!isFreshlyFetchedLyric) {
      this.lyricLines = [];
      this.options.state.currentLyric = '';
      this.options.state.nextLyric = '';
      this.options.state.translatedLyric = '';
    }
  }

  setLyricOffset(offsetMs: number): void {
    if (!Number.isFinite(offsetMs)) return;
    this.lyricOffsetMs = Math.round(offsetMs);
    this.scheduleReport(true);
  }

  setOnlineLyricFallback(enabled: boolean): void {
    this.onlineLyricFallback = Boolean(enabled);
    if (this.onlineLyricFallback && this.lyricLines.length === 0 && this.options.state.title) {
      this.lastOnlineLyricTrackKey = '';
      this.scheduleOnlineLyricFallback();
    }
  }

  scheduleOnlineLyricFallback(): void {
    if (this.onlineLyricTimer) {
      clearTimeout(this.onlineLyricTimer);
      this.onlineLyricTimer = null;
    }
    const { state, electronBridge } = this.options;
    if (!this.onlineLyricFallback || typeof electronBridge?.fetchOnlineLyric !== 'function') return;
    if (!state.title) return;

    const trackKey = `${state.title}|${state.artist}|${state.album}`;
    if (trackKey === this.lastOnlineLyricTrackKey) return;

    this.onlineLyricTimer = setTimeout(() => {
      this.onlineLyricTimer = null;
      if (!this.onlineLyricFallback || this.lyricLines.length > 0) return;
      const currentKey = `${state.title}|${state.artist}|${state.album}`;
      if (!state.title || currentKey !== trackKey) return;
      this.lastOnlineLyricTrackKey = trackKey;

      void electronBridge
        .fetchOnlineLyric(state.title, state.artist, state.duration || undefined)
        .then((raw) => {
          if (!raw || this.lyricLines.length > 0) return;
          if (`${state.title}|${state.artist}|${state.album}` !== trackKey) return;
          this.setLyricsFromRaw(raw, true);
        })
        .catch(() => {});
    }, 1500);
  }

  setExternalHidden(hidden: boolean): void {
    this.externalHidden = Boolean(hidden);
  }

  syncLyricForCurrentTime(): void {
    const { state } = this.options;
    if (this.lyricLines.length > 0) {
      const effectiveTimeSec = Math.max(0, state.position + this.lyricOffsetMs / 1000);
      const idx = findActiveLyricIndex(this.lyricLines, effectiveTimeSec);
      if (idx >= 0) {
        state.currentLyric = this.lyricLines[idx].text || '';
        state.translatedLyric = this.lyricLines[idx].translation || '';
        state.nextLyric = this.lyricLines[idx + 1] ? this.lyricLines[idx + 1].text || '' : '';
      } else {
        state.currentLyric = '';
        state.translatedLyric = '';
        state.nextLyric = this.lyricLines[0].text || '';
      }
      return;
    }
    // 无结构化 LRC 时仅在播放中且窗口可见时节流（>= 600ms）扫描 DOM 兜底歌词，避免纯音乐曲目 5Hz 全树属性选择器扫描
    const now = nowMs();
    if (state.isPlaying && !this.externalHidden && now - this.lastDomFallbackAtMs >= 600) {
      this.lastDomFallbackAtMs = now;
      const domLyric = readDomFallbackLyric();
      if (domLyric) {
        state.currentLyric = domLyric;
      }
    }
  }

  scheduleReport(force: boolean): void {
    this.syncLyricForCurrentTime();
    const { state, electronBridge } = this.options;
    const signature = [
      state.title,
      state.artist,
      state.album,
      state.isPlaying ? '1' : '0',
      Math.floor(state.position),
      Math.floor(state.duration),
      state.isFavorite ? '1' : '0',
      state.currentLyric,
      state.nextLyric,
      state.translatedLyric,
    ].join('|');

    if (!force && signature === this.lastReportedSignature) return;
    this.lastReportedSignature = signature;

    if (this.reportTimer) clearTimeout(this.reportTimer);
    this.reportTimer = setTimeout(
      () => {
        this.reportTimer = null;
        try {
          electronBridge?.reportPlaybackState({ ...state });
        } catch {
          // 忽略 IPC 尚未就绪时的偶发异常
        }
      },
      force ? 0 : 80,
    );
  }

  startProgressLoop(): void {
    this.progressLoopEnabled = true;
    this.syncProgressLoop();
  }

  dispose(): void {
    this.progressLoopEnabled = false;
    if (this.progressTimer) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
    if (this.reportTimer) {
      clearTimeout(this.reportTimer);
      this.reportTimer = null;
    }
    if (this.onlineLyricTimer) {
      clearTimeout(this.onlineLyricTimer);
      this.onlineLyricTimer = null;
    }
  }

  /**
   * 按播放状态按需启停 200ms 进度外推循环，暂停态彻底停表零空转唤醒
   */
  syncProgressLoop(): void {
    this.options.onPlaybackSync?.();
    if (!this.progressLoopEnabled) return;
    const activeAudio = this.options.getActivePlayableAudio();
    const shouldRun = Boolean(this.options.state.isPlaying || (activeAudio && !activeAudio.paused));
    if (shouldRun) {
      if (this.progressTimer) return;
      this.progressTimer = setInterval(() => this.tickProgress(), 200);
    } else if (this.progressTimer) {
      clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  private tickProgress(): void {
    const { state } = this.options;
    const activeAudio = this.options.getActivePlayableAudio();
    if (activeAudio && !activeAudio.paused && Number.isFinite(activeAudio.currentTime)) {
      state.position = activeAudio.currentTime;
      this.setPositionAnchor(activeAudio.currentTime, activeAudio.playbackRate);
      this.scheduleReport(false);
    } else if (state.isPlaying && this.positionAnchor.updatedAtMs > 0) {
      const elapsedSec = Math.max(0, (nowMs() - this.positionAnchor.updatedAtMs) / 1000);
      const nextPos = this.positionAnchor.position + elapsedSec * this.positionAnchor.playbackRate;
      state.position =
        state.duration > 0 && Number.isFinite(state.duration)
          ? Math.min(state.duration, nextPos)
          : nextPos;
      this.scheduleReport(false);
    } else {
      this.syncProgressLoop();
    }
  }
}
