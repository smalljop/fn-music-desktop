import type { PlaybackState, SleepTimerCommand, SleepTimerState } from '../../shared/types';

type SleepTimerListener = (state: SleepTimerState) => void;

const MIN_COUNTDOWN_MINUTES = 1;
const MAX_COUNTDOWN_MINUTES = 480;

export function createOffSleepTimerState(): SleepTimerState {
  return {
    mode: 'off',
    remainingSec: 0,
    endAtMs: null,
    durationMinutes: 0,
  };
}

function buildTrackKey(state: PlaybackState): string {
  const title = (state.title || '').trim();
  const artist = (state.artist || '').trim();
  const album = (state.album || '').trim();
  return title || artist ? `${title}|${artist}|${album}` : '';
}

/**
 * 睡眠定时关闭服务：
 * - 支持固定倒计时（如 15 / 30 / 60 分钟）
 * - 支持「播完当前这首后暂停」（检测切歌或曲目自然结束）
 */
export class SleepTimerService {
  private state: SleepTimerState = createOffSleepTimerState();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private armedTrackKey = '';
  private lastKnownTrackKey = '';
  private lastArmedPosition = 0;
  private readonly listeners = new Set<SleepTimerListener>();

  constructor(
    private readonly onTriggerPause: () => void,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  getState(): SleepTimerState {
    return { ...this.state };
  }

  subscribe(listener: SleepTimerListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  applyCommand(cmd: SleepTimerCommand): SleepTimerState {
    if (!cmd || cmd.mode === 'off') {
      return this.cancel();
    }
    if (cmd.mode === 'after-track') {
      return this.setAfterTrack();
    }
    const rawMins = Number(cmd.minutes);
    const mins = Number.isFinite(rawMins)
      ? Math.round(Math.min(MAX_COUNTDOWN_MINUTES, Math.max(MIN_COUNTDOWN_MINUTES, rawMins)))
      : 30;
    return this.setCountdown(mins);
  }

  setCountdown(minutes: number): SleepTimerState {
    this.clearTickTimer();
    const clamped = Math.round(
      Math.min(MAX_COUNTDOWN_MINUTES, Math.max(MIN_COUNTDOWN_MINUTES, minutes)),
    );
    const remainingSec = clamped * 60;
    const endAtMs = this.nowFn() + remainingSec * 1000;
    this.armedTrackKey = '';
    this.lastArmedPosition = 0;
    this.state = {
      mode: 'countdown',
      remainingSec,
      endAtMs,
      durationMinutes: clamped,
    };
    this.tickTimer = setInterval(() => this.onTick(), 1000);
    this.emit();
    return this.getState();
  }

  setAfterTrack(currentTrackKey?: string): SleepTimerState {
    this.clearTickTimer();
    this.armedTrackKey = currentTrackKey !== undefined ? currentTrackKey : this.lastKnownTrackKey;
    this.lastArmedPosition = 0;
    this.state = {
      mode: 'after-track',
      remainingSec: 0,
      endAtMs: null,
      durationMinutes: 0,
    };
    this.emit();
    return this.getState();
  }

  cancel(): SleepTimerState {
    this.clearTickTimer();
    this.armedTrackKey = '';
    this.lastArmedPosition = 0;
    const wasOff = this.state.mode === 'off';
    this.state = createOffSleepTimerState();
    if (!wasOff) {
      this.emit();
    }
    return this.getState();
  }

  /**
   * 监听播放状态以驱动「播完当前这首后暂停」
   */
  onPlaybackState(playback: PlaybackState): void {
    const nextTrackKey = buildTrackKey(playback);
    if (nextTrackKey) {
      if (this.state.mode === 'after-track' && !this.armedTrackKey) {
        this.armedTrackKey = nextTrackKey;
      }
      this.lastKnownTrackKey = nextTrackKey;
    }

    if (this.state.mode !== 'after-track') {
      return;
    }

    // 1. 曲目切换到下一首时立即暂停
    if (this.armedTrackKey && nextTrackKey && nextTrackKey !== this.armedTrackKey) {
      this.triggerPauseAndReset();
      return;
    }

    // 2. 当前曲目自然播到结尾（距结束 <= 0.6s 且已暂停或结束）
    if (
      playback.duration > 5 &&
      playback.position >= playback.duration - 0.6 &&
      !playback.isPlaying
    ) {
      this.triggerPauseAndReset();
      return;
    }

    // 3. 单曲循环模式下同一首歌播到结尾后回卷到开头（position 从末尾跳回 < 2s）
    if (
      playback.duration > 5 &&
      this.lastArmedPosition >= playback.duration - 3 &&
      playback.position < 2 &&
      playback.isPlaying
    ) {
      this.triggerPauseAndReset();
      return;
    }

    if (Number.isFinite(playback.position) && playback.position >= 0) {
      this.lastArmedPosition = playback.position;
    }
  }

  dispose(): void {
    this.clearTickTimer();
    this.listeners.clear();
  }

  private onTick(): void {
    if (this.state.mode !== 'countdown' || this.state.endAtMs === null) {
      this.clearTickTimer();
      return;
    }
    const remainingSec = Math.max(0, Math.ceil((this.state.endAtMs - this.nowFn()) / 1000));
    if (remainingSec <= 0) {
      this.triggerPauseAndReset();
      return;
    }
    if (remainingSec !== this.state.remainingSec) {
      this.state = {
        ...this.state,
        remainingSec,
      };
      this.emit();
    }
  }

  private triggerPauseAndReset(): void {
    this.clearTickTimer();
    this.armedTrackKey = '';
    this.lastArmedPosition = 0;
    this.state = createOffSleepTimerState();
    this.emit();
    try {
      this.onTriggerPause();
    } catch {
      // 忽略暂停回调异常
    }
  }

  private clearTickTimer(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
