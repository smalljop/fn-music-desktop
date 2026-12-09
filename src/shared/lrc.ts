import type { LyricLine } from './types';

const LRC_TIME_RE = /(?:\[|［)(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?(?:\]|］)/g;
const YRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const YRC_WORD_TAG_RE = /\(\d+,\d+(?:,\d+)?\)/g;
const ENHANCED_LRC_WORD_RE = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;
const META_TAG_RE = /^\[(ti|ar|al|by|offset|re|ve):.*\]$/i;

/**
 * 将毫秒/百分秒字符串标准化为秒的小数部分
 */
function parseFraction(raw: string | undefined): number {
  if (!raw) return 0;
  if (raw.length === 1) return Number(raw) / 10;
  if (raw.length === 2) return Number(raw) / 100;
  return Number(raw.slice(0, 3)) / 1000;
}

/**
 * 解析 LRC / 增强 LRC / YRC 歌词文本为按时间升序排列的歌词行
 * 同时间戳连续两行自动合并为「主歌词 + 翻译歌词」
 */
export function parseLyrics(raw: string | null | undefined): LyricLine[] {
  if (!raw || typeof raw !== 'string') {
    return [];
  }

  const lines: LyricLine[] = [];
  let offsetSec = 0;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(/^\[offset:([+-]?\d+)\]$/i);
    if (offsetMatch) {
      offsetSec = Number(offsetMatch[1]) / 1000;
      continue;
    }

    if (META_TAG_RE.test(trimmed)) continue;

    // 1. YRC 格式: [startMs,durationMs](wStart,wDur,0)字...
    const yrcMatch = trimmed.match(YRC_LINE_RE);
    if (yrcMatch) {
      const startSec = Number(yrcMatch[1]) / 1000;
      const text = yrcMatch[3].replace(YRC_WORD_TAG_RE, '').trim();
      if (text) {
        lines.push({ time: Math.max(0, startSec + offsetSec), text });
      }
      continue;
    }

    // 2. 标准 LRC / 增强 LRC（支持单行多时间戳）
    LRC_TIME_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = LRC_TIME_RE.exec(trimmed)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = parseFraction(match[3]);
      timestamps.push(minutes * 60 + seconds + fraction);
    }

    if (timestamps.length === 0) continue;

    const text = trimmed
      .replace(LRC_TIME_RE, '')
      .replace(ENHANCED_LRC_WORD_RE, '')
      .trim();

    if (!text) continue;

    for (const time of timestamps) {
      lines.push({
        time: Math.max(0, time + offsetSec),
        text,
      });
    }
  }

  lines.sort((a, b) => a.time - b.time);

  // 合并相同时间戳（差异 <= 0.05s）的双语/翻译行
  const merged: LyricLine[] = [];
  for (const item of lines) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.time - item.time) <= 0.05 &&
      !prev.translation &&
      prev.text !== item.text
    ) {
      prev.translation = item.text;
    } else {
      merged.push({ ...item });
    }
  }

  return merged;
}

/**
 * 二分查找当前播放时间对应的歌词索引（位于首句之前或无匹配返回 -1）
 */
export function findActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (!lines.length || !Number.isFinite(currentTimeSec) || currentTimeSec < 0) {
    return -1;
  }
  if (currentTimeSec + 0.05 < lines[0].time) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let answer = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].time <= currentTimeSec + 0.05) {
      answer = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return answer;
}

function readRawLyricField(obj: Record<string, unknown>): string {
  const candidates = [obj.content, obj.lyric, obj.lrc, obj.text];
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  return '';
}

/**
 * 从飞牛音乐 /lyric/list 或 /track/metadata 响应载荷中提取原始歌词文本
 */
export function extractLyricContentFromPayload(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === 'object'
      ? (root.data as Record<string, unknown>)
      : root;

  const preferred = data.preferred;
  const list = Array.isArray(data.list)
    ? data.list
    : Array.isArray(data)
      ? data
      : [];

  if (preferred && typeof preferred === 'object') {
    const raw = readRawLyricField(preferred as Record<string, unknown>);
    if (raw) return raw;
  }

  if (typeof preferred === 'string' && preferred.trim()) {
    const matched = list.find(
      (item) =>
        item &&
        typeof item === 'object' &&
        ((item as Record<string, unknown>).guid === preferred ||
          (item as Record<string, unknown>).id === preferred),
    );
    if (matched) {
      const raw = readRawLyricField(matched as Record<string, unknown>);
      if (raw) return raw;
    }
  }

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = readRawLyricField(item as Record<string, unknown>);
    if (raw) return raw;
  }

  if (typeof data.lyrics === 'string' && data.lyrics.trim()) return data.lyrics;
  if (typeof data.lyric === 'string' && data.lyric.trim()) return data.lyric;
  return '';
}
