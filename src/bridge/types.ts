import type { AudioEffectsConfig } from '../shared/audioEffects';
import type {
  FnMusicRemoteBridgeApi,
  PlaybackState,
  PlayerCommand,
  ThemeColorPalette,
} from '../shared/types';

export interface FnMusicPageBridge {
  command(cmd: PlayerCommand, value?: unknown): void;
  getState(): PlaybackState;
  getAudioEffects(): AudioEffectsConfig;
  getTheme(): ThemeColorPalette;
  sampleSpectrum(): number[];
}

declare global {
  interface Window {
    __FN_MUSIC_BRIDGE_INSTALLED__?: boolean;
    __FN_MUSIC_ELECTRON__?: FnMusicRemoteBridgeApi;
    __FN_MUSIC_BRIDGE__?: FnMusicPageBridge;
    webkitAudioContext?: typeof AudioContext;
  }
}
