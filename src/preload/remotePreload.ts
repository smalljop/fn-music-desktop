import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contextBridge, ipcRenderer, webFrame } from 'electron';
import { createDefaultAudioEffectsConfig } from '../shared/audioEffects';
import { BRIDGE_EVENT_COMMAND, IPC_CHANNELS } from '../shared/constants';
import type {
  AudioEffectsConfig,
  BridgeRuntimeOptions,
  FnMusicRemoteBridgeApi,
  PlaybackState,
  PlayerCommandPayload,
  SleepTimerCommand,
  SleepTimerState,
} from '../shared/types';
import { createAppApi } from './createAppApi';

function loadInitialOptions(): BridgeRuntimeOptions {
  try {
    const result = ipcRenderer.sendSync(
      IPC_CHANNELS.CONFIG_GET_BRIDGE_OPTIONS,
    ) as BridgeRuntimeOptions | undefined;
    if (result && typeof result === 'object') {
      return result;
    }
  } catch {
    // 忽略同步查询异常，回退默认值
  }
  return {
    macosCssEnabled: true,
    audioOutputDeviceId: '',
    audioEffects: createDefaultAudioEffectsConfig(),
    desktopLyricsEnabled: false,
    desktopLyricsOffsetMs: 0,
    onlineLyricFallback: true,
    pauseOnDeviceDisconnect: true,
    miniPlayerVisible: false,
    sleepTimer: { mode: 'off', remainingSec: 0, endAtMs: null },
  };
}

function exposeLocalLauncherApi(): void {
  contextBridge.exposeInMainWorld('fnMusic', createAppApi());
}

function exposeRemoteMusicBridge(): void {
  const remoteBridgeApi: FnMusicRemoteBridgeApi = {
    reportPlaybackState(state: PlaybackState) {
      ipcRenderer.send(IPC_CHANNELS.PLAYBACK_REPORT_STATE, state);
    },
    reportSpectrum(bars: number[]) {
      ipcRenderer.send(IPC_CHANNELS.AUDIO_SPECTRUM_REPORT, bars);
    },
    reportTheme(accent: string, color: string) {
      ipcRenderer.send(IPC_CHANNELS.THEME_REPORT, { accent, color });
    },
    toggleMaximize() {
      ipcRenderer.send(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE);
    },
    getInitialOptions: loadInitialOptions,
    async signAuthx(pathname: string, query: string): Promise<string> {
      try {
        const res = await ipcRenderer.invoke(IPC_CHANNELS.BRIDGE_SIGN_AUTHX, pathname, query);
        return typeof res === 'string' ? res : '';
      } catch {
        return '';
      }
    },
    saveAudioEffects(effects: AudioEffectsConfig): Promise<AudioEffectsConfig> {
      return ipcRenderer.invoke(IPC_CHANNELS.AUDIO_SET_EFFECTS, effects) as Promise<AudioEffectsConfig>;
    },
    toggleDesktopLyrics(): Promise<void> {
      return ipcRenderer.invoke(IPC_CHANNELS.LYRICS_SET_VISIBLE) as Promise<void>;
    },
    setSleepTimer(cmd: SleepTimerCommand): Promise<SleepTimerState> {
      return ipcRenderer.invoke(IPC_CHANNELS.SLEEP_TIMER_SET, cmd) as Promise<SleepTimerState>;
    },
    toggleMiniPlayer(): Promise<boolean> {
      return ipcRenderer.invoke(IPC_CHANNELS.MINI_PLAYER_TOGGLE) as Promise<boolean>;
    },
    openSettings(): Promise<void> {
      return ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_SETTINGS) as Promise<void>;
    },
    fetchOnlineLyric(title: string, artist: string, duration?: number): Promise<string> {
      return ipcRenderer.invoke(IPC_CHANNELS.LYRICS_FETCH_ONLINE, title, artist, duration) as Promise<string>;
    },
  };

  // 仅向远程 NAS 页面暴露最小权限的受限桥接对象
  contextBridge.exposeInMainWorld('__FN_MUSIC_ELECTRON__', remoteBridgeApi);

  try {
    const bridgePath = join(__dirname, '../bridge/pageBridge.js');
    const bridgeCode = readFileSync(bridgePath, 'utf8');
    void webFrame.executeJavaScript(bridgeCode, true);
  } catch (err) {
    console.error('[FnMusic] 注入页面桥接脚本失败:', err);
  }

  ipcRenderer.on(IPC_CHANNELS.PLAYBACK_COMMAND, (_event, payload: PlayerCommandPayload) => {
    if (!payload?.command) return;
    window.dispatchEvent(new CustomEvent(BRIDGE_EVENT_COMMAND, { detail: payload }));
  });
}

if (typeof window !== 'undefined') {
  if (window.location.protocol === 'file:') {
    exposeLocalLauncherApi();
  } else if (/^https?:$/i.test(window.location.protocol)) {
    exposeRemoteMusicBridge();
  }
}
