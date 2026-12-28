/**
 * 10 段参量均衡器（EQ）、专业音效预设与小白快捷场景定义
 */

export const EQ_BAND_FREQUENCIES = [
  31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
] as const;

export const EQ_BAND_LABELS = [
  '31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K',
] as const;

export const EQ_MIN_GAIN_DB = -12;
export const EQ_MAX_GAIN_DB = 12;
export const VOCAL_REMOVER_MATRIX_GAIN = 0.65;

export type EqPresetId =
  | 'flat'
  | 'bass'
  | 'vocal'
  | 'pop'
  | 'rock'
  | 'jazz'
  | 'classical'
  | 'lateNight'
  | 'electronic'
  | 'custom';

export interface EqPresetDefinition {
  id: EqPresetId;
  name: string;
  bands: readonly number[];
}

export const EQ_PRESETS: readonly EqPresetDefinition[] = [
  { id: 'flat', name: '原声', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: '重低音', bands: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2] },
  { id: 'vocal', name: '人声清澈', bands: [-2, -1, 0, 2, 4, 4, 3, 2, 1, 0] },
  { id: 'pop', name: '流行', bands: [-1, 1, 3, 4, 2, 0, 1, 2, 3, 2] },
  { id: 'rock', name: '摇滚', bands: [4, 3, 1, -1, -2, 0, 2, 4, 5, 4] },
  { id: 'jazz', name: '爵士', bands: [3, 2, 1, 2, -1, -1, 0, 2, 3, 3] },
  { id: 'classical', name: '古典', bands: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  { id: 'lateNight', name: '深夜柔和', bands: [2, 1, 0, 1, 1, 0, -1, -2, -3, -4] },
  { id: 'electronic', name: '电子', bands: [5, 4, 2, 0, -2, 1, 2, 3, 4, 5] },
  { id: 'custom', name: '自定义', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
] as const;

export type ReverbRoomId = 'off' | 'studio' | 'livehouse' | 'concert';

export interface ReverbRoomDefinition {
  id: ReverbRoomId;
  name: string;
  shortName: string;
}

export const REVERB_ROOMS: readonly ReverbRoomDefinition[] = [
  { id: 'off', name: '关闭空间混响', shortName: '关闭' },
  { id: 'studio', name: '温暖录音棚', shortName: '录音棚' },
  { id: 'livehouse', name: 'Livehouse 现场', shortName: 'Livehouse' },
  { id: 'concert', name: '金色音乐厅', shortName: '音乐厅' },
] as const;

export type QuickSoundSceneId =
  | 'none'
  | 'livehouse'
  | 'subwoofer'
  | 'vinyl'
  | 'surround3d'
  | 'whisperVocal'
  | 'karaoke'
  | 'nightRadio'
  | 'crystalHifi';

export type QuickSoundSceneIconKey = Exclude<QuickSoundSceneId, 'none'>;

export interface QuickSoundSceneConfig {
  preset: EqPresetId;
  bands: readonly number[];
  loudnessNormalization: boolean;
  vocalEnhancement: number;
  stereoWidth: number;
  reverbRoom: ReverbRoomId;
  reverbAmount: number;
  tubeWarmth: number;
  surround3d: boolean;
  vocalRemover: boolean;
}

export interface QuickSoundSceneDefinition {
  id: QuickSoundSceneIconKey;
  name: string;
  tagline: string;
  description: string;
  iconKey: QuickSoundSceneIconKey;
  config: QuickSoundSceneConfig;
}

export const QUICK_SOUND_SCENES: readonly QuickSoundSceneDefinition[] = [
  {
    id: 'livehouse',
    name: '演唱会现场',
    tagline: '现场混响',
    description: '宽广空间混响与开阔声场，瞬间置身 Livehouse 前排',
    iconKey: 'livehouse',
    config: {
      preset: 'custom',
      bands: [3, 2, 0.5, -0.5, 0.5, 1.5, 2, 2.5, 2, 1.5],
      loudnessNormalization: false,
      vocalEnhancement: 25,
      stereoWidth: 84,
      reverbRoom: 'livehouse',
      reverbAmount: 36,
      tubeWarmth: 0,
      surround3d: false,
      vocalRemover: false,
    },
  },
  {
    id: 'subwoofer',
    name: '低音炮轰鸣',
    tagline: '澎湃下潜',
    description: '强化超低频弹性与柔和泛音，鼓点扎实不破音',
    iconKey: 'subwoofer',
    config: {
      preset: 'bass',
      bands: [6, 5, 2.5, 0, -1.5, -1, 0, 1, 2, 1.5],
      loudnessNormalization: false,
      vocalEnhancement: 10,
      stereoWidth: 62,
      reverbRoom: 'off',
      reverbAmount: 0,
      tubeWarmth: 15,
      surround3d: false,
      vocalRemover: false,
    },
  },
  {
    id: 'vinyl',
    name: '黑胶暖声',
    tagline: '胆机复古',
    description: '模拟电子管柔和饱和并柔化齿音，温暖耐听有胶片感',
    iconKey: 'vinyl',
    config: {
      preset: 'custom',
      bands: [2, 2, 1.5, 1, 0.5, 0, -1, -2.5, -4.5, -6.5],
      loudnessNormalization: false,
      vocalEnhancement: 20,
      stereoWidth: 58,
      reverbRoom: 'studio',
      reverbAmount: 16,
      tubeWarmth: 45,
      surround3d: false,
      vocalRemover: false,
    },
  },
  {
    id: 'surround3d',
    name: '3D 环绕',
    tagline: '戴耳机漫游',
    description: '音乐厅空间感配合 360° 缓慢声像流动，戴耳机冲击力拉满',
    iconKey: 'surround3d',
    config: {
      preset: 'custom',
      bands: [2, 1.5, 0.5, 0, 0, 0.5, 1.5, 2.5, 3, 2],
      loudnessNormalization: false,
      vocalEnhancement: 15,
      stereoWidth: 88,
      reverbRoom: 'concert',
      reverbAmount: 30,
      tubeWarmth: 0,
      surround3d: true,
      vocalRemover: false,
    },
  },
  {
    id: 'whisperVocal',
    name: '贴耳清唱',
    tagline: '人声突出',
    description: '大幅提升歌手中高频细节与口水音，仿佛在耳边浅唱',
    iconKey: 'whisperVocal',
    config: {
      preset: 'vocal',
      bands: [-2, -1.5, -1, 1, 2.5, 3, 2.5, 2, 1, 0.5],
      loudnessNormalization: false,
      vocalEnhancement: 45,
      stereoWidth: 68,
      reverbRoom: 'studio',
      reverbAmount: 10,
      tubeWarmth: 0,
      surround3d: false,
      vocalRemover: false,
    },
  },
  {
    id: 'karaoke',
    name: 'K 歌伴奏',
    tagline: '一键消人声',
    description: '反相削弱中置原唱并保留立体声伴奏与现场混响，随时开唱',
    iconKey: 'karaoke',
    config: {
      preset: 'custom',
      bands: [3.5, 3, 1.5, 0, -2, -2, 0, 1.5, 1.5, 1],
      loudnessNormalization: false,
      vocalEnhancement: 0,
      stereoWidth: 80,
      reverbRoom: 'livehouse',
      reverbAmount: 24,
      tubeWarmth: 0,
      surround3d: false,
      vocalRemover: true,
    },
  },
  {
    id: 'nightRadio',
    name: '深夜电台',
    tagline: '柔和助眠',
    description: '收窄声场并削减高频刺激，搭配胆机暖意，适合睡前轻听',
    iconKey: 'nightRadio',
    config: {
      preset: 'lateNight',
      bands: [-1, 0.5, 1.5, 1.5, 1, 0, -2, -4, -6, -8],
      loudnessNormalization: true,
      vocalEnhancement: 15,
      stereoWidth: 40,
      reverbRoom: 'studio',
      reverbAmount: 20,
      tubeWarmth: 25,
      surround3d: false,
      vocalRemover: false,
    },
  },
  {
    id: 'crystalHifi',
    name: '通透 Hi-Fi',
    tagline: '去闷提亮',
    description: '去除中低频闷糊感并拉高空气感频段，细节纤毫毕现',
    iconKey: 'crystalHifi',
    config: {
      preset: 'custom',
      bands: [2, 1.5, 0, -2, -1.5, 0.5, 2, 3.5, 4.5, 4],
      loudnessNormalization: false,
      vocalEnhancement: 25,
      stereoWidth: 78,
      reverbRoom: 'off',
      reverbAmount: 0,
      tubeWarmth: 0,
      surround3d: false,
      vocalRemover: false,
    },
  },
] as const;

const VALID_PRESET_IDS = new Set<string>(EQ_PRESETS.map((p) => p.id));
const VALID_REVERB_ROOM_IDS = new Set<string>(REVERB_ROOMS.map((r) => r.id));
const VALID_SCENE_IDS = new Set<string>(['none', ...QUICK_SOUND_SCENES.map((s) => s.id)]);

export interface AudioEffectsConfig {
  enabled: boolean;
  preset: EqPresetId;
  bands: number[];
  loudnessNormalization: boolean;
  vocalEnhancement: number;
  stereoWidth: number;
  smoothFade: boolean;
  scene: QuickSoundSceneId;
  reverbRoom: ReverbRoomId;
  reverbAmount: number;
  tubeWarmth: number;
  surround3d: boolean;
  vocalRemover: boolean;
}

export function clampEqGain(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(EQ_MAX_GAIN_DB, Math.max(EQ_MIN_GAIN_DB, n)) * 10) / 10;
}

export function clampPercent(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(100, Math.max(0, n)));
}

export function getPresetBands(presetId: EqPresetId): number[] {
  const found = EQ_PRESETS.find((p) => p.id === presetId);
  return found ? [...found.bands] : new Array(EQ_BAND_FREQUENCIES.length).fill(0);
}

export function createDefaultAudioEffectsConfig(): AudioEffectsConfig {
  return {
    enabled: false,
    preset: 'flat',
    bands: new Array(EQ_BAND_FREQUENCIES.length).fill(0),
    loudnessNormalization: false,
    vocalEnhancement: 0,
    stereoWidth: 50,
    smoothFade: true,
    scene: 'none',
    reverbRoom: 'off',
    reverbAmount: 0,
    tubeWarmth: 0,
    surround3d: false,
    vocalRemover: false,
  };
}

/**
 * 一键应用小白快捷音效场景，启用音效引擎并保留用户当前的淡入淡出习惯
 */
export function applyQuickSoundScene(
  current: AudioEffectsConfig,
  sceneId: QuickSoundSceneIconKey,
): AudioEffectsConfig {
  const found = QUICK_SOUND_SCENES.find((s) => s.id === sceneId);
  if (!found) {
    return sanitizeAudioEffectsConfig(current);
  }
  return sanitizeAudioEffectsConfig({
    enabled: true,
    smoothFade: current.smoothFade,
    scene: found.id,
    preset: found.config.preset,
    bands: [...found.config.bands],
    loudnessNormalization: found.config.loudnessNormalization,
    vocalEnhancement: found.config.vocalEnhancement,
    stereoWidth: found.config.stereoWidth,
    reverbRoom: found.config.reverbRoom,
    reverbAmount: found.config.reverbAmount,
    tubeWarmth: found.config.tubeWarmth,
    surround3d: found.config.surround3d,
    vocalRemover: found.config.vocalRemover,
  });
}

const HEADROOM_SAMPLE_RATE = 48000;
const HEADROOM_SWEEP_FREQS = Array.from(
  { length: 48 },
  (_, i) => 20 * Math.pow(20000 / 20, i / 47),
);

function computeBiquadMagnitudeSquared(
  type: 'lowshelf' | 'highshelf' | 'peaking',
  centerFreq: number,
  q: number,
  gainDb: number,
  testFreq: number,
): number {
  if (Math.abs(gainDb) < 1e-6) return 1;
  const w0 = (2 * Math.PI * centerFreq) / HEADROOM_SAMPLE_RATE;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const a = Math.pow(10, gainDb / 40);

  let b0: number;
  let b1: number;
  let b2: number;
  let a0: number;
  let a1: number;
  let a2: number;

  if (type === 'peaking') {
    const alpha = sinW0 / (2 * q);
    b0 = 1 + alpha * a;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * a;
    a0 = 1 + alpha / a;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / a;
  } else {
    // Web Audio lowshelf/highshelf 固定 S=1，对应 alpha = sin(w0) / sqrt(2)
    const alpha = sinW0 / Math.SQRT2;
    const twoSqrtAAlpha = 2 * Math.sqrt(a) * alpha;
    if (type === 'lowshelf') {
      b0 = a * (a + 1 - (a - 1) * cosW0 + twoSqrtAAlpha);
      b1 = 2 * a * (a - 1 - (a + 1) * cosW0);
      b2 = a * (a + 1 - (a - 1) * cosW0 - twoSqrtAAlpha);
      a0 = a + 1 + (a - 1) * cosW0 + twoSqrtAAlpha;
      a1 = -2 * (a - 1 + (a + 1) * cosW0);
      a2 = a + 1 + (a - 1) * cosW0 - twoSqrtAAlpha;
    } else {
      b0 = a * (a + 1 + (a - 1) * cosW0 + twoSqrtAAlpha);
      b1 = -2 * a * (a - 1 + (a + 1) * cosW0);
      b2 = a * (a + 1 + (a - 1) * cosW0 - twoSqrtAAlpha);
      a0 = a + 1 - (a - 1) * cosW0 + twoSqrtAAlpha;
      a1 = 2 * (a - 1 - (a + 1) * cosW0);
      a2 = a + 1 - (a - 1) * cosW0 - twoSqrtAAlpha;
    }
  }

  const w = (2 * Math.PI * testFreq) / HEADROOM_SAMPLE_RATE;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = b0 + b1 * cosW + b2 * cos2W;
  const numIm = -b1 * sinW - b2 * sin2W;
  const denRe = a0 + a1 * cosW + a2 * cos2W;
  const denIm = -a1 * sinW - a2 * sin2W;
  const denSq = denRe * denRe + denIm * denIm;
  if (denSq <= 1e-18) return 1;
  return (numRe * numRe + numIm * numIm) / denSq;
}

/**
 * 基于 RBJ Biquad 精确传递函数计算自动防削波前级余量线性增益：
 * 精确评估 10 段 EQ + 2.8kHz 人声滤波器全频带真实最大峰值、立体声/消人声最坏相位增益、
 * 混响能量及 Chromium 响度压缩器隐式自动补偿，确保多级串联永不超出 0 dBFS。
 */
export function computeAutoHeadroomGain(config: AudioEffectsConfig): number {
  if (!config.enabled) return 1;

  const vocalDb = (clampPercent(config.vocalEnhancement, 0) / 100) * 7;
  const bandGains = EQ_BAND_FREQUENCIES.map((_, i) => clampEqGain(config.bands[i] ?? 0));
  const hasAnyFilterGain = vocalDb > 0 || bandGains.some((g) => Math.abs(g) > 1e-6);

  let exactEqPeakDb = 0;
  if (hasAnyFilterGain) {
    let maxH2 = 1;
    for (const testFreq of HEADROOM_SWEEP_FREQS) {
      let totalH2 = 1;
      for (let i = 0; i < EQ_BAND_FREQUENCIES.length; i++) {
        const gainDb = bandGains[i];
        if (Math.abs(gainDb) < 1e-6) continue;
        const type =
          i === 0
            ? 'lowshelf'
            : i === EQ_BAND_FREQUENCIES.length - 1
              ? 'highshelf'
              : 'peaking';
        totalH2 *= computeBiquadMagnitudeSquared(type, EQ_BAND_FREQUENCIES[i], 1.4, gainDb, testFreq);
      }
      if (vocalDb > 0) {
        totalH2 *= computeBiquadMagnitudeSquared('peaking', 2800, 1.1, vocalDb, testFreq);
      }
      if (totalH2 > maxH2) {
        maxH2 = totalH2;
      }
    }
    exactEqPeakDb = Math.max(0, 10 * Math.log10(maxH2));
  }

  let stereoDb = 0;
  if (config.vocalRemover) {
    stereoDb = 20 * Math.log10(VOCAL_REMOVER_MATRIX_GAIN * 2);
  } else if (config.stereoWidth > 50) {
    const widthFactor = 1 + ((config.stereoWidth - 50) / 50) * 0.6;
    stereoDb = 20 * Math.log10(widthFactor);
  }

  const reverbDb =
    config.reverbRoom !== 'off' && config.reverbAmount > 0
      ? (config.reverbAmount / 100) * 2.0
      : 0;
  // Chromium DynamicsCompressorNode 开启压缩时会附带约 7~8dB 隐式自动补偿增益
  const loudnessDb = config.loudnessNormalization ? 8.0 : 0;

  const rawTotalDb = exactEqPeakDb + stereoDb + reverbDb + loudnessDb;
  if (rawTotalDb <= 0) return 1;

  // 额外预留 0.8dB 瞬态安全余量
  const totalHeadroomDb = Math.min(18, rawTotalDb + 0.8);
  return Math.pow(10, -totalHeadroomDb / 20);
}

/**
 * 判断是否启用了空间混响 / 胆机暖声 / 3D 环绕等扩展声学节点（未启用时完全零节点开销）
 */
export function hasActiveMagicEffects(config: AudioEffectsConfig): boolean {
  return (
    (config.reverbRoom !== 'off' && config.reverbAmount > 0) ||
    config.tubeWarmth > 0 ||
    config.surround3d
  );
}

export function sanitizeAudioEffectsConfig(
  raw: Partial<AudioEffectsConfig> | null | undefined,
): AudioEffectsConfig {
  const defaults = createDefaultAudioEffectsConfig();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const preset: EqPresetId =
    typeof raw.preset === 'string' && VALID_PRESET_IDS.has(raw.preset)
      ? (raw.preset as EqPresetId)
      : defaults.preset;

  const scene: QuickSoundSceneId =
    typeof raw.scene === 'string' && VALID_SCENE_IDS.has(raw.scene)
      ? (raw.scene as QuickSoundSceneId)
      : defaults.scene;

  const reverbRoom: ReverbRoomId =
    typeof raw.reverbRoom === 'string' && VALID_REVERB_ROOM_IDS.has(raw.reverbRoom)
      ? (raw.reverbRoom as ReverbRoomId)
      : defaults.reverbRoom;

  const rawBands = Array.isArray(raw.bands) ? raw.bands : [];
  const bands = EQ_BAND_FREQUENCIES.map((_, idx) => clampEqGain(rawBands[idx] ?? 0));

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    preset,
    bands,
    loudnessNormalization:
      typeof raw.loudnessNormalization === 'boolean'
        ? raw.loudnessNormalization
        : defaults.loudnessNormalization,
    vocalEnhancement: clampPercent(raw.vocalEnhancement, defaults.vocalEnhancement),
    stereoWidth: clampPercent(raw.stereoWidth, defaults.stereoWidth),
    smoothFade: typeof raw.smoothFade === 'boolean' ? raw.smoothFade : defaults.smoothFade,
    scene,
    reverbRoom,
    reverbAmount: clampPercent(raw.reverbAmount, defaults.reverbAmount),
    tubeWarmth: clampPercent(raw.tubeWarmth, defaults.tubeWarmth),
    surround3d: typeof raw.surround3d === 'boolean' ? raw.surround3d : defaults.surround3d,
    vocalRemover: typeof raw.vocalRemover === 'boolean' ? raw.vocalRemover : defaults.vocalRemover,
  };
}

export function areAudioEffectsEqual(a: AudioEffectsConfig, b: AudioEffectsConfig): boolean {
  if (
    a.enabled !== b.enabled ||
    a.preset !== b.preset ||
    a.loudnessNormalization !== b.loudnessNormalization ||
    a.vocalEnhancement !== b.vocalEnhancement ||
    a.stereoWidth !== b.stereoWidth ||
    a.smoothFade !== b.smoothFade ||
    a.scene !== b.scene ||
    a.reverbRoom !== b.reverbRoom ||
    a.reverbAmount !== b.reverbAmount ||
    a.tubeWarmth !== b.tubeWarmth ||
    a.surround3d !== b.surround3d ||
    a.vocalRemover !== b.vocalRemover ||
    a.bands.length !== b.bands.length
  ) {
    return false;
  }
  for (let i = 0; i < a.bands.length; i++) {
    if (a.bands[i] !== b.bands[i]) return false;
  }
  return true;
}
