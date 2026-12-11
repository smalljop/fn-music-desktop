import {
  areAudioEffectsEqual,
  sanitizeAudioEffectsConfig,
  type AudioEffectsConfig,
} from '../../shared/audioEffects';
import type { BridgeOverlayState, PlaybackState, PlayerCommand } from '../../shared/types';
import type { AudioEffectsEngine } from '../audioEngine';
import type { AudioDeviceMonitor } from '../deviceMonitor';
import type { MediaElementHookController } from '../hooks/mediaElementHook';
import type { NetworkHookController } from '../hooks/networkHook';
import type { InPageControlsOverlay } from '../inPageControls';
import type { SpectrumReporter } from '../spectrumAnalyzer';
import { triggerFavoriteButton } from './favoriteAction';
import type { LyricCoordinator } from './lyricCoordinator';
import type { MacosAppearanceController } from './macosAppearance';
import type { PageVisibilityController } from './pageVisibility';

export interface CommandRouterDeps {
  state: PlaybackState;
  actionHandlers: Map<MediaSessionAction, MediaSessionActionHandler>;
  audioEngine: AudioEffectsEngine;
  mediaController: MediaElementHookController;
  networkController: NetworkHookController;
  lyricCoordinator: LyricCoordinator;
  macosAppearance: MacosAppearanceController;
  controlsOverlay: InPageControlsOverlay;
  spectrumReporter: SpectrumReporter | null;
  pageVisibility?: PageVisibilityController;
  getDeviceMonitor: () => AudioDeviceMonitor | null;
  isLocalAudioEffectsDirty?: () => boolean;
}

const FAVORITE_FALLBACK_DELAY_MS = 350;

/**
 * 创建桥接层指令分发器，统一处理来自主进程/快捷键/悬浮窗的播放与配置指令
 */
export function createCommandRouter(deps: CommandRouterDeps): (cmd: PlayerCommand, payload?: unknown) => void {
  const {
    state,
    actionHandlers,
    audioEngine,
    mediaController,
    networkController,
    lyricCoordinator,
    macosAppearance,
    controlsOverlay,
    spectrumReporter,
    pageVisibility,
    getDeviceMonitor,
    isLocalAudioEffectsDirty,
  } = deps;

  const invokePlay = () => {
    audioEngine.fadeIn();
    const handler = actionHandlers.get('play');
    if (handler) handler({ action: 'play' });
    else void mediaController.getActivePlayableAudio()?.play().catch(() => {});
  };

  const invokePause = () => {
    audioEngine.fadeOutAndRun(() => {
      const handler = actionHandlers.get('pause');
      if (handler) handler({ action: 'pause' });
      else mediaController.getActivePlayableAudio()?.pause();
    });
  };

  return (cmd: PlayerCommand, payload?: unknown) => {
    switch (cmd) {
      case 'toggle':
        (state.isPlaying ? invokePause : invokePlay)();
        break;
      case 'play':
        invokePlay();
        break;
      case 'pause':
        invokePause();
        break;
      case 'next':
        actionHandlers.get('nexttrack')?.({ action: 'nexttrack' });
        break;
      case 'previous':
        actionHandlers.get('previoustrack')?.({ action: 'previoustrack' });
        break;
      case 'seek': {
        const sec = Number(payload);
        if (Number.isFinite(sec) && sec >= 0) {
          const handler = actionHandlers.get('seekto');
          if (handler) handler({ action: 'seekto', seekTime: sec });
          else {
            const audio = mediaController.getActivePlayableAudio();
            if (audio) audio.currentTime = sec;
          }
        }
        break;
      }
      case 'favorite': {
        const seqBefore = networkController.getFavoriteRequestSeq();
        const clicked = triggerFavoriteButton();
        if (!clicked) {
          void networkController.toggleFavoriteViaApi();
          break;
        }
        // DOM 点击若在短时间内未触发真实收藏接口（如误中非收藏控件或按钮被禁用），自动兜底直连 API
        setTimeout(() => {
          if (networkController.getFavoriteRequestSeq() === seqBefore) {
            void networkController.toggleFavoriteViaApi();
          }
        }, FAVORITE_FALLBACK_DELAY_MS);
        break;
      }
      case 'setCssEnabled':
        macosAppearance.apply(Boolean(payload));
        break;
      case 'setAudioOutput':
        mediaController.applyAudioOutputDevice(typeof payload === 'string' ? payload : '');
        break;
      case 'setAudioEffects':
        if (payload && typeof payload === 'object') {
          if (isLocalAudioEffectsDirty?.()) break;
          const sanitized = sanitizeAudioEffectsConfig(payload as Partial<AudioEffectsConfig>);
          if (areAudioEffectsEqual(audioEngine.getConfig(), sanitized)) break;
          audioEngine.applyConfig(sanitized);
          controlsOverlay.syncAudioEffects();
        }
        break;
      case 'setAudioEffectsBypass':
        audioEngine.setBypassPreview(Boolean(payload));
        break;
      case 'setLyricOffset':
        lyricCoordinator.setLyricOffset(Number(payload));
        break;
      case 'setOnlineLyricFallback':
        lyricCoordinator.setOnlineLyricFallback(Boolean(payload));
        break;
      case 'setPauseOnDisconnect':
        getDeviceMonitor()?.setEnabled(Boolean(payload));
        break;
      case 'syncOverlayState':
        if (payload && typeof payload === 'object') {
          const nextOverlay = payload as BridgeOverlayState;
          if (typeof nextOverlay.spectrumActive === 'boolean') {
            spectrumReporter?.setActive(nextOverlay.spectrumActive);
          }
          controlsOverlay.updateOverlayState(nextOverlay);
        }
        break;
      case 'setWindowVisibility':
        pageVisibility?.setWindowVisible(Boolean(payload));
        break;
    }
  };
}
