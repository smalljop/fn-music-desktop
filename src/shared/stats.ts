/**
 * 本地隐私听歌统计数据模型与纯计算逻辑（零定时器、有界内存与文件体积 <50KB）
 */

export const MAX_TRACK_STATS_ENTRIES = 500;
export const MAX_DAILY_STATS_DAYS = 365;
export const MIN_QUALIFIED_PLAY_SECONDS = 30;

export type StatsTimeRange = 'week' | 'month' | 'all';

export interface TrackStatsEntry {
  key: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  playCount: number;
  totalSeconds: number;
  lastPlayedAt: number;
  /** 按 YYYY-MM-DD 记录近 31 天内的播放秒数，支持周/月维度精确筛选 Top 榜 */
  recentDailySeconds?: Record<string, number>;
  recentDailyPlays?: Record<string, number>;
}

export interface ListeningStatsData {
  version: 1;
  totalSeconds: number;
  totalPlays: number;
  /** YYYY-MM-DD -> 当日累计收听秒数（最多保留 365 天） */
  dailySeconds: Record<string, number>;
  /** YYYY-MM-DD -> 当日有效完播次数 */
  dailyPlays: Record<string, number>;
  /** 长度为 24 的数组，记录 0..23 时累计收听秒数 */
  hourlySeconds: number[];
  /** trackKey -> 聚合单曲统计（最多保留 500 首高频/最近曲目） */
  tracks: Record<string, TrackStatsEntry>;
}

export interface TopTrackSummaryItem {
  key: string;
  title: string;
  artist: string;
  artworkUrl: string;
  playCount: number;
  totalSeconds: number;
}

export interface TopArtistSummaryItem {
  artist: string;
  playCount: number;
  totalSeconds: number;
}

export interface ListeningStatsSummary {
  range: StatsTimeRange;
  totalSeconds: number;
  totalPlays: number;
  uniqueTracksCount: number;
  streakDays: number;
  peakPeriodLabel: string;
  hourlySeconds: number[];
  recentDays: Array<{ date: string; seconds: number }>;
  topTracks: TopTrackSummaryItem[];
  topArtists: TopArtistSummaryItem[];
}

export function createEmptyListeningStats(): ListeningStatsData {
  return {
    version: 1,
    totalSeconds: 0,
    totalPlays: 0,
    dailySeconds: {},
    dailyPlays: {},
    hourlySeconds: Array.from({ length: 24 }, () => 0),
    tracks: {},
  };
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildTrackStatsKey(title: string, artist: string): string {
  const t = title.trim().toLowerCase();
  const a = (artist.trim() || '未知歌手').toLowerCase();
  return `${t}::${a}`;
}

export function sanitizeListeningStats(raw: unknown): ListeningStatsData {
  const empty = createEmptyListeningStats();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Partial<ListeningStatsData>;

  const hourly = Array.isArray(obj.hourlySeconds) && obj.hourlySeconds.length === 24
    ? obj.hourlySeconds.map((v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0))
    : empty.hourlySeconds;

  const sanitizeNumberMap = (input: unknown, maxKeys: number): Record<string, number> => {
    if (!input || typeof input !== 'object') return {};
    const entries = Object.entries(input as Record<string, unknown>)
      .filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(Number(v)) && Number(v) > 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-maxKeys);
    return Object.fromEntries(entries.map(([k, v]) => [k, Math.round(Number(v))]));
  };

  const tracks: Record<string, TrackStatsEntry> = {};
  if (obj.tracks && typeof obj.tracks === 'object') {
    const entries = Object.entries(obj.tracks as Record<string, TrackStatsEntry>)
      .filter(([, item]) => item && typeof item === 'object' && typeof item.title === 'string' && item.title.trim())
      .sort(([, a], [, b]) => (b.totalSeconds || 0) - (a.totalSeconds || 0) || (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))
      .slice(0, MAX_TRACK_STATS_ENTRIES);

    for (const [key, item] of entries) {
      tracks[key] = {
        key,
        title: item.title.trim(),
        artist: typeof item.artist === 'string' && item.artist.trim() ? item.artist.trim() : '未知歌手',
        album: typeof item.album === 'string' ? item.album.trim() : '',
        artworkUrl: typeof item.artworkUrl === 'string' ? item.artworkUrl.trim() : '',
        playCount: Math.max(0, Math.round(Number(item.playCount) || 0)),
        totalSeconds: Math.max(0, Math.round(Number(item.totalSeconds) || 0)),
        lastPlayedAt: Math.max(0, Math.round(Number(item.lastPlayedAt) || 0)),
        recentDailySeconds: sanitizeNumberMap(item.recentDailySeconds, 35),
        recentDailyPlays: sanitizeNumberMap(item.recentDailyPlays, 35),
      };
    }
  }

  return {
    version: 1,
    totalSeconds: Math.max(0, Math.round(Number(obj.totalSeconds) || 0)),
    totalPlays: Math.max(0, Math.round(Number(obj.totalPlays) || 0)),
    dailySeconds: sanitizeNumberMap(obj.dailySeconds, MAX_DAILY_STATS_DAYS),
    dailyPlays: sanitizeNumberMap(obj.dailyPlays, MAX_DAILY_STATS_DAYS),
    hourlySeconds: hourly,
    tracks,
  };
}

function resolvePeakPeriodLabel(hourlySeconds: number[]): string {
  const total = hourlySeconds.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return '暂无画像';

  let peakHour = 0;
  for (let i = 1; i < 24; i++) {
    if (hourlySeconds[i] > hourlySeconds[peakHour]) {
      peakHour = i;
    }
  }
  if (peakHour >= 5 && peakHour < 9) return `早间唤醒 · ${peakHour}:00`;
  if (peakHour >= 9 && peakHour < 12) return `上午专注 · ${peakHour}:00`;
  if (peakHour >= 12 && peakHour < 18) return `午后律动 · ${peakHour}:00`;
  if (peakHour >= 18 && peakHour < 22) return `晚间放松 · ${peakHour}:00`;
  return `深夜沉浸 · ${peakHour}:00`;
}

function computeStreakDays(dailySeconds: Record<string, number>, now: Date): number {
  let streak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = formatLocalDateKey(cursor);
  // 若今天尚未听歌但昨天有听歌，连续天数从昨天起算不断签
  if (!(dailySeconds[todayKey] > 0)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  for (let i = 0; i < MAX_DAILY_STATS_DAYS; i++) {
    const key = formatLocalDateKey(cursor);
    if ((dailySeconds[key] ?? 0) >= MIN_QUALIFIED_PLAY_SECONDS) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}

export function computeStatsSummary(
  data: ListeningStatsData,
  range: StatsTimeRange,
  now = new Date(),
): ListeningStatsSummary {
  const windowDays = range === 'week' ? 7 : range === 'month' ? 30 : 0;
  const validDates = new Set<string>();
  const recentDays: Array<{ date: string; seconds: number }> = [];

  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = formatLocalDateKey(d);
    recentDays.push({ date: key, seconds: data.dailySeconds[key] ?? 0 });
  }

  if (windowDays > 0) {
    for (let i = 0; i < windowDays; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      validDates.add(formatLocalDateKey(d));
    }
  }

  let totalSeconds = 0;
  let totalPlays = 0;
  if (range === 'all') {
    totalSeconds = data.totalSeconds;
    totalPlays = data.totalPlays;
  } else {
    for (const dateKey of validDates) {
      totalSeconds += data.dailySeconds[dateKey] ?? 0;
      totalPlays += data.dailyPlays[dateKey] ?? 0;
    }
  }

  const trackCandidates: TopTrackSummaryItem[] = [];
  const artistMap = new Map<string, TopArtistSummaryItem>();

  for (const entry of Object.values(data.tracks)) {
    let sec = 0;
    let plays = 0;
    if (range === 'all') {
      sec = entry.totalSeconds;
      plays = entry.playCount;
    } else {
      for (const dateKey of validDates) {
        sec += entry.recentDailySeconds?.[dateKey] ?? 0;
        plays += entry.recentDailyPlays?.[dateKey] ?? 0;
      }
    }
    if (sec <= 0 && plays <= 0) continue;

    trackCandidates.push({
      key: entry.key,
      title: entry.title,
      artist: entry.artist,
      artworkUrl: entry.artworkUrl,
      playCount: plays,
      totalSeconds: sec,
    });

    const artistName = entry.artist || '未知歌手';
    const existing = artistMap.get(artistName) ?? {
      artist: artistName,
      playCount: 0,
      totalSeconds: 0,
    };
    existing.playCount += plays;
    existing.totalSeconds += sec;
    artistMap.set(artistName, existing);
  }

  trackCandidates.sort((a, b) => b.totalSeconds - a.totalSeconds || b.playCount - a.playCount);
  const topArtists = Array.from(artistMap.values())
    .sort((a, b) => b.totalSeconds - a.totalSeconds || b.playCount - a.playCount)
    .slice(0, 6);

  return {
    range,
    totalSeconds,
    totalPlays,
    uniqueTracksCount: trackCandidates.length,
    streakDays: computeStreakDays(data.dailySeconds, now),
    peakPeriodLabel: resolvePeakPeriodLabel(data.hourlySeconds),
    hourlySeconds: [...data.hourlySeconds],
    recentDays,
    topTracks: trackCandidates.slice(0, 10),
    topArtists,
  };
}
