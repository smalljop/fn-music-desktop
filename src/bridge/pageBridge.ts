import { BRIDGE_EVENT_COMMAND } from '../shared/constants';
import type { PlayerCommandPayload } from '../shared/types';
import { AudioEffectsEngine } from './audioEngine';
import { createInitialPlaybackState, resolveBridgeOptions } from './bridgeOptions';
import { AudioDeviceMonitor } from './deviceMonitor';
import { createCommandRouter } from './features/commandRouter';
import { LyricCoordinator } from './features/lyricCoordinator';
import { MacosAppearanceController } from './features/macosAppearance';
import { PageVisibilityController } from './features/pageVisibility';
import { ThemeSyncController } from './features/themeSync';
import { installMediaElementHook } from './hooks/mediaElementHook';
import { installMediaSessionHook } from './hooks/mediaSessionHook';
import { installNetworkHook } from './hooks/networkHook';
import { InPageControlsOverlay } from './inPageControls';
import { SpectrumReporter } from './spectrumAnalyzer';
import './types';

function installFnMusicBridge(): void {
  if (typeof window === 'undefined' || window.__FN_MUSIC_BRIDGE_INSTALLED__) return;
  if (!/^https?:$/i.test(window.location.protocol)) return;
  window.__FN_MUSIC_BRIDGE_INSTALLED__ = true;

  const electronBridge = window.__FN_MUSIC_ELECTRON__;
  const options = resolveBridgeOptions(electronBridge?.getInitialOptions?.());
  const state = createInitialPlaybackState();
  const actionHandlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
  const audioEngine = new AudioEffectsEngine(options.audioEffects);
  audioEngine.installNodeHook();

  let getAudio: () => HTMLMediaElement | null = () => null;
  let spectrumReporter: SpectrumReporter | null = null;
  const lyricCoordinator = new LyricCoordinator({
    state, electronBridge,
    initialOffsetMs: options.desktopLyricsOffsetMs,
    initialOnlineFallback: options.onlineLyricFallback,
    getActivePlayableAudio: () => getAudio(),
    onPlaybackSync: () => spectrumReporter?.notifyPlaybackChange(),
  });

  installMediaSessionHook({ state, actionHandlers, lyricCoordinator });
  const mediaController = installMediaElementHook({
    state, audioEngine, lyricCoordinator,
  });
  getAudio = () => mediaController.getActivePlayableAudio();
  const networkController = installNetworkHook({ state, electronBridge, lyricCoordinator });

  const macosAppearance = new MacosAppearanceController(options.macosCssEnabled, () =>
    electronBridge?.toggleMaximize(),
  );
  macosAppearance.install();

  const themeSync = new ThemeSyncController((palette) => {
    electronBridge?.reportTheme?.(palette.id, palette.primary);
  });
  themeSync.install();
  lyricCoordinator.startProgressLoop();

  spectrumReporter =
    typeof electronBridge?.reportSpectrum === 'function'
      ? new SpectrumReporter({
          initialActive: options.spectrumActive,
          isPlaying: () => state.isPlaying,
          sample: () => audioEngine.sampleSpectrum(),
          report: (bars) => electronBridge.reportSpectrum(bars),
        })
      : null;
  spectrumReporter?.start();

  // 页内 EQ 面板调参时本地音频管线 0ms 即时生效，持久化写盘防抖 120ms 避免拖动滑块触发高频磁盘 IO；
  // 同步追踪待落盘/在途保存状态，过滤主进程发回的自身回声，防止持续拖动滑块时被旧值覆盖
  let effectsSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingEffectsSave: ReturnType<AudioEffectsEngine['applyConfig']> | null = null;
  let inFlightEffectsSaves = 0;
  const flushPendingEffectsSave = () => {
    if (effectsSaveTimer) {
      clearTimeout(effectsSaveTimer);
      effectsSaveTimer = null;
    }
    if (pendingEffectsSave) {
      const toSave = pendingEffectsSave;
      pendingEffectsSave = null;
      const savePromise = electronBridge?.saveAudioEffects?.(toSave);
      if (savePromise) {
        inFlightEffectsSaves += 1;
        void savePromise
          .catch(() => {})
          .finally(() => {
            inFlightEffectsSaves = Math.max(0, inFlightEffectsSaves - 1);
          });
      }
    }
  };
  window.addEventListener('pagehide', (event) => {
    flushPendingEffectsSave();
    if (!(event as PageTransitionEvent).persisted) {
      pageVisibility.dispose();
      controlsOverlay.dispose();
      themeSync.dispose();
      macosAppearance.dispose();
      lyricCoordinator.dispose();
      spectrumReporter?.dispose();
      deviceMonitor?.stop();
    }
  });

  const controlsOverlay = new InPageControlsOverlay(
    {
      desktopLyricsEnabled: options.desktopLyricsEnabled,
      miniPlayerVisible: options.miniPlayerVisible,
      sleepTimer: options.sleepTimer,
    },
    {
      getAudioEffects: () => audioEngine.getConfig(),
      onChangeAudioEffects: (next) => {
        const applied = audioEngine.applyConfig(next);
        pendingEffectsSave = applied;
        if (effectsSaveTimer) clearTimeout(effectsSaveTimer);
        effectsSaveTimer = setTimeout(flushPendingEffectsSave, 120);
      },
      onSetBypassPreview: (bypass) => audioEngine.setBypassPreview(bypass),
      onToggleDesktopLyrics: () => void electronBridge?.toggleDesktopLyrics?.().catch(() => {}),
      onSetSleepTimer: (cmd) => void electronBridge?.setSleepTimer?.(cmd).catch(() => {}),
      onToggleMiniPlayer: () => void electronBridge?.toggleMiniPlayer?.().catch(() => {}),
      onOpenSettings: () => void electronBridge?.openSettings?.().catch(() => {}),
    },
  );
  controlsOverlay.install();

  const syncHiddenToModules = (hidden: boolean) => {
    macosAppearance.setExternalHidden(hidden);
    controlsOverlay.setPageHidden(hidden);
    themeSync.setExternalHidden(hidden);
    lyricCoordinator.setExternalHidden(hidden);
  };
  const pageVisibility = new PageVisibilityController({
    initialWindowVisible: options.windowVisible,
    onHiddenChange: syncHiddenToModules,
  });
  pageVisibility.install();
  if (pageVisibility.isHidden()) {
    syncHiddenToModules(true);
  }

  let deviceMonitor: AudioDeviceMonitor | null = null;
  const executeCommand = createCommandRouter({
    state, actionHandlers, audioEngine, mediaController, networkController, lyricCoordinator,
    macosAppearance, controlsOverlay, spectrumReporter, pageVisibility,
    getDeviceMonitor: () => deviceMonitor,
    isLocalAudioEffectsDirty: () => Boolean(effectsSaveTimer || pendingEffectsSave || inFlightEffectsSaves > 0),
  });
  deviceMonitor = new AudioDeviceMonitor({
    enabled: options.pauseOnDeviceDisconnect,
    isPlaying: () => state.isPlaying,
    onAutoPause: () => executeCommand('pause'),
    onDevicesChanged: () => {
      mediaController.syncSystemAudioOutput();
    },
  });
  deviceMonitor.start();

  window.addEventListener(BRIDGE_EVENT_COMMAND, (event) => {
    const custom = event as CustomEvent<PlayerCommandPayload>;
    if (custom.detail?.command) executeCommand(custom.detail.command, custom.detail.value);
  });

  window.__FN_MUSIC_BRIDGE__ = {
    command: executeCommand,
    getState: () => ({ ...state }),
    getAudioEffects: () => audioEngine.getConfig(),
    getTheme: () => themeSync.getCurrentPalette(),
    sampleSpectrum: () => audioEngine.sampleSpectrum(),
  };
}

installFnMusicBridge();
