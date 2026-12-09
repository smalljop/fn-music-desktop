/**
 * 10 段参量均衡器（EQ）与专业音效预设定义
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

const VALID_PRESET_IDS = new Set<string>(EQ_PRESETS.map((p) => p.id));

export interface AudioEffectsConfig {
  enabled: boolean;
  preset: EqPresetId;
  bands: number[];
  loudnessNormalization: boolean;
  vocalEnhancement: number;
  stereoWidth: number;
  smoothFade: boolean;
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
  };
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
    a.bands.length !== b.bands.length
  ) {
    return false;
  }
  for (let i = 0; i < a.bands.length; i++) {
    if (a.bands[i] !== b.bands[i]) return false;
  }
  return true;
}
