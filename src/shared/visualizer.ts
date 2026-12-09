import { SPECTRUM_BAR_COUNT } from './constants';

/**
 * 频谱律动视觉效果类型
 */
export type VisualizerStyleId = 'bars' | 'mirror' | 'wave' | 'particles';

export interface VisualizerStylePreset {
  id: VisualizerStyleId;
  label: string;
  description: string;
}

export const DEFAULT_VISUALIZER_STYLE: VisualizerStyleId = 'bars';

export const VISUALIZER_STYLE_PRESETS: readonly VisualizerStylePreset[] = [
  {
    id: 'bars',
    label: '律动柱状',
    description: '高动态频谱柱与重力悬浮峰值帽，鼓点弹跳感鲜明',
  },
  {
    id: 'mirror',
    label: '镜像声波',
    description: '中轴上下对称弹跳胶囊，呈现 Apple Music 风格律动',
  },
  {
    id: 'wave',
    label: '流体声浪',
    description: '三层相位交错平滑渐变声浪，随节奏起伏呼吸',
  },
  {
    id: 'particles',
    label: '点阵灯柱',
    description: 'LED 分段像素灯珠与顶格峰值保持，节奏干脆利落',
  },
] as const;

const VALID_VISUALIZER_STYLES = new Set<VisualizerStyleId>(
  VISUALIZER_STYLE_PRESETS.map((item) => item.id),
);

/**
 * 校验并规范化频谱视觉样式 ID
 */
export function sanitizeVisualizerStyle(raw: unknown): VisualizerStyleId {
  if (typeof raw === 'string' && VALID_VISUALIZER_STYLES.has(raw as VisualizerStyleId)) {
    return raw as VisualizerStyleId;
  }
  return DEFAULT_VISUALIZER_STYLE;
}

/**
 * 获取下一个循环切换的频谱样式 ID
 */
export function getNextVisualizerStyle(current: VisualizerStyleId): VisualizerStyleId {
  const index = VISUALIZER_STYLE_PRESETS.findIndex((item) => item.id === current);
  const nextIndex = index >= 0 ? (index + 1) % VISUALIZER_STYLE_PRESETS.length : 0;
  return VISUALIZER_STYLE_PRESETS[nextIndex].id;
}

/**
 * 获取频谱样式元数据
 */
export function getVisualizerStylePreset(id: VisualizerStyleId): VisualizerStylePreset {
  return (
    VISUALIZER_STYLE_PRESETS.find((item) => item.id === id) ?? VISUALIZER_STYLE_PRESETS[0]
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface LogBandPlan {
  startIdx: Int32Array;
  endIdx: Int32Array;
  frac: Float32Array;
  tiltGain: Float32Array;
}

const logBandPlanCache = new Map<string, LogBandPlan>();

function getLogBandPlan(binCount: number, count: number): LogBandPlan {
  const key = `${binCount}:${count}`;
  const cached = logBandPlanCache.get(key);
  if (cached) return cached;

  const startIdx = new Int32Array(count);
  const endIdx = new Int32Array(count);
  const frac = new Float32Array(count);
  const tiltGain = new Float32Array(count);

  // 跳过直流分量 bin 0，并聚焦人耳敏感的 0..68% 频段（约 60Hz~15kHz）
  const minBin = binCount > 4 ? 1 : 0;
  const maxBin = Math.max(minBin + 1, Math.min(binCount - 1, Math.floor(binCount * 0.68)));
  const ratio = maxBin / Math.max(1, minBin);

  for (let i = 0; i < count; i++) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    const exactStart = minBin === 0 ? t0 * maxBin : minBin * Math.pow(ratio, t0);
    const exactEnd = minBin === 0 ? t1 * maxBin : minBin * Math.pow(ratio, t1);
    const s = Math.floor(exactStart);
    startIdx[i] = s;
    endIdx[i] = Math.min(binCount - 1, Math.floor(exactEnd));
    frac[i] = exactStart - s;

    // 视觉频率倾斜补偿：自然音乐呈粉红噪声衰减，适当拉升中高频能量让全频段饱满跳动
    const position = count > 1 ? i / (count - 1) : 0;
    tiltGain[i] = (0.86 + Math.pow(position, 1.15) * 0.92) * 1.12;
  }

  const plan: LogBandPlan = { startIdx, endIdx, frac, tiltGain };
  if (logBandPlanCache.size > 16) logBandPlanCache.clear();
  logBandPlanCache.set(key, plan);
  return plan;
}

/**
 * 将 FFT 字节频率数据按人耳对数听觉曲线映射为指定段数，并施加高频倾斜补偿与动态拉伸
 */
export function mapFftToLogBands(
  freqData: ArrayLike<number>,
  barCount = SPECTRUM_BAR_COUNT,
  out?: number[],
): number[] {
  const count = Math.max(1, Math.floor(barCount));
  const result = out && out.length === count ? out : new Array<number>(count);
  const binCount = freqData.length;
  if (binCount === 0) {
    result.fill(0);
    return result;
  }

  const plan = getLogBandPlan(binCount, count);
  const maxIdx = binCount - 1;

  for (let i = 0; i < count; i++) {
    const s = plan.startIdx[i];
    const e = plan.endIdx[i];

    let binValue = 0;
    if (e <= s) {
      // 低频段多个柱子落入同一区间时采用线性插值，保证低频过渡丝滑不重复
      const a = Number(freqData[clamp(s, 0, maxIdx)]) || 0;
      const b = Number(freqData[clamp(s + 1, 0, maxIdx)]) || a;
      binValue = a + (b - a) * plan.frac[i];
    } else {
      // 区间内取加权峰值（65% 峰值 + 35% 均值），保留鼓点与瞬态冲击
      let sum = 0;
      let peak = 0;
      let samples = 0;
      for (let b = s; b <= e; b++) {
        const v = Number(freqData[b]) || 0;
        sum += v;
        if (v > peak) peak = v;
        samples += 1;
      }
      const avg = samples > 0 ? sum / samples : 0;
      binValue = peak * 0.65 + avg * 0.35;
    }

    const normalized = clamp(binValue / 255, 0, 1);
    // 门限去底噪，避免静音底噪让柱子僵硬抬起
    if (normalized <= 0.04) {
      result[i] = 0;
      continue;
    }
    const gated = (normalized - 0.04) / 0.96;
    const boosted = Math.pow(gated, 0.72) * plan.tiltGain[i];
    result[i] = Math.round(clamp(boosted, 0, 1) * 1000) / 1000;
  }

  return result;
}

export interface VisualizerPhysicsState {
  bars: number[];
  peaks: number[];
  peakHold: number[];
  energy: number;
  phase: number;
}

/**
 * 创建初始物理动效状态
 */
export function createVisualizerPhysicsState(barCount = SPECTRUM_BAR_COUNT): VisualizerPhysicsState {
  const count = Math.max(1, Math.floor(barCount));
  return {
    bars: new Array<number>(count).fill(0),
    peaks: new Array<number>(count).fill(0),
    peakHold: new Array<number>(count).fill(0),
    energy: 0,
    phase: 0,
  };
}

/**
 * 60fps 物理动效就地步进（零 GC 分配版，供 Canvas 高频渲染循环直接复用状态数组）：
 * - 动态自动增益（AGC）+ 三点空间邻域联动 + 快起慢落 + 重力峰值悬浮回落
 * - 可传入复用的 scratchAligned 缓冲以彻底避免每帧创建临时数组
 */
export function stepVisualizerPhysicsInPlace(
  state: VisualizerPhysicsState,
  rawBars: readonly number[],
  dtSec: number,
  isPlaying: boolean,
  intensity = 1,
  scratchAligned?: number[],
): VisualizerPhysicsState {
  const count = state.bars.length;
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 1 / 60, 0.001, 0.08);
  const safeIntensity = clamp(intensity, 0.4, 1.8);

  // 将输入数组重采样/对齐到目标柱数（复用外部缓冲避免 60fps 反复分配）
  const aligned =
    scratchAligned && scratchAligned.length === count
      ? scratchAligned
      : new Array<number>(count);
  if (isPlaying && rawBars.length > 0) {
    const rawLen = rawBars.length;
    const denom = Math.max(1, count - 1);
    const maxSrc = Math.max(0, rawLen - 1);
    for (let i = 0; i < count; i++) {
      const srcIdx = (i / denom) * maxSrc;
      const lo = Math.floor(srcIdx);
      const hi = Math.min(rawLen - 1, lo + 1);
      const frac = srcIdx - lo;
      const a = clamp(Number(rawBars[lo]) || 0, 0, 1);
      const b = clamp(Number(rawBars[hi]) || 0, 0, 1);
      aligned[i] = a + (b - a) * frac;
    }
  } else {
    aligned.fill(0);
  }

  // 动态自动增益（AGC）：低音量曲目也能保持饱满律动幅度
  let frameMax = 0;
  for (let i = 0; i < count; i++) {
    if (aligned[i] > frameMax) frameMax = aligned[i];
  }
  const agcFactor =
    isPlaying && frameMax > 0.03
      ? 1 + (clamp(0.9 / Math.max(frameMax, 0.26), 1, 2.25) - 1) * 0.55
      : 1;

  // 快起慢落指数因子
  const attackAlpha = 1 - Math.exp(-dt * 28);
  const decayAlpha = 1 - Math.exp(-dt * 7.2);
  const idleDecayAlpha = 1 - Math.exp(-dt * 11);

  let bassSum = 0;
  const bassCount = Math.max(1, Math.floor(count * 0.28));

  for (let i = 0; i < count; i++) {
    // 轻度三点空间耦合，形成波浪状相邻律动
    const left = aligned[i > 0 ? i - 1 : 0];
    const center = aligned[i];
    const right = aligned[i + 1 < count ? i + 1 : count - 1];
    const coupled = center * 0.74 + (left + right) * 0.13;
    const target = isPlaying ? clamp(coupled * agcFactor * safeIntensity, 0, 1) : 0;

    const prev = state.bars[i] ?? 0;
    const alpha = target >= prev ? attackAlpha : isPlaying ? decayAlpha : idleDecayAlpha;
    const current = prev + (target - prev) * alpha;
    const cleanVal = current < 0.004 ? 0 : current;
    state.bars[i] = cleanVal;

    if (i < bassCount) {
      bassSum += cleanVal;
    }

    // 峰值悬浮帽：遇到新高瞬间锁定 160ms，随后重力回落
    const prevPeak = state.peaks[i] ?? 0;
    const prevHold = state.peakHold[i] ?? 0;
    if (cleanVal >= prevPeak) {
      state.peaks[i] = cleanVal;
      state.peakHold[i] = 0.16;
    } else if (prevHold > 0) {
      state.peaks[i] = prevPeak;
      state.peakHold[i] = Math.max(0, prevHold - dt);
    } else {
      const fallen = Math.max(cleanVal, prevPeak - dt * 1.25);
      state.peaks[i] = fallen < 0.004 ? 0 : fallen;
      state.peakHold[i] = 0;
    }
  }

  const bassEnergy = bassSum / bassCount;
  const nextEnergy = state.energy + (bassEnergy - state.energy) * (1 - Math.exp(-dt * 14));
  const phaseSpeed = isPlaying ? 2.2 + nextEnergy * 5.2 : 0.6;
  state.energy = nextEnergy < 0.004 ? 0 : nextEnergy;
  state.phase = (state.phase + dt * phaseSpeed) % (Math.PI * 200);

  return state;
}

/**
 * 60fps 物理动效不可变纯函数步进（供单测与不可变数据流使用，内部复用就地算法避免重复逻辑）
 */
export function stepVisualizerPhysics(
  state: VisualizerPhysicsState,
  rawBars: readonly number[],
  dtSec: number,
  isPlaying: boolean,
  intensity = 1,
): VisualizerPhysicsState {
  const cloned: VisualizerPhysicsState = {
    bars: [...state.bars],
    peaks: [...state.peaks],
    peakHold: [...state.peakHold],
    energy: state.energy,
    phase: state.phase,
  };
  return stepVisualizerPhysicsInPlace(cloned, rawBars, dtSec, isPlaying, intensity);
}
