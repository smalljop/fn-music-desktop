import type { PlaybackState } from '../../shared/types';

export function createEmptyPlaybackState(): PlaybackState {
  return {
    title: '',
    artist: '',
    album: '',
    artworkUrl: '',
    isPlaying: false,
    position: 0,
    duration: 0,
    isFavorite: false,
    currentLyric: '',
    nextLyric: '',
    translatedLyric: '',
  };
}

function sanitizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeNonNegativeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function sanitizePlaybackState(raw: Partial<PlaybackState> | null | undefined): PlaybackState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyPlaybackState();
  }
  return {
    title: sanitizeString(raw.title),
    artist: sanitizeString(raw.artist),
    album: sanitizeString(raw.album),
    artworkUrl: sanitizeString(raw.artworkUrl),
    isPlaying: Boolean(raw.isPlaying),
    position: sanitizeNonNegativeNumber(raw.position),
    duration: sanitizeNonNegativeNumber(raw.duration),
    isFavorite: Boolean(raw.isFavorite),
    currentLyric: sanitizeString(raw.currentLyric),
    nextLyric: sanitizeString(raw.nextLyric),
    translatedLyric: sanitizeString(raw.translatedLyric),
  };
}

type PlaybackListener = (state: PlaybackState) => void;

function arePlaybackStatesEqual(a: PlaybackState, b: PlaybackState): boolean {
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.album === b.album &&
    a.artworkUrl === b.artworkUrl &&
    a.isPlaying === b.isPlaying &&
    a.position === b.position &&
    a.duration === b.duration &&
    a.isFavorite === b.isFavorite &&
    a.currentLyric === b.currentLyric &&
    a.nextLyric === b.nextLyric &&
    a.translatedLyric === b.translatedLyric
  );
}

/**
 * 播放状态单一数据源（供托盘、桌面歌词、Dock 菜单共享）
 */
export class PlaybackStore {
  private state: PlaybackState = createEmptyPlaybackState();
  private readonly listeners = new Set<PlaybackListener>();

  get(): PlaybackState {
    return { ...this.state };
  }

  update(next: Partial<PlaybackState>): PlaybackState {
    const sanitized = sanitizePlaybackState(next);
    if (arePlaybackStatesEqual(this.state, sanitized)) {
      return this.get();
    }
    this.state = sanitized;
    const snapshot = this.get();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
    return snapshot;
  }

  subscribe(listener: PlaybackListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
