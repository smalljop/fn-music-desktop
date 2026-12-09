import { describe, expect, it, vi } from 'vitest';
import { SpectrumReporter } from '../src/bridge/spectrumAnalyzer';
import { SPECTRUM_BAR_COUNT } from '../src/shared/constants';

describe('SpectrumReporter 按需频谱上报器', () => {
  it('暂停态不空转定时器，播放恢复时启动，暂停发送全零帧后立即停表', () => {
    vi.useFakeTimers();
    try {
      let playing = false;
      const sample = vi.fn(() => new Array<number>(SPECTRUM_BAR_COUNT).fill(0.5));
      const report = vi.fn();

      const reporter = new SpectrumReporter({
        initialActive: true,
        isPlaying: () => playing,
        sample,
        report,
        intervalMs: 45,
      });

      // 激活但处于暂停态：不应启动空转定时器
      reporter.start();
      vi.advanceTimersByTime(500);
      expect(sample).not.toHaveBeenCalled();
      expect(report).not.toHaveBeenCalled();

      // 播放恢复：通知后启动定时器并上报频谱
      playing = true;
      reporter.notifyPlaybackChange();
      vi.advanceTimersByTime(90);
      expect(sample).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenLastCalledWith(new Array<number>(SPECTRUM_BAR_COUNT).fill(0.5));

      // 转为暂停：补发一次全零帧并停表，后续时间推进零唤醒
      playing = false;
      reporter.notifyPlaybackChange();
      expect(report).toHaveBeenCalledTimes(3);
      expect(report).toHaveBeenLastCalledWith(new Array<number>(SPECTRUM_BAR_COUNT).fill(0));
      vi.advanceTimersByTime(1000);
      expect(sample).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenCalledTimes(3);

      // 再次恢复播放：重新启动定时器
      playing = true;
      reporter.notifyPlaybackChange();
      vi.advanceTimersByTime(45);
      expect(sample).toHaveBeenCalledTimes(3);
      expect(report).toHaveBeenCalledTimes(4);

      // 浮窗隐藏：立即停表
      reporter.setActive(false);
      vi.advanceTimersByTime(500);
      expect(sample).toHaveBeenCalledTimes(3);
      expect(report).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('定时器回调中检测到暂停也会发送全零帧并停表', () => {
    vi.useFakeTimers();
    try {
      let playing = true;
      const sample = vi.fn(() => new Array<number>(SPECTRUM_BAR_COUNT).fill(0.8));
      const report = vi.fn();

      const reporter = new SpectrumReporter({
        initialActive: true,
        isPlaying: () => playing,
        sample,
        report,
        intervalMs: 50,
      });

      reporter.start();
      vi.advanceTimersByTime(50);
      expect(report).toHaveBeenCalledTimes(1);

      // 未主动调用 notifyPlaybackChange，由下一次 tick 发现暂停
      playing = false;
      vi.advanceTimersByTime(50);
      expect(report).toHaveBeenCalledTimes(2);
      expect(report).toHaveBeenLastCalledWith(new Array<number>(SPECTRUM_BAR_COUNT).fill(0));

      // 已停表，后续不再触发
      vi.advanceTimersByTime(1000);
      expect(report).toHaveBeenCalledTimes(2);
      expect(sample).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
