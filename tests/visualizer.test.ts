import { describe, expect, it } from 'vitest';
import {
  createVisualizerPhysicsState,
  DEFAULT_VISUALIZER_STYLE,
  getNextVisualizerStyle,
  getVisualizerStylePreset,
  mapFftToLogBands,
  sanitizeVisualizerStyle,
  stepVisualizerPhysics,
  stepVisualizerPhysicsInPlace,
  VISUALIZER_STYLE_PRESETS,
} from '../src/shared/visualizer';

describe('频谱律动共享算法与样式预设', () => {
  it('规范化非法样式并支持顺序循环切换', () => {
    expect(sanitizeVisualizerStyle('mirror')).toBe('mirror');
    expect(sanitizeVisualizerStyle('wave')).toBe('wave');
    expect(sanitizeVisualizerStyle('particles')).toBe('particles');
    expect(sanitizeVisualizerStyle('unknown-style')).toBe(DEFAULT_VISUALIZER_STYLE);
    expect(sanitizeVisualizerStyle(null)).toBe(DEFAULT_VISUALIZER_STYLE);

    let current = VISUALIZER_STYLE_PRESETS[0].id;
    const visited = [current];
    for (let i = 0; i < VISUALIZER_STYLE_PRESETS.length - 1; i++) {
      current = getNextVisualizerStyle(current);
      visited.push(current);
    }
    expect(visited).toEqual(VISUALIZER_STYLE_PRESETS.map((item) => item.id));
    expect(getNextVisualizerStyle(current)).toBe(VISUALIZER_STYLE_PRESETS[0].id);
    expect(getVisualizerStylePreset('wave').label).toBe('流体声浪');
  });

  it('对数分桶与高频倾斜补偿可让中高频能量充分展现且滤除底噪', () => {
    const quiet = new Uint8Array(256).fill(6); // < 4% 底噪
    expect(mapFftToLogBands(quiet, 24).every((v) => v === 0)).toBe(true);

    // 模拟自然音乐粉红噪声衰减（低频强、中频中等、高频偏弱）
    const musicFft = new Uint8Array(256);
    for (let i = 1; i < 256; i++) {
      musicFft[i] = Math.round(160 / Math.pow(i, 0.35));
    }
    const bands = mapFftToLogBands(musicFft, 24);
    expect(bands).toHaveLength(24);
    // 全频段都应保持清晰可辨的动态值，而非中右侧全部趴底
    expect(bands[0]).toBeGreaterThan(0.5);
    expect(bands[12]).toBeGreaterThan(0.45);
    expect(bands[22]).toBeGreaterThan(0.3);
    expect(bands.every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it('物理引擎具备快起慢落、峰值悬浮回落与暂停归零特性', () => {
    let state = createVisualizerPhysicsState(8);
    const burst = [0.85, 0.7, 0.6, 0.5, 0.45, 0.4, 0.35, 0.3];

    // 1. 快起：单帧（16ms）即迅速跃升并锁定峰值
    state = stepVisualizerPhysics(state, burst, 1 / 60, true, 1.15);
    expect(state.bars[0]).toBeGreaterThan(0.3);
    expect(state.peaks[0]).toBeCloseTo(state.bars[0], 4);
    expect(state.peakHold[0]).toBeGreaterThan(0);

    // 连续数帧冲顶
    for (let i = 0; i < 10; i++) {
      state = stepVisualizerPhysics(state, burst, 1 / 60, true, 1.15);
    }
    const peakHeight = state.peaks[0];
    expect(state.bars[0]).toBeGreaterThan(0.8);

    // 2. 慢落与峰值停顿：输入骤降为 0 时，柱体回落但峰值帽在 160ms 内短暂停留
    const silence = new Array<number>(8).fill(0);
    state = stepVisualizerPhysics(state, silence, 0.05, true, 1.15);
    expect(state.bars[0]).toBeLessThan(peakHeight);
    expect(state.peaks[0]).toBeCloseTo(peakHeight, 4);

    // 停顿结束后峰值开始下落
    for (let i = 0; i < 20; i++) {
      state = stepVisualizerPhysics(state, silence, 0.05, true, 1.15);
    }
    expect(state.peaks[0]).toBeLessThan(peakHeight);

    // 3. 暂停状态下快速平滑归零
    for (let i = 0; i < 30; i++) {
      state = stepVisualizerPhysics(state, burst, 0.05, false, 1.15);
    }
    expect(state.bars.every((v) => v === 0)).toBe(true);
    expect(state.peaks.every((v) => v === 0)).toBe(true);
    expect(state.energy).toBe(0);
  });

  it('就地步进版本与纯函数版本数值等价且复用状态引用（零新数组分配）', () => {
    const pureState = createVisualizerPhysicsState(8);
    const inPlaceState = createVisualizerPhysicsState(8);
    const barsRef = inPlaceState.bars;
    const peaksRef = inPlaceState.peaks;
    const scratch = new Array<number>(8).fill(0);
    const burst = [0.7, 0.5, 0.9, 0.4, 0.6, 0.3, 0.8, 0.2];

    const nextPure = stepVisualizerPhysics(pureState, burst, 1 / 60, true, 1.2);
    const nextInPlace = stepVisualizerPhysicsInPlace(inPlaceState, burst, 1 / 60, true, 1.2, scratch);

    expect(nextInPlace).toBe(inPlaceState);
    expect(nextInPlace.bars).toBe(barsRef);
    expect(nextInPlace.peaks).toBe(peaksRef);
    expect(nextInPlace).toEqual(nextPure);
  });
});
