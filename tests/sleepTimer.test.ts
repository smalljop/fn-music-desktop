import { afterEach, describe, expect, it, vi } from 'vitest';
import { SleepTimerService } from '../src/main/state/SleepTimerService';
import type { PlaybackState } from '../src/shared/types';

function makeTrack(title: string, overrides: Partial<PlaybackState> = {}): PlaybackState {
  return {
    title,
    artist: '周杰伦',
    album: '叶惠美',
    artworkUrl: '',
    isPlaying: true,
    position: 30,
    duration: 240,
    isFavorite: false,
    currentLyric: '',
    nextLyric: '',
    translatedLyric: '',
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('睡眠定时关闭服务 (SleepTimerService)', () => {
  it('按倒计时每秒递减并在归零时自动触发暂停并复位', () => {
    vi.useFakeTimers();
    let now = 100_000;
    const onPause = vi.fn();
    const service = new SleepTimerService(onPause, () => now);
    const states: Array<{ mode: string; remainingSec: number }> = [];
    service.subscribe((s) => states.push({ mode: s.mode, remainingSec: s.remainingSec }));

    service.setCountdown(1); // 60 秒
    expect(service.getState().mode).toBe('countdown');
    expect(service.getState().remainingSec).toBe(60);
    expect(service.getState().durationMinutes).toBe(1);

    // 推进 30 秒
    now += 30_000;
    vi.advanceTimersByTime(30_000);
    expect(service.getState().remainingSec).toBe(30);
    expect(onPause).not.toHaveBeenCalled();

    // 推进剩余 30 秒触发暂停
    now += 30_000;
    vi.advanceTimersByTime(30_000);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(service.getState().mode).toBe('off');
    expect(service.getState().remainingSec).toBe(0);
    expect(states.length).toBeGreaterThan(2);

    service.dispose();
  });

  it('支持「播完当前这首后暂停」：同曲播放不触发，切到下一首立即暂停', () => {
    const onPause = vi.fn();
    const service = new SleepTimerService(onPause);

    service.onPlaybackState(makeTrack('晴天'));
    service.setAfterTrack();
    expect(service.getState().mode).toBe('after-track');

    // 同一首歌继续推进不触发
    service.onPlaybackState(makeTrack('晴天', { position: 120 }));
    expect(onPause).not.toHaveBeenCalled();

    // 切换到下一首触发暂停并自动关闭定时
    service.onPlaybackState(makeTrack('七里香', { position: 1 }));
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(service.getState().mode).toBe('off');

    service.dispose();
  });

  it('支持「播完当前这首后暂停」在单曲自然结束时触发并复位', () => {
    const onPause = vi.fn();
    const service = new SleepTimerService(onPause);

    service.onPlaybackState(makeTrack('稻香', { position: 10, duration: 200, isPlaying: true }));
    service.setAfterTrack();

    service.onPlaybackState(makeTrack('稻香', { position: 199.7, duration: 200, isPlaying: false }));
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(service.getState().mode).toBe('off');

    service.dispose();
  });

  it('取消定时后不再触发暂停且截断非法分钟数', () => {
    vi.useFakeTimers();
    let now = 50_000;
    const onPause = vi.fn();
    const service = new SleepTimerService(onPause, () => now);

    service.applyCommand({ mode: 'countdown', minutes: -5 });
    expect(service.getState().remainingSec).toBe(60); // 最小 1 分钟

    service.cancel();
    expect(service.getState().mode).toBe('off');

    now += 120_000;
    vi.advanceTimersByTime(120_000);
    expect(onPause).not.toHaveBeenCalled();
    service.dispose();
  });

  it('单曲循环模式下同曲播完回卷开头也能准确触发「播完当前这首后暂停」', () => {
    const onPause = vi.fn();
    const service = new SleepTimerService(onPause);

    service.onPlaybackState(makeTrack('夜曲', { position: 30, duration: 220, isPlaying: true }));
    service.setAfterTrack();

    // 播放接近尾声
    service.onPlaybackState(makeTrack('夜曲', { position: 218.5, duration: 220, isPlaying: true }));
    expect(onPause).not.toHaveBeenCalled();

    // 单曲循环回到开头，触发暂停并复位
    service.onPlaybackState(makeTrack('夜曲', { position: 0.4, duration: 220, isPlaying: true }));
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(service.getState().mode).toBe('off');

    service.dispose();
  });
});
