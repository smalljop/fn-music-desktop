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
      bands: [4, 3, 1, 0, 1, 2, 3, 4, 3, 2],
      loudnessNormalization: true,
      vocalEnhancement: 30,
      stereoWidth: 88,
      reverbRoom: 'livehouse',
      reverbAmount: 42,
      tubeWarmth: 15,
      surround3d: false,
      vocalRemover: false,
    },
  },
  {
    id: 'subwoofer',
    name: '低音炮轰鸣',
    tagline: '澎湃下潜',
    description: '强化超低频弹性与动态压缩，鼓点扎实不破音',
    iconKey: 'subwoofer',
    config: {
      preset: 'bass',
      bands: [9, 8, 5, 2, -1, 0, 1, 2, 3, 2],
      loudnessNormalization: true,
      vocalEnhancement: 15,
      stereoWidth: 65,
      reverbRoom: 'off',
      reverbAmount: 0,
      tubeWarmth: 25,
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
      bands: [3, 3, 2, 2, 1, 0, -1, -2, -4, -6],
      loudnessNormalization: true,
      vocalEnhancement: 25,
      stereoWidth: 60,
      reverbRoom: 'studio',
      reverbAmount: 18,
      tubeWarmth: 65,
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
      bands: [3, 2, 1, 0, 0, 1, 2, 3, 4, 3],
      loudnessNormalization: true,
      vocalEnhancement: 20,
      stereoWidth: 92,
      reverbRoom: 'concert',
      reverbAmount: 35,
      tubeWarmth: 10,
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
      bands: [-2, -1, 0, 2, 4, 5, 4, 3, 2, 1],
      loudnessNormalization: true,
      vocalEnhancement: 75,
      stereoWidth: 72,
      reverbRoom: 'studio',
      reverbAmount: 12,
      tubeWarmth: 20,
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
      bands: [5, 4, 2, 0, -2, -2, 0, 2, 2, 1],
      loudnessNormalization: true,
      vocalEnhancement: 0,
      stereoWidth: 80,
      reverbRoom: 'livehouse',
      reverbAmount: 22,
      tubeWarmth: 10,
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
      bands: [-1, 1, 2, 2, 1, 0, -2, -4, -6, -8],
      loudnessNormalization: true,
      vocalEnhancement: 20,
      stereoWidth: 40,
      reverbRoom: 'studio',
      reverbAmount: 24,
      tubeWarmth: 45,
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
      bands: [3, 2, 0, -2, -1, 1, 3, 5, 6, 5],
      loudnessNormalization: false,
      vocalEnhancement: 35,
      stereoWidth: 82,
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
