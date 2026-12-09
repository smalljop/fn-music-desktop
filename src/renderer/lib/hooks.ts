import { useEffect, useState } from 'react';
import type { AppConfig, PlaybackState, SleepTimerState } from '../../shared/types';
import { applyRendererTheme } from './theme';

const DEFAULT_PLAYBACK_STATE: PlaybackState = {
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

const DEFAULT_SLEEP_TIMER: SleepTimerState = {
  mode: 'off',
  remainingSec: 0,
  endAtMs: null,
};

export function useAppConfig(): {
  config: AppConfig | null;
  setConfig: React.Dispatch<React.SetStateAction<AppConfig | null>>;
} {
  const [config, setConfig] = useState<AppConfig | null>(null);

  useEffect(() => {
    let active = true;
    void window.fnMusic.getConfig().then((initial) => {
      if (active) {
        applyRendererTheme(initial.themeAccent, initial.themeColor);
        setConfig(initial);
      }
    });
    const unsubscribe = window.fnMusic.onConfigUpdated((updated) => {
      applyRendererTheme(updated.themeAccent, updated.themeColor);
      setConfig(updated);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { config, setConfig };
}

/**
 * 供无需读取完整配置对象的小窗口（如迷你播放器）单独订阅并同步飞牛主题色
 */
export function useSyncTheme(): void {
  useEffect(() => {
    let active = true;
    void window.fnMusic.getConfig().then((initial) => {
      if (active) applyRendererTheme(initial.themeAccent, initial.themeColor);
    });
    const unsubscribe = window.fnMusic.onConfigUpdated((updated) => {
      applyRendererTheme(updated.themeAccent, updated.themeColor);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
}

export function usePlaybackState(): PlaybackState {
  const [state, setState] = useState<PlaybackState>(DEFAULT_PLAYBACK_STATE);

  useEffect(() => {
    let active = true;
    void window.fnMusic.getPlaybackState().then((initial) => {
      if (active) setState(initial);
    });
    const unsubscribe = window.fnMusic.onPlaybackStateChanged((next) => {
      setState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}

export function useSleepTimer(): {
  sleepTimer: SleepTimerState;
  setSleepTimerState: React.Dispatch<React.SetStateAction<SleepTimerState>>;
} {
  const [sleepTimer, setSleepTimerState] = useState<SleepTimerState>(DEFAULT_SLEEP_TIMER);

  useEffect(() => {
    let active = true;
    void window.fnMusic.getSleepTimer().then((initial) => {
      if (active) setSleepTimerState(initial);
    });
    const unsubscribe = window.fnMusic.onSleepTimerUpdated((next) => {
      setSleepTimerState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { sleepTimer, setSleepTimerState };
}

export function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function formatOffsetLabel(offsetMs: number): string {
  if (offsetMs === 0) return '0s';
  const sec = (offsetMs / 1000).toFixed(1).replace(/\.0$/, '');
  return offsetMs > 0 ? `+${sec}s` : `${sec}s`;
}
