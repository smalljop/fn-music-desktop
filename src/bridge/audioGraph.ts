import {
  EQ_BAND_FREQUENCIES,
  VOCAL_REMOVER_MATRIX_GAIN,
  computeAutoHeadroomGain,
  hasActiveMagicEffects,
  type AudioEffectsConfig,
} from '../shared/audioEffects';
import {
  createMagicDspStage,
  stopMagicDspLfo,
  syncMagicDspParameters,
  type MagicDspStage,
} from './audioMagicDsp';

export interface DspSubChain {
  entry: AudioNode;
  eqFilters: BiquadFilterNode[];
  vocalFilter: BiquadFilterNode;
  stereoMerger: ChannelMergerNode;
  stereoLeftDirect: GainNode;
  stereoRightDirect: GainNode;
  stereoLeftToRight: GainNode;
  stereoRightToLeft: GainNode;
  magic: MagicDspStage | null;
  magicConnected: boolean;
  compressor: DynamicsCompressorNode;
  compressorConnected: boolean;
}

export interface AudioContextChain {
  ctx: AudioContext;
  inputGain: GainNode;
  fadeGain: GainNode;
  analyser: AnalyserNode;
  freqBuffer: Uint8Array<ArrayBuffer>;
  dsp: DspSubChain | null;
  dspConnected: boolean;
}

export type RawConnectFn = (
  this: AudioNode,
  destination: AudioNode | AudioParam,
  outputIndex?: number,
  inputIndex?: number,
) => AudioNode | void;

/**
 * 统一透传 AudioNode.connect 参数（绕过 Hook 或直接调用原生 connect），消除重复的参数分支
 */
export function connectRaw(
  origConnect: RawConnectFn | null,
  src: AudioNode,
  dst: AudioNode | AudioParam,
  outIdx?: number,
  inIdx?: number,
): AudioNode | void {
  const fn = origConnect ?? (src.connect as unknown as RawConnectFn);
  if (typeof outIdx === 'number' && typeof inIdx === 'number') {
    return fn.call(src, dst, outIdx, inIdx);
  }
  if (typeof outIdx === 'number') {
    return fn.call(src, dst, outIdx);
  }
  return fn.call(src, dst);
}

function setParamSmooth(param: AudioParam, value: number, now: number): void {
  try {
    param.setTargetAtTime(value, now, 0.02);
  } catch {
    param.value = value;
  }
}

function createDspSubChain(
  ctx: AudioContext,
  internalNodes: WeakSet<AudioNode>,
  origConnect: RawConnectFn | null,
): DspSubChain {
  const wire = (src: AudioNode, dst: AudioNode, outIdx?: number, inIdx?: number) =>
    connectRaw(origConnect, src, dst, outIdx, inIdx);

  const eqFilters: BiquadFilterNode[] = EQ_BAND_FREQUENCIES.map((freq, idx) => {
    const filter = ctx.createBiquadFilter();
    filter.type =
      idx === 0
        ? 'lowshelf'
        : idx === EQ_BAND_FREQUENCIES.length - 1
          ? 'highshelf'
          : 'peaking';
    filter.frequency.value = freq;
    filter.Q.value = 1.4;
    filter.gain.value = 0;
    internalNodes.add(filter);
    return filter;
  });

  const vocalFilter = ctx.createBiquadFilter();
  vocalFilter.type = 'peaking';
  vocalFilter.frequency.value = 2800;
  vocalFilter.Q.value = 1.1;
  vocalFilter.gain.value = 0;
  internalNodes.add(vocalFilter);

  // 立体声场扩展（恒定响度 Mid/Side 2x2 矩阵：L' = d*L + c*R, R' = d*R + c*L）
  const stereoSplitter = ctx.createChannelSplitter(2);
  const stereoMerger = ctx.createChannelMerger(2);
  const stereoLeftDirect = ctx.createGain();
  const stereoRightDirect = ctx.createGain();
  const stereoLeftToRight = ctx.createGain();
  const stereoRightToLeft = ctx.createGain();
  for (const node of [
    stereoSplitter,
    stereoMerger,
    stereoLeftDirect,
    stereoRightDirect,
    stereoLeftToRight,
    stereoRightToLeft,
  ]) {
    internalNodes.add(node);
  }
  // 立即初始化为原声直通（direct=1, cross=0），杜绝首帧串扰爆音
  stereoLeftDirect.gain.value = 1;
  stereoRightDirect.gain.value = 1;
  stereoLeftToRight.gain.value = 0;
  stereoRightToLeft.gain.value = 0;

  const compressor = ctx.createDynamicsCompressor();
  // 立即脱离 Web Audio 默认激进阈值（-24dB / 12:1），避免接入瞬间冲刷听感
  compressor.threshold.value = -18;
  compressor.knee.value = 24;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.2;
  internalNodes.add(compressor);

  let cursor: AudioNode = eqFilters[0];
  for (let i = 1; i < eqFilters.length; i++) {
    wire(cursor, eqFilters[i]);
    cursor = eqFilters[i];
  }
  wire(cursor, vocalFilter);
  wire(vocalFilter, stereoSplitter);
  wire(stereoSplitter, stereoLeftDirect, 0, 0);
  wire(stereoLeftDirect, stereoMerger, 0, 0);
  wire(stereoSplitter, stereoRightDirect, 1, 0);
  wire(stereoRightDirect, stereoMerger, 0, 1);
  wire(stereoSplitter, stereoLeftToRight, 0, 0);
  wire(stereoLeftToRight, stereoMerger, 0, 1);
  wire(stereoSplitter, stereoRightToLeft, 1, 0);
  wire(stereoRightToLeft, stereoMerger, 0, 0);

  return {
    entry: eqFilters[0],
    eqFilters,
    vocalFilter,
    stereoMerger,
    stereoLeftDirect,
    stereoRightDirect,
    stereoLeftToRight,
    stereoRightToLeft,
    magic: null,
    magicConnected: false,
    compressor,
    compressorConnected: false,
  };
}

/**
 * 为指定 AudioContext 构建基础直通管线（inputGain -> fadeGain -> analyser -> destination）；
 * 仅在音效启用时懒创建并串联 10 段 EQ + 人声增强 + 立体声场 + 响度均衡 DSP 子链，关闭态零 DSP 开销。
 */
export function buildAudioContextChain(
  ctx: AudioContext,
  internalNodes: WeakSet<AudioNode>,
  origConnect: RawConnectFn | null,
): AudioContextChain | null {
  if (ctx.state === 'closed') return null;

  const wire = (src: AudioNode, dst: AudioNode) => connectRaw(origConnect, src, dst);

  const inputGain = ctx.createGain();
  const fadeGain = ctx.createGain();
  fadeGain.gain.value = 1;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.55;
  analyser.minDecibels = -82;
  analyser.maxDecibels = -18;
  const freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

  internalNodes.add(inputGain);
  internalNodes.add(fadeGain);
  internalNodes.add(analyser);

  wire(inputGain, fadeGain);
  wire(fadeGain, analyser);
  wire(analyser, ctx.destination);

  return {
    ctx,
    inputGain,
    fadeGain,
    analyser,
    freqBuffer,
    dsp: null,
    dspConnected: false,
  };
}

function rewireDspTail(
  chain: AudioContextChain,
  needMagic: boolean,
  needCompressor: boolean,
  wire: (src: AudioNode, dst: AudioNode) => void,
): void {
  const { dsp } = chain;
  if (!dsp) return;

  try {
    dsp.stereoMerger.disconnect();
  } catch {
    // 忽略未连接状态
  }
  if (dsp.magic) {
    try {
      dsp.magic.exit.disconnect();
    } catch {
      // 忽略未连接状态
    }
  }
  try {
    dsp.compressor.disconnect();
  } catch {
    // 忽略未连接状态
  }

  let tail: AudioNode = dsp.stereoMerger;
  if (needMagic && dsp.magic) {
    wire(tail, dsp.magic.entry);
    tail = dsp.magic.exit;
  }
  if (needCompressor) {
    wire(tail, dsp.compressor);
    tail = dsp.compressor;
  }
  wire(tail, chain.fadeGain);

  dsp.magicConnected = needMagic;
  dsp.compressorConnected = needCompressor;
}

/**
 * 将最新音效配置应用至指定 AudioContext 音效链（按 enabled 动态切换直通链 / DSP 子链）
 */
export function syncAudioChainParameters(
  chain: AudioContextChain,
  config: AudioEffectsConfig,
  internalNodes: WeakSet<AudioNode>,
  origConnect: RawConnectFn | null,
): void {
  const wire = (src: AudioNode, dst: AudioNode) => connectRaw(origConnect, src, dst);

  if (!config.enabled) {
    setParamSmooth(chain.inputGain.gain, 1, chain.ctx.currentTime || 0);
    if (chain.dsp?.magic) {
      stopMagicDspLfo(chain.dsp.magic);
    }
    if (chain.dspConnected) {
      chain.inputGain.disconnect();
      if (chain.dsp) {
        try {
          chain.dsp.stereoMerger.disconnect();
          chain.dsp.magic?.exit.disconnect();
          chain.dsp.compressor.disconnect();
        } catch {
          // 忽略未连接状态
        }
        chain.dsp.magicConnected = false;
        chain.dsp.compressorConnected = false;
      }
      wire(chain.inputGain, chain.fadeGain);
      chain.dspConnected = false;
    }
    return;
  }

  if (!chain.dsp) {
    chain.dsp = createDspSubChain(chain.ctx, internalNodes, origConnect);
  }
  let needRewireTail = false;
  if (!chain.dspConnected) {
    chain.inputGain.disconnect();
    wire(chain.inputGain, chain.dsp.entry);
    chain.dspConnected = true;
    needRewireTail = true;
  }

  const now = chain.ctx.currentTime || 0;
  const { dsp } = chain;

  // 0. 自动前级防削波余量衰减
  setParamSmooth(chain.inputGain.gain, computeAutoHeadroomGain(config), now);

  // 1. 10 段参量 EQ
  for (let i = 0; i < dsp.eqFilters.length; i++) {
    setParamSmooth(dsp.eqFilters[i].gain, config.bands[i] ?? 0, now);
  }

  // 2. 人声增强（0..100 -> 0..+7dB @ 2.8kHz）
  setParamSmooth(dsp.vocalFilter.gain, (config.vocalEnhancement / 100) * 7, now);

  // 3. 立体声场扩展（Mid/Side 恒定响度，开启 K 歌消人声时对中置原唱做反相抵消）
  let directVal: number;
  let crossVal: number;
  if (config.vocalRemover) {
    directVal = VOCAL_REMOVER_MATRIX_GAIN;
    crossVal = -VOCAL_REMOVER_MATRIX_GAIN;
  } else {
    const widthFactor =
      config.stereoWidth <= 50
        ? config.stereoWidth / 50
        : 1 + ((config.stereoWidth - 50) / 50) * 0.6;
    directVal = (1 + widthFactor) / 2;
    crossVal = (1 - widthFactor) / 2;
  }
  setParamSmooth(dsp.stereoLeftDirect.gain, directVal, now);
  setParamSmooth(dsp.stereoRightDirect.gain, directVal, now);
  setParamSmooth(dsp.stereoLeftToRight.gain, crossVal, now);
  setParamSmooth(dsp.stereoRightToLeft.gain, crossVal, now);

  // 4 & 5. 扩展声学特效子链与响度均衡器（双双按需懒插拔，未开启响度均衡时完全旁路压缩器）
  const needMagic = hasActiveMagicEffects(config);
  const needCompressor = config.loudnessNormalization;

  if (needMagic && !dsp.magic) {
    dsp.magic = createMagicDspStage(chain.ctx, internalNodes, origConnect);
  } else if (!needMagic && dsp.magic) {
    stopMagicDspLfo(dsp.magic);
  }

  if (needRewireTail || needMagic !== dsp.magicConnected || needCompressor !== dsp.compressorConnected) {
    rewireDspTail(chain, needMagic, needCompressor, wire);
  }

  if (needMagic && dsp.magic) {
    syncMagicDspParameters(chain.ctx, dsp.magic, config, internalNodes, origConnect);
  }

  if (needCompressor) {
    setParamSmooth(dsp.compressor.threshold, -18, now);
    setParamSmooth(dsp.compressor.knee, 24, now);
    setParamSmooth(dsp.compressor.ratio, 4, now);
    setParamSmooth(dsp.compressor.attack, 0.005, now);
    setParamSmooth(dsp.compressor.release, 0.2, now);
  }
}
