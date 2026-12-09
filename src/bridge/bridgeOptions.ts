import { createDefaultAudioEffectsConfig } from '../shared/audioEffects';
import type { BridgeRuntimeOptions, PlaybackState } from '../shared/types';

export function resolveBridgeOptions(
  raw?: Partial<BridgeRuntimeOptions> | null,
): Required<BridgeRuntimeOptions> {
  return {
    macosCssEnabled: raw?.macosCssEnabled ?? true,
    audioOutputDeviceId: raw?.audioOutputDeviceId ?? '',
    audioEffects: raw?.audioEffects ?? createDefaultAudioEffectsConfig(),
    desktopLyricsEnabled: raw?.desktopLyricsEnabled ?? false,
    desktopLyricsOffsetMs: raw?.desktopLyricsOffsetMs ?? 0,
    onlineLyricFallback: raw?.onlineLyricFallback ?? true,
    pauseOnDeviceDisconnect: raw?.pauseOnDeviceDisconnect ?? true,
    miniPlayerVisible: raw?.miniPlayerVisible ?? false,
    sleepTimer: raw?.sleepTimer ?? { mode: 'off', remainingSec: 0, endAtMs: null },
    spectrumActive: raw?.spectrumActive ?? false,
    windowVisible: raw?.windowVisible ?? true,
  };
}

export function createInitialPlaybackState(): PlaybackState {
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
