import type { AudioEffectsConfig, ReverbRoomId } from '../shared/audioEffects';
import type { RawConnectFn } from './audioGraph';

type ActiveReverbRoomId = Exclude<ReverbRoomId, 'off'>;

interface RoomAcousticProfile {
  durationSec: number;
  decay: number;
  preDelaySec: number;
  dampFactor: number;
}

const ROOM_ACOUSTIC_PROFILES: Record<ActiveReverbRoomId, RoomAcousticProfile> = {
  studio: { durationSec: 0.85, decay: 3.2, preDelaySec: 0.008, dampFactor: 0.35 },
  livehouse: { durationSec: 1.65, decay: 2.4, preDelaySec: 0.018, dampFactor: 0.28 },
  concert: { durationSec: 2.5, decay: 2.0, preDelaySec: 0.028, dampFactor: 0.22 },
};

const TUBE_CURVE_SAMPLES = 1025;
const TUBE_WARMTH_QUANTIZATION = 5;
const MAX_REVERB_MIX = 0.42;
const SURROUND_LFO_HZ = 0.14;
const SURROUND_PAN_DEPTH = 0.68;
const REVERB_HIGHPASS_HZ = 180;
const REVERB_FADE_IN_SEC = 0.008;

const impulseCache = new WeakMap<AudioContext, Map<ActiveReverbRoomId, AudioBuffer>>();
const tubeCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

export interface MagicDspStage {
  entry: AudioNode;
  exit: AudioNode;
  shaper: WaveShaperNode | null;
  reverbConvolver: ConvolverNode | null;
  reverbDryGain: GainNode | null;
  reverbWetGain: GainNode | null;
  panner: StereoPannerNode | null;
  lfoOsc: OscillatorNode | null;
  lfoDepth: GainNode | null;
  activeRoom: ReverbRoomId;
  lastTubeBucket: number;
  lfoRunning: boolean;
}

function connectInternal(
  origConnect: RawConnectFn | null,
  src: AudioNode,
  dst: AudioNode | AudioParam,
): void {
  const fn = origConnect ?? (src.connect as unknown as RawConnectFn);
  fn.call(src, dst);
}

function setParamSmooth(param: AudioParam | undefined, value: number, now: number): void {
  if (!param) return;
  try {
    param.setTargetAtTime(value, now, 0.02);
  } catch {
    param.value = value;
  }
}

/**
 * 确定性伪随机数生成器（xorshift32），确保相同房间产生一致且无高频毛刺的脉冲响应
 */
function createXorShift(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff) * 2 - 1;
  };
}

/**
 * 为指定 AudioContext 与房间类型懒生成并缓存立体声脉冲响应缓冲
 */
export function getOrCreateRoomImpulse(
  ctx: AudioContext,
  room: ActiveReverbRoomId,
): AudioBuffer | null {
  if (typeof ctx.createBuffer !== 'function') return null;

  let ctxCache = impulseCache.get(ctx);
  if (!ctxCache) {
    ctxCache = new Map();
    impulseCache.set(ctx, ctxCache);
  }
  const cached = ctxCache.get(room);
  if (cached) return cached;

  const profile = ROOM_ACOUSTIC_PROFILES[room];
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * profile.durationSec));
  const preDelaySamples = Math.min(length - 1, Math.floor(sampleRate * profile.preDelaySec));
  const fadeInSamples = Math.max(1, Math.floor(sampleRate * REVERB_FADE_IN_SEC));
  const hpAlpha = Math.exp((-2 * Math.PI * REVERB_HIGHPASS_HZ) / sampleRate);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const nextRand = createXorShift(room === 'studio' ? 0x51a7 : room === 'livehouse' ? 0x91e3 : 0xc3b5);

  for (let ch = 0; ch < 2; ch++) {
    const channelData = buffer.getChannelData(ch);
    let lowpassState = 0;
    let prevLowpass = 0;
    let hpState = 0;
    let sumSq = 0;

    for (let i = 0; i < length; i++) {
      if (i < preDelaySamples) {
        channelData[i] = 0;
        continue;
      }
      const wetIdx = i - preDelaySamples;
      const progress = wetIdx / Math.max(1, length - preDelaySamples);
      const envelope = Math.pow(1 - progress, profile.decay);
      const fadeGain = wetIdx < fadeInSamples ? (wetIdx + 1) / fadeInSamples : 1;
      const white = nextRand();
      // 单极点低通衰减高频反射 + 180Hz 高通切除低频混响堆积，保证通透不轰头
      lowpassState = lowpassState * (1 - profile.dampFactor) + white * profile.dampFactor;
      const hpSample = hpAlpha * (hpState + lowpassState - prevLowpass);
      hpState = hpSample;
      prevLowpass = lowpassState;
      const sample = hpSample * envelope * fadeGain;
      channelData[i] = sample;
      sumSq += sample * sample;
    }

    const rms = Math.sqrt(sumSq / Math.max(1, length - preDelaySamples));
    const normFactor = rms > 1e-6 ? 0.14 / rms : 1;
    for (let i = preDelaySamples; i < length; i++) {
      channelData[i] *= normFactor;
    }
  }

  ctxCache.set(room, buffer);
  return buffer;
}

/**
 * 获取电子管（胆机）偶次/软饱和波形曲线；0% 返回 null 直通
 */
export function getTubeWarmthCurve(warmthPercent: number): Float32Array<ArrayBuffer> | null {
  const clamped = Math.max(0, Math.min(100, Math.round(warmthPercent)));
  if (clamped <= 0) return null;

  const bucket = Math.max(
    TUBE_WARMTH_QUANTIZATION,
    Math.round(clamped / TUBE_WARMTH_QUANTIZATION) * TUBE_WARMTH_QUANTIZATION,
  );
  const cached = tubeCurveCache.get(bucket);
  if (cached) return cached;

  const curve = new Float32Array(new ArrayBuffer(TUBE_CURVE_SAMPLES * Float32Array.BYTES_PER_ELEMENT));
  // 严格保持 x=0 处 1:1 单位增益斜率与奇数采样零偏置，仅对高电平峰值柔和压圆，杜绝小信号暴涨推爆后级
  const drive = 1 + (bucket / 100) * 1.15;

  for (let i = 0; i < TUBE_CURVE_SAMPLES; i++) {
    const x = (i * 2) / (TUBE_CURVE_SAMPLES - 1) - 1;
    curve[i] = Math.tanh(x * drive) / drive;
  }

  tubeCurveCache.set(bucket, curve);
  return curve;
}

/**
 * 按需构建可扩展声学级联子链（胆机暖声 WaveShaper -> 空间混响 Convolver -> 3D 环绕 StereoPanner）
 */
export function createMagicDspStage(
  ctx: AudioContext,
  internalNodes: WeakSet<AudioNode>,
  origConnect: RawConnectFn | null,
): MagicDspStage {
  const entryGain = ctx.createGain();
  const exitGain = ctx.createGain();
  entryGain.gain.value = 1;
  exitGain.gain.value = 1;
  internalNodes.add(entryGain);
  internalNodes.add(exitGain);

  let cursor: AudioNode = entryGain;

  let shaper: WaveShaperNode | null = null;
  if (typeof ctx.createWaveShaper === 'function') {
    shaper = ctx.createWaveShaper();
    shaper.curve = null;
    try {
      shaper.oversample = '4x';
    } catch {
      shaper.oversample = '2x';
    }
    internalNodes.add(shaper);
    connectInternal(origConnect, cursor, shaper);
    cursor = shaper;
  }

  let reverbConvolver: ConvolverNode | null = null;
  let reverbDryGain: GainNode | null = null;
  let reverbWetGain: GainNode | null = null;
  if (typeof ctx.createConvolver === 'function') {
    reverbConvolver = ctx.createConvolver();
    try {
      reverbConvolver.normalize = true;
    } catch {
      // 部分测试或精简上下文未实现 normalize 属性
    }
    reverbDryGain = ctx.createGain();
    reverbWetGain = ctx.createGain();
    const reverbSum = ctx.createGain();
    reverbDryGain.gain.value = 1;
    reverbWetGain.gain.value = 0;
    reverbSum.gain.value = 1;
    internalNodes.add(reverbConvolver);
    internalNodes.add(reverbDryGain);
    internalNodes.add(reverbWetGain);
    internalNodes.add(reverbSum);

    connectInternal(origConnect, cursor, reverbDryGain);
    connectInternal(origConnect, reverbDryGain, reverbSum);
    connectInternal(origConnect, cursor, reverbConvolver);
    connectInternal(origConnect, reverbConvolver, reverbWetGain);
    connectInternal(origConnect, reverbWetGain, reverbSum);
    cursor = reverbSum;
  }

  let panner: StereoPannerNode | null = null;
  if (typeof ctx.createStereoPanner === 'function') {
    panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    internalNodes.add(panner);
    connectInternal(origConnect, cursor, panner);
    cursor = panner;
  }

  connectInternal(origConnect, cursor, exitGain);

  return {
    entry: entryGain,
    exit: exitGain,
    shaper,
    reverbConvolver,
    reverbDryGain,
    reverbWetGain,
    panner,
    lfoOsc: null,
    lfoDepth: null,
    activeRoom: 'off',
    lastTubeBucket: 0,
    lfoRunning: false,
  };
}

/**
 * 停止并释放 3D 环绕 LFO 振荡器，避免未开启或断开时在音频线程空跑
 */
export function stopMagicDspLfo(stage: MagicDspStage | null): void {
  if (!stage) return;
  const now = 0;
  if (stage.lfoDepth) {
    try {
      stage.lfoDepth.gain.setValueAtTime(0, now);
      stage.lfoDepth.disconnect();
    } catch {
      // 忽略已断开节点
    }
    stage.lfoDepth = null;
  }
  if (stage.lfoOsc) {
    try {
      if (stage.lfoRunning && typeof stage.lfoOsc.stop === 'function') {
        stage.lfoOsc.stop();
      }
      stage.lfoOsc.disconnect();
    } catch {
      // 忽略重复 stop 或不支持 stop 的上下文
    }
    stage.lfoOsc = null;
  }
  stage.lfoRunning = false;
  if (stage.panner) {
    try {
      stage.panner.pan.setValueAtTime(0, now);
    } catch {
      stage.panner.pan.value = 0;
    }
  }
}

/**
 * 同步扩展声学参数到 MagicDspStage（混响切换仅在房间变化时替换 buffer，防止滑块拖动爆音）
 */
export function syncMagicDspParameters(
  ctx: AudioContext,
  stage: MagicDspStage,
  config: AudioEffectsConfig,
  internalNodes: WeakSet<AudioNode>,
  origConnect: RawConnectFn | null,
): void {
  const now = ctx.currentTime || 0;

  // 1. 胆机暖声曲线
  if (stage.shaper) {
    const clampedWarmth = Math.max(0, Math.min(100, Math.round(config.tubeWarmth)));
    const bucket = clampedWarmth <= 0
      ? 0
      : Math.max(
          TUBE_WARMTH_QUANTIZATION,
          Math.round(clampedWarmth / TUBE_WARMTH_QUANTIZATION) * TUBE_WARMTH_QUANTIZATION,
        );
    if (bucket !== stage.lastTubeBucket) {
      stage.lastTubeBucket = bucket;
      stage.shaper.curve = bucket === 0 ? null : getTubeWarmthCurve(bucket);
    }
  }

  // 2. 空间混响（仅当房间类型改变时才换 buffer）
  if (stage.reverbConvolver && stage.reverbDryGain && stage.reverbWetGain) {
    const activeRoom = config.reverbRoom !== 'off' && config.reverbAmount > 0
      ? config.reverbRoom
      : 'off';

    if (config.reverbRoom !== stage.activeRoom) {
      stage.activeRoom = config.reverbRoom;
      stage.reverbConvolver.buffer =
        config.reverbRoom === 'off' ? null : getOrCreateRoomImpulse(ctx, config.reverbRoom);
    }

    if (activeRoom === 'off') {
      setParamSmooth(stage.reverbDryGain.gain, 1, now);
      setParamSmooth(stage.reverbWetGain.gain, 0, now);
    } else {
      const mix = (Math.max(0, Math.min(100, config.reverbAmount)) / 100) * MAX_REVERB_MIX;
      const dry = 1 - mix * 0.35;
      const wet = mix * 0.72;
      setParamSmooth(stage.reverbDryGain.gain, dry, now);
      setParamSmooth(stage.reverbWetGain.gain, wet, now);
    }
  }

  // 3. 3D 环绕动态声像（仅开启时启动 LFO，关闭即销毁）
  if (stage.panner) {
    if (config.surround3d) {
      if (!stage.lfoOsc && typeof ctx.createOscillator === 'function') {
        const osc = ctx.createOscillator();
        const depth = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = SURROUND_LFO_HZ;
        depth.gain.value = SURROUND_PAN_DEPTH;
        internalNodes.add(osc);
        internalNodes.add(depth);
        connectInternal(origConnect, osc, depth);
        connectInternal(origConnect, depth, stage.panner.pan);
        if (typeof osc.start === 'function') {
          osc.start();
        }
        stage.lfoOsc = osc;
        stage.lfoDepth = depth;
        stage.lfoRunning = true;
      } else if (stage.lfoDepth) {
        setParamSmooth(stage.lfoDepth.gain, SURROUND_PAN_DEPTH, now);
      }
    } else {
      stopMagicDspLfo(stage);
    }
  }
}
