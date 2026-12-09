import { SPECTRUM_BAR_COUNT, SPECTRUM_REPORT_INTERVAL_MS } from '../shared/constants';
import { mapFftToLogBands } from '../shared/visualizer';
import type { AudioContextChain } from './audioGraph';

const ZERO_SPECTRUM_BARS: readonly number[] = Object.freeze(
  new Array<number>(SPECTRUM_BAR_COUNT).fill(0),
);
const scratchBands = new Array<number>(SPECTRUM_BAR_COUNT).fill(0);

/**
 * 采样全部活跃 AudioContext 的对数频谱能量（0..1），取各段最大值避免静音上下文遮蔽活跃音频流。
 * 直接遍历 Map 并复用频段映射缓冲，减少 22Hz 高频采样下的临时数组分配。
 */
export function sampleSpectrumFromChains(chains: Map<AudioContext, AudioContextChain>): number[] {
  const merged = new Array<number>(SPECTRUM_BAR_COUNT).fill(0);
  for (const [ctx, chain] of chains) {
    if (ctx.state === 'closed') {
      chains.delete(ctx);
      continue;
    }
    if (ctx.state !== 'running') continue;

    try {
      chain.analyser.getByteFrequencyData(chain.freqBuffer);
      mapFftToLogBands(chain.freqBuffer, SPECTRUM_BAR_COUNT, scratchBands);
      for (let i = 0; i < SPECTRUM_BAR_COUNT; i++) {
        if (scratchBands[i] > merged[i]) {
          merged[i] = scratchBands[i];
        }
      }
    } catch {
      // 忽略分析器读取异常
    }
  }
  return merged;
}

export interface SpectrumReporterOptions {
  initialActive: boolean;
  isPlaying: () => boolean;
  sample: () => number[];
  report: (bars: number[]) => void;
  intervalMs?: number;
}

/**
 * 实时频谱节流上报器：
 * - 按需启停定时器：仅当浮窗可见且处于播放态时运行 setInterval，隐藏或暂停发送全零帧后立即停表零空转
 * - 暂停时直接发送预构造全零帧，待播放恢复或重新激活时再启动定时器
 */
export class SpectrumReporter {
  private active: boolean;
  private started = false;
  private lastZeroSent = true;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: SpectrumReporterOptions) {
    this.active = options.initialActive;
  }

  setActive(active: boolean): void {
    const next = Boolean(active);
    if (this.active === next) return;
    this.active = next;
    if (!this.started) return;

    if (this.active) {
      this.syncTimer();
    } else {
      this.stopTimer();
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.syncTimer();
  }

  dispose(): void {
    this.started = false;
    this.stopTimer();
  }

  /** 播放状态变化时调用：恢复播放立即启动采样，暂停则补发全零帧并停表 */
  notifyPlaybackChange(): void {
    if (!this.started || !this.active) return;
    this.syncTimer();
  }

  private syncTimer(): void {
    if (!this.started || !this.active) {
      this.stopTimer();
      return;
    }
    if (this.options.isPlaying()) {
      this.ensureTimer();
    } else {
      this.sendZeroFrameIfNeeded();
      this.stopTimer();
    }
  }

  private sendZeroFrameIfNeeded(): void {
    if (this.lastZeroSent) return;
    this.lastZeroSent = true;
    try {
      this.options.report([...ZERO_SPECTRUM_BARS]);
    } catch {
      // 忽略 IPC 异常
    }
  }

  private ensureTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (!this.active) {
        this.stopTimer();
        return;
      }
      if (this.options.isPlaying()) {
        this.lastZeroSent = false;
        try {
          this.options.report(this.options.sample());
        } catch {
          // 忽略 IPC 异常
        }
      } else {
        this.sendZeroFrameIfNeeded();
        this.stopTimer();
      }
    }, this.options.intervalMs ?? SPECTRUM_REPORT_INTERVAL_MS);
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
