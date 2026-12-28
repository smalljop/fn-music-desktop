import { describe, expect, it, vi } from 'vitest';
import { AudioEffectsEngine } from '../src/bridge/audioEngine';
import { getTubeWarmthCurve } from '../src/bridge/audioMagicDsp';
import { SpectrumReporter } from '../src/bridge/spectrumAnalyzer';
import {
  EQ_BAND_FREQUENCIES,
  EQ_MAX_GAIN_DB,
  EQ_MIN_GAIN_DB,
  EQ_PRESETS,
  QUICK_SOUND_SCENES,
  REVERB_ROOMS,
  VOCAL_REMOVER_MATRIX_GAIN,
  applyQuickSoundScene,
  areAudioEffectsEqual,
  clampEqGain,
  computeAutoHeadroomGain,
  createDefaultAudioEffectsConfig,
  getPresetBands,
  hasActiveMagicEffects,
  sanitizeAudioEffectsConfig,
} from '../src/shared/audioEffects';
import { SPECTRUM_BAR_COUNT } from '../src/shared/constants';

function createMockParam(initial = 0) {
  return {
    value: initial,
    setTargetAtTime: vi.fn(function (this: { value: number }, v: number) {
      this.value = v;
    }),
    setValueAtTime: vi.fn(function (this: { value: number }, v: number) {
      this.value = v;
    }),
    linearRampToValueAtTime: vi.fn(function (this: { value: number }, v: number) {
      this.value = v;
    }),
    cancelScheduledValues: vi.fn(),
  };
}

function createMockAudioContext(options: { silent?: boolean; state?: AudioContextState } = {}) {
  const createdFilters: Array<{ type: string; frequency: ReturnType<typeof createMockParam>; Q: ReturnType<typeof createMockParam>; gain: ReturnType<typeof createMockParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const createdGains: Array<{ gain: ReturnType<typeof createMockParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const createdShapers: Array<{ curve: Float32Array | null; oversample: string; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const createdConvolvers: Array<{ buffer: unknown; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; setBufferSpy: ReturnType<typeof vi.fn> }> = [];
  const createdPanners: Array<{ pan: ReturnType<typeof createMockParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const createdOscillators: Array<{ type: string; frequency: ReturnType<typeof createMockParam>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
  const compressor = {
    threshold: createMockParam(0),
    knee: createMockParam(0),
    ratio: createMockParam(1),
    attack: createMockParam(0.005),
    release: createMockParam(0.2),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const analyser = {
    fftSize: 256,
    smoothingTimeConstant: 0.78,
    frequencyBinCount: 128,
    getByteFrequencyData: vi.fn((arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = options.silent ? 0 : Math.min(255, i * 3);
      }
    }),
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const resume = vi.fn(async () => {
    ctx.state = 'running';
  });
  const stateListeners = new Set<() => void>();
  const ctx = {
    state: options.state ?? ('running' as AudioContextState),
    sampleRate: 44100,
    currentTime: 10,
    destination: { kind: 'destination' },
    resume,
    addEventListener: vi.fn((type: string, fn: () => void) => {
      if (type === 'statechange') stateListeners.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      if (type === 'statechange') stateListeners.delete(fn);
    }),
    emitClosed() {
      ctx.state = 'closed';
      for (const fn of Array.from(stateListeners)) fn();
    },
    createGain: vi.fn(() => {
      const node = { gain: createMockParam(1), connect: vi.fn(), disconnect: vi.fn() };
      createdGains.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => {
      const node = {
        type: 'peaking',
        frequency: createMockParam(1000),
        Q: createMockParam(1),
        gain: createMockParam(0),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      createdFilters.push(node);
      return node;
    }),
    createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const channelArrays = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: (ch: number) => channelArrays[ch],
      };
    }),
    createWaveShaper: vi.fn(() => {
      const node = { curve: null as Float32Array | null, oversample: 'none', connect: vi.fn(), disconnect: vi.fn() };
      createdShapers.push(node);
      return node;
    }),
    createConvolver: vi.fn(() => {
      let currentBuffer: unknown = null;
      const setBufferSpy = vi.fn((val: unknown) => {
        currentBuffer = val;
      });
      const node = {
        get buffer() {
          return currentBuffer;
        },
        set buffer(val: unknown) {
          setBufferSpy(val);
        },
        setBufferSpy,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      createdConvolvers.push(node);
      return node;
    }),
    createStereoPanner: vi.fn(() => {
      const node = { pan: createMockParam(0), connect: vi.fn(), disconnect: vi.fn() };
      createdPanners.push(node);
      return node;
    }),
    createOscillator: vi.fn(() => {
      const node = {
        type: 'sine',
        frequency: createMockParam(440),
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      createdOscillators.push(node);
      return node;
    }),
    createDynamicsCompressor: vi.fn(() => compressor),
    createAnalyser: vi.fn(() => analyser),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    createdFilters,
    createdGains,
    createdShapers,
    createdConvolvers,
    createdPanners,
    createdOscillators,
    compressor,
    analyser,
    resume,
    emitClosed: ctx.emitClosed,
  };
}

describe('专业音效中心 (audioEffects & AudioEffectsEngine)', () => {
  it('内置 10 个预设且全部包含 10 段合法频响增益', () => {
    expect(EQ_BAND_FREQUENCIES).toHaveLength(10);
    expect(EQ_PRESETS).toHaveLength(10);
    for (const preset of EQ_PRESETS) {
      expect(preset.bands).toHaveLength(10);
      for (const db of preset.bands) {
        expect(db).toBeGreaterThanOrEqual(EQ_MIN_GAIN_DB);
        expect(db).toBeLessThanOrEqual(EQ_MAX_GAIN_DB);
      }
    }
  });

  it('规范化非法音效配置并截断越界 dB 与百分比', () => {
    expect(clampEqGain(99)).toBe(EQ_MAX_GAIN_DB);
    expect(clampEqGain(-99)).toBe(EQ_MIN_GAIN_DB);
    expect(clampEqGain(Number.NaN)).toBe(0);

    const sanitized = sanitizeAudioEffectsConfig({
      enabled: true,
      preset: 'unknown-preset' as never,
      bands: [20, -25, 3.33],
      loudnessNormalization: true,
      vocalEnhancement: 180,
      stereoWidth: -10,
      smoothFade: false,
    });

    expect(sanitized.preset).toBe('flat');
    expect(sanitized.bands).toHaveLength(10);
    expect(sanitized.bands[0]).toBe(12);
    expect(sanitized.bands[1]).toBe(-12);
    expect(sanitized.bands[2]).toBe(3.3);
    expect(sanitized.bands[9]).toBe(0);
    expect(sanitized.vocalEnhancement).toBe(100);
    expect(sanitized.stereoWidth).toBe(0);
    expect(sanitized.smoothFade).toBe(false);
  });

  it('音效关闭态直通零 DSP 节点，开启后按需懒创建 10 段 EQ/人声/响度并采样频谱', () => {
    const engine = new AudioEffectsEngine(createDefaultAudioEffectsConfig());
    const { ctx, createdFilters, createdGains, compressor } = createMockAudioContext();

    engine.registerContext(ctx);
    expect(engine.getActiveChainCount()).toBe(1);
    // 默认关闭态走极简直通链：仅创建 inputGain + fadeGain，不创建任何 EQ/vocal Filter
    expect(createdFilters).toHaveLength(0);
    expect(createdGains).toHaveLength(2);

    // 启用重低音预设 + 人声增强 + 响度均衡后按需懒创建 11 个 Filter 并串联
    engine.applyConfig({
      enabled: true,
      preset: 'bass',
      bands: getPresetBands('bass'),
      loudnessNormalization: true,
      vocalEnhancement: 50,
      stereoWidth: 80,
      smoothFade: true,
    });

    expect(createdFilters).toHaveLength(11);
    expect(createdFilters[0].type).toBe('lowshelf');
    expect(createdFilters[9].type).toBe('highshelf');
    expect(createdFilters[0].gain.value).toBe(6);
    expect(createdFilters[1].gain.value).toBe(5);
    expect(createdFilters[10].gain.value).toBeCloseTo(3.5, 1);
    expect(compressor.threshold.value).toBe(-18);
    expect(compressor.ratio.value).toBe(4);

    // 关闭总开关后断开 DSP 子链，inputGain 重新直连 fadeGain
    const [inputGain, fadeGain] = createdGains;
    inputGain.connect.mockClear();
    inputGain.disconnect.mockClear();
    engine.applyConfig({ ...engine.getConfig(), enabled: false });
    expect(inputGain.disconnect).toHaveBeenCalledTimes(1);
    expect(inputGain.connect).toHaveBeenCalledWith(fadeGain);

    // 采样归一化频谱（0..1）
    const bars = engine.sampleSpectrum();
    expect(bars).toHaveLength(SPECTRUM_BAR_COUNT);
    expect(bars.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(bars.some((v) => v > 0)).toBe(true);
  });

  it('支持平滑淡出后执行暂停动作，关闭淡入淡出时立即执行', () => {
    vi.useFakeTimers();
    try {
      const engine = new AudioEffectsEngine({ smoothFade: true });
      const { ctx } = createMockAudioContext();
      engine.registerContext(ctx);

      const onPause = vi.fn();
      engine.fadeOutAndRun(onPause);
      expect(onPause).not.toHaveBeenCalled();

      vi.advanceTimersByTime(180);
      expect(onPause).toHaveBeenCalledTimes(1);

      engine.applyConfig({ ...engine.getConfig(), smoothFade: false });
      const onImmediatePause = vi.fn();
      engine.fadeOutAndRun(onImmediatePause);
      expect(onImmediatePause).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('立体声场 Mid/Side 矩阵无节点泄漏、首帧零串扰且满足恒定响度', () => {
    const engine = new AudioEffectsEngine({ ...createDefaultAudioEffectsConfig(), enabled: true });
    const { ctx, createdGains } = createMockAudioContext();

    engine.registerContext(ctx);
    // 1 个 inputGain + 1 个 fadeGain + 4 个立体声矩阵 Gain = 6 个 GainNode
    expect(createdGains).toHaveLength(6);
    const [, , leftDirect, rightDirect, leftToRight, rightToLeft] = createdGains;
    expect(leftDirect.gain.value).toBe(1);
    expect(rightDirect.gain.value).toBe(1);
    expect(leftToRight.gain.value).toBe(0);
    expect(rightToLeft.gain.value).toBe(0);

    // stereoWidth=0 -> 纯单声道（0.5L + 0.5R，总增益恒为 1.0）
    engine.applyConfig({ ...engine.getConfig(), enabled: true, stereoWidth: 0 });
    expect(leftDirect.gain.value).toBeCloseTo(0.5, 4);
    expect(rightDirect.gain.value).toBeCloseTo(0.5, 4);
    expect(leftToRight.gain.value).toBeCloseTo(0.5, 4);
    expect(rightToLeft.gain.value).toBeCloseTo(0.5, 4);

    // stereoWidth=100 -> 宽声场（1.3L - 0.3R）
    engine.applyConfig({ ...engine.getConfig(), enabled: true, stereoWidth: 100 });
    expect(leftDirect.gain.value).toBeCloseTo(1.3, 4);
    expect(leftToRight.gain.value).toBeCloseTo(-0.3, 4);
  });

  it('淡出期间立刻调用 fadeIn 会取消挂起的暂停回调并唤醒 suspended 上下文', () => {
    vi.useFakeTimers();
    try {
      const engine = new AudioEffectsEngine({ smoothFade: true });
      const { ctx, resume } = createMockAudioContext({ state: 'suspended' });
      engine.registerContext(ctx);

      const onPause = vi.fn();
      engine.fadeOutAndRun(onPause);
      vi.advanceTimersByTime(60);
      engine.fadeIn();
      expect(resume).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(200);
      expect(onPause).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('多 AudioContext 共存时静音上下文不会遮蔽活跃音频流的频谱采样', () => {
    const engine = new AudioEffectsEngine(createDefaultAudioEffectsConfig());
    const silent = createMockAudioContext({ silent: true });
    const active = createMockAudioContext({ silent: false });

    engine.registerContext(silent.ctx);
    engine.registerContext(active.ctx);

    const bars = engine.sampleSpectrum();
    expect(bars).toHaveLength(SPECTRUM_BAR_COUNT);
    expect(bars.some((v) => v > 0)).toBe(true);
  });

  it('SpectrumReporter 按需启停定时器且暂停归零时不空跑 FFT 采样', () => {
    vi.useFakeTimers();
    try {
      let playing = true;
      const sample = vi.fn(() => new Array<number>(SPECTRUM_BAR_COUNT).fill(0.5));
      const report = vi.fn();
      const reporter = new SpectrumReporter({
        initialActive: false,
        isPlaying: () => playing,
        sample,
        report,
        intervalMs: 50,
      });

      // 未激活时调用 start 不应启动任何定时器
      reporter.start();
      vi.advanceTimersByTime(200);
      expect(sample).not.toHaveBeenCalled();
      expect(report).not.toHaveBeenCalled();

      // 激活后正常按间隔采样上报
      reporter.setActive(true);
      vi.advanceTimersByTime(55);
      expect(sample).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledTimes(1);

      // 暂停后仅补发一次全零帧且不再调用 sample()
      playing = false;
      vi.advanceTimersByTime(150);
      expect(sample).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledTimes(2);
      expect(report.mock.calls[1][0].every((v: number) => v === 0)).toBe(true);

      // 关闭激活后彻底停表，即便恢复播放也不再唤醒采样
      playing = true;
      reporter.setActive(false);
      vi.advanceTimersByTime(200);
      expect(sample).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('AudioContext 关闭触发 statechange 后自动释放强引用链，避免上下文泄漏', () => {
    const engine = new AudioEffectsEngine(createDefaultAudioEffectsConfig());
    const { ctx, emitClosed } = createMockAudioContext();

    engine.registerContext(ctx);
    expect(engine.getActiveChainCount()).toBe(1);

    emitClosed();
    expect(engine.getActiveChainCount()).toBe(0);
  });

  it('AudioNode.prototype.disconnect(ctx.destination) 对称重定向至 inputGain 且不抛 InvalidAccessError', () => {
    const origAudioNode = globalThis.AudioNode;
    const rawConnect = vi.fn(function (this: unknown, dst: unknown) {
      return dst;
    });
    const rawDisconnect = vi.fn(function (this: { connectedTo?: unknown }, dst?: unknown) {
      if (dst && dst !== this.connectedTo) {
        const err = new Error('not connected');
        err.name = 'InvalidAccessError';
        throw err;
      }
    });

    class FakeAudioNode {
      context: AudioContext;
      connectedTo: unknown = null;
      constructor(context: AudioContext) {
        this.context = context;
      }
      connect(dst: unknown) {
        this.connectedTo = dst;
        return rawConnect.call(this, dst);
      }
      disconnect(dst?: unknown) {
        return rawDisconnect.call(this, dst);
      }
    }

    Object.defineProperty(globalThis, 'AudioNode', {
      configurable: true,
      value: FakeAudioNode,
    });

    try {
      const engine = new AudioEffectsEngine(createDefaultAudioEffectsConfig());
      engine.installNodeHook();

      const { ctx, createdGains } = createMockAudioContext();
      const sourceNode = new FakeAudioNode(ctx);

      // 宿主连接至 destination，被重定向到 inputGain
      sourceNode.connect(ctx.destination);
      expect(createdGains).toHaveLength(2);
      const [inputGain] = createdGains;
      expect(rawConnect).toHaveBeenCalledWith(inputGain);

      // 宿主断开 destination，被对称重定向至 inputGain，不应抛出 InvalidAccessError
      sourceNode.connectedTo = inputGain;
      expect(() => sourceNode.disconnect(ctx.destination)).not.toThrow();
      expect(rawDisconnect).toHaveBeenCalledWith(inputGain);
    } finally {
      Object.defineProperty(globalThis, 'AudioNode', {
        configurable: true,
        value: origAudioNode,
      });
    }
  });

  it('内置 8 个小白快捷音效场景合法且 applyQuickSoundScene 保留 smoothFade', () => {
    expect(QUICK_SOUND_SCENES).toHaveLength(8);
    expect(REVERB_ROOMS).toHaveLength(4);
    for (const scene of QUICK_SOUND_SCENES) {
      expect(scene.config.bands).toHaveLength(10);
      for (const db of scene.config.bands) {
        expect(db).toBeGreaterThanOrEqual(EQ_MIN_GAIN_DB);
        expect(db).toBeLessThanOrEqual(EQ_MAX_GAIN_DB);
      }
    }

    const base = { ...createDefaultAudioEffectsConfig(), smoothFade: false };
    const applied = applyQuickSoundScene(base, 'livehouse');
    expect(applied.enabled).toBe(true);
    expect(applied.smoothFade).toBe(false);
    expect(applied.scene).toBe('livehouse');
    expect(applied.reverbRoom).toBe('livehouse');
    expect(applied.reverbAmount).toBe(36);
    expect(hasActiveMagicEffects(applied)).toBe(true);
  });

  it('computeAutoHeadroomGain 与压缩器按需旁路防止多级增益叠加削波与低频压缩失真', () => {
    const base = createDefaultAudioEffectsConfig();
    expect(computeAutoHeadroomGain(base)).toBe(1);
    expect(computeAutoHeadroomGain({ ...base, enabled: true })).toBe(1);

    const bassConfig = applyQuickSoundScene(base, 'subwoofer');
    const headroomGain = computeAutoHeadroomGain(bassConfig);
    expect(headroomGain).toBeGreaterThan(0.2);
    expect(headroomGain).toBeLessThan(0.6);

    const { ctx, createdGains, compressor } = createMockAudioContext();
    const engine = new AudioEffectsEngine(bassConfig);
    engine.registerContext(ctx);
    const [inputGain, fadeGain] = createdGains;
    expect(inputGain.gain.value).toBeCloseTo(headroomGain, 4);
    // 关闭响度均衡时，压缩器完全旁路（不接入信号链，杜绝快压缩低频互调失真）
    expect(compressor.connect).not.toHaveBeenCalled();

    // 开启响度均衡后，压缩器正常接入且前级预留充足补偿余量
    const normGain = computeAutoHeadroomGain({ ...bassConfig, loudnessNormalization: true });
    expect(normGain).toBeLessThan(headroomGain * 0.5);
    engine.applyConfig({ ...bassConfig, loudnessNormalization: true });
    expect(compressor.connect).toHaveBeenCalledWith(fadeGain);
    expect(compressor.threshold.value).toBe(-18);
    expect(compressor.ratio.value).toBe(4);

    // 按住听原声与关闭音效均立即恢复 inputGain=1 无损直通
    engine.setBypassPreview(true);
    expect(inputGain.gain.value).toBe(1);
    engine.setBypassPreview(false);
    expect(inputGain.gain.value).toBeCloseTo(normGain, 4);
    engine.applyConfig({ ...bassConfig, enabled: false });
    expect(inputGain.gain.value).toBe(1);
  });

  it('getTubeWarmthCurve 保持奇数采样零偏置且小信号斜率严格不超过 1:1', () => {
    expect(getTubeWarmthCurve(0)).toBeNull();
    const curve = getTubeWarmthCurve(65);
    expect(curve).not.toBeNull();
    expect(curve).toHaveLength(1025);
    expect(curve![512]).toBe(0);
    for (let i = 0; i < curve!.length; i++) {
      const x = (i * 2) / (curve!.length - 1) - 1;
      expect(Math.abs(curve![i])).toBeLessThanOrEqual(Math.abs(x) + 1e-6);
    }
  });

  it('规范化与等值判断正确处理空间混响、胆机暖声、3D 环绕与 K 歌消人声字段', () => {
    const sanitized = sanitizeAudioEffectsConfig({
      scene: 'invalid-scene' as never,
      reverbRoom: 'bad-room' as never,
      reverbAmount: 180,
      tubeWarmth: -20,
      surround3d: true,
      vocalRemover: true,
    });

    expect(sanitized.scene).toBe('none');
    expect(sanitized.reverbRoom).toBe('off');
    expect(sanitized.reverbAmount).toBe(100);
    expect(sanitized.tubeWarmth).toBe(0);
    expect(sanitized.surround3d).toBe(true);
    expect(sanitized.vocalRemover).toBe(true);

    const cloned = sanitizeAudioEffectsConfig(sanitized);
    expect(areAudioEffectsEqual(sanitized, cloned)).toBe(true);
    expect(areAudioEffectsEqual(sanitized, { ...cloned, tubeWarmth: 25 })).toBe(false);
  });

  it('扩展声学节点按需懒创建、拖动混响强度不重建脉冲缓冲且关闭时停止 3D LFO', () => {
    const engine = new AudioEffectsEngine(createDefaultAudioEffectsConfig());
    const {
      ctx,
      createdShapers,
      createdConvolvers,
      createdPanners,
      createdOscillators,
    } = createMockAudioContext();

    engine.registerContext(ctx);
    // 默认未启用音效不创建任何扩展声学节点
    expect(createdShapers).toHaveLength(0);
    expect(createdConvolvers).toHaveLength(0);
    expect(createdPanners).toHaveLength(0);

    // 切换到 3D 环绕场景后懒创建混响/声像与 LFO 节点（未开启暖声时 shaper.curve 保持 null 直通）
    const surroundConfig = applyQuickSoundScene(engine.getConfig(), 'surround3d');
    engine.applyConfig(surroundConfig);
    expect(createdShapers).toHaveLength(1);
    expect(createdShapers[0].curve).toBeNull();
    expect(createdConvolvers).toHaveLength(1);
    expect(createdConvolvers[0].setBufferSpy).toHaveBeenCalledTimes(1);
    expect(createdPanners).toHaveLength(1);
    expect(createdOscillators).toHaveLength(1);
    expect(createdOscillators[0].start).toHaveBeenCalledTimes(1);

    // 仅调整同一房间的混响强度，不应重复设置 convolver.buffer（避免爆音）
    engine.applyConfig({ ...surroundConfig, reverbAmount: 65 });
    expect(createdConvolvers[0].setBufferSpy).toHaveBeenCalledTimes(1);

    // 切换到黑胶暖声场景后生成软饱和曲线并停止 3D LFO
    engine.applyConfig(applyQuickSoundScene(engine.getConfig(), 'vinyl'));
    expect(createdShapers[0].curve).not.toBeNull();
    expect(createdOscillators[0].stop).toHaveBeenCalledTimes(1);

    // 切回纯原声预设后断开扩展子链
    engine.applyConfig({
      ...createDefaultAudioEffectsConfig(),
      enabled: true,
      preset: 'flat',
    });
    expect(createdOscillators[0].stop).toHaveBeenCalledTimes(1);
  });

  it('开启 K 歌消人声时切换 Mid/Side 矩阵至反相抵消系数', () => {
    const engine = new AudioEffectsEngine(createDefaultAudioEffectsConfig());
    const { ctx, createdGains } = createMockAudioContext();
    engine.registerContext(ctx);

    engine.applyConfig(applyQuickSoundScene(engine.getConfig(), 'karaoke'));
    const [, , leftDirect, rightDirect, leftToRight, rightToLeft] = createdGains;
    expect(leftDirect.gain.value).toBeCloseTo(VOCAL_REMOVER_MATRIX_GAIN, 4);
    expect(rightDirect.gain.value).toBeCloseTo(VOCAL_REMOVER_MATRIX_GAIN, 4);
    expect(leftToRight.gain.value).toBeCloseTo(-VOCAL_REMOVER_MATRIX_GAIN, 4);
    expect(rightToLeft.gain.value).toBeCloseTo(-VOCAL_REMOVER_MATRIX_GAIN, 4);
  });

  it('setBypassPreview 支持瞬时 A/B 原声对比直通且不修改持久化配置', () => {
    const initial = applyQuickSoundScene(createDefaultAudioEffectsConfig(), 'subwoofer');
    const engine = new AudioEffectsEngine(initial);
    const { ctx, createdGains } = createMockAudioContext();
    engine.registerContext(ctx);

    const [inputGain, fadeGain] = createdGains;
    inputGain.connect.mockClear();
    inputGain.disconnect.mockClear();

    // 按住听原声：临时旁路 DSP 直连 fadeGain，配置对象本身保持不变
    engine.setBypassPreview(true);
    expect(engine.isBypassPreview()).toBe(true);
    expect(engine.getConfig().enabled).toBe(true);
    expect(engine.getConfig().scene).toBe('subwoofer');
    expect(inputGain.disconnect).toHaveBeenCalledTimes(1);
    expect(inputGain.connect).toHaveBeenCalledWith(fadeGain);

    // 松手恢复音效：重新接回 DSP 子链
    inputGain.connect.mockClear();
    engine.setBypassPreview(false);
    expect(engine.isBypassPreview()).toBe(false);
    expect(inputGain.connect).toHaveBeenCalled();

    // 对比期间切换其他配置自动复位旁路态
    engine.setBypassPreview(true);
    engine.applyConfig(applyQuickSoundScene(engine.getConfig(), 'crystalHifi'));
    expect(engine.isBypassPreview()).toBe(false);
  });
});
