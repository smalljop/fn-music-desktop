/**
 * 多源在线同步歌词提供器（自定义 LrcApi / 网易云音乐公开接口 / LrcApi 公益节点 / LRCLIB）
 */

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface LyricQuery {
  title: string;
  artist: string;
  durationSec?: number;
}

const LRCLIB_API_BASE = 'https://lrclib.net/api';
const NETEASE_SEARCH_API = 'https://music.163.com/api/search/get';
const NETEASE_LYRIC_API = 'https://music.163.com/api/song/lyric';
export const PUBLIC_LRCAPI_URL = 'https://api.lrc.cx/lyrics';

const REQUEST_TIMEOUT_MS = 4000;
const LRC_TIMESTAMP_RE = /(?:\[|［)\d{1,3}:\d{2}(?:[.:]\d{1,3})?(?:\]|］)/;

interface LrcLibRecord {
  syncedLyrics?: string | null;
  duration?: number | null;
}

interface NeteaseSongItem {
  id?: number;
  name?: string;
  duration?: number;
  artists?: Array<{ name?: string }>;
}

interface NeteaseSearchResponse {
  result?: {
    songs?: NeteaseSongItem[];
  };
}

interface NeteaseLyricResponse {
  lrc?: { lyric?: string | null };
  tlyric?: { lyric?: string | null };
}

/**
 * 判断文本是否包含有效的 LRC 时间轴，过滤无时间轴纯文本或错误页面
 */
export function hasSyncedTimestamp(text: string | null | undefined): boolean {
  return typeof text === 'string' && LRC_TIMESTAMP_RE.test(text);
}

/**
 * 规范化用户填写的 LrcApi 地址（支持填根地址如 http://nas:28883 或完整 /lyrics 端点）
 */
export function normalizeLrcApiUrl(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (parsed.pathname === '/' || parsed.pathname === '') {
      parsed.pathname = '/lyrics';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  extraHeaders?: Record<string, string>,
): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'FnMusicDesktop/0.1',
        ...extraHeaders,
      },
    });
    if (!res.ok) {
      // 5xx / 429 属于瞬时故障，抛出异常供上层跳过空结果缓存
      if (res.status >= 500 || res.status === 429) {
        throw new Error(`HTTP ${res.status}`);
      }
      return null;
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 源 A：LrcApi 兼容接口（支持用户飞牛 NAS 自建 Docker 节点与公益节点 api.lrc.cx）
 */
export async function fetchFromLrcApi(
  fetchImpl: FetchLike,
  endpointUrl: string,
  query: LyricQuery,
): Promise<string> {
  const normalizedUrl = normalizeLrcApiUrl(endpointUrl);
  if (!normalizedUrl) return '';

  const target = new URL(normalizedUrl);
  target.searchParams.set('title', query.title);
  if (query.artist) {
    target.searchParams.set('artist', query.artist);
  }

  const res = await fetchWithTimeout(fetchImpl, target.toString(), {
    Accept: 'text/plain, application/json',
  });
  if (!res) return '';

  const text = (await res.text()).trim();
  return hasSyncedTimestamp(text) ? text : '';
}

function pickBestNeteaseSong(songs: NeteaseSongItem[], query: LyricQuery): number | null {
  const targetTitle = query.title.toLowerCase();
  const targetArtist = query.artist.toLowerCase();

  let bestId: number | null = null;
  let bestScore = -Infinity;

  for (const song of songs) {
    if (typeof song?.id !== 'number') continue;
    let score = 0;

    const name = (song.name || '').trim().toLowerCase();
    if (name === targetTitle) score += 50;
    else if (name.includes(targetTitle) || targetTitle.includes(name)) score += 25;

    if (targetArtist && Array.isArray(song.artists)) {
      const joinedArtists = song.artists
        .map((a) => (a?.name || '').trim().toLowerCase())
        .join(' ');
      if (joinedArtists.includes(targetArtist) || targetArtist.includes(joinedArtists)) {
        score += 35;
      }
    }

    if (
      typeof query.durationSec === 'number' &&
      Number.isFinite(query.durationSec) &&
      query.durationSec > 0 &&
      typeof song.duration === 'number' &&
      song.duration > 0
    ) {
      const diffSec = Math.abs(song.duration / 1000 - query.durationSec);
      score += Math.max(-20, 20 - diffSec);
    }

    if (score > bestScore) {
      bestScore = score;
      bestId = song.id;
    }
  }

  return bestId;
}

/**
 * 源 B：网易云音乐公开搜索 + 歌词接口（华语命中率极高，且支持自动拼接双语翻译）
 */
export async function fetchFromNetease(
  fetchImpl: FetchLike,
  query: LyricQuery,
): Promise<string> {
  const keyword = query.artist ? `${query.title} ${query.artist}` : query.title;
  const searchParams = new URLSearchParams({
    s: keyword,
    type: '1',
    limit: '5',
    offset: '0',
  });
  const headers = {
    Accept: 'application/json',
    Referer: 'https://music.163.com/',
  };

  const searchRes = await fetchWithTimeout(
    fetchImpl,
    `${NETEASE_SEARCH_API}?${searchParams.toString()}`,
    headers,
  );
  if (!searchRes) return '';

  const searchJson = (await searchRes.json()) as NeteaseSearchResponse | null;
  const songs = searchJson?.result?.songs;
  if (!Array.isArray(songs) || songs.length === 0) return '';

  const songId = pickBestNeteaseSong(songs, query);
  if (!songId) return '';

  const lyricRes = await fetchWithTimeout(
    fetchImpl,
    `${NETEASE_LYRIC_API}?id=${songId}&lv=1&tv=1`,
    headers,
  );
  if (!lyricRes) return '';

  const lyricJson = (await lyricRes.json()) as NeteaseLyricResponse | null;
  const mainLyric = lyricJson?.lrc?.lyric?.trim() || '';
  if (!hasSyncedTimestamp(mainLyric)) return '';

  const translatedLyric = lyricJson?.tlyric?.lyric?.trim() || '';
  if (hasSyncedTimestamp(translatedLyric)) {
    // parseLyrics 原生支持按同时间戳自动合并「原文 + 翻译」双语行
    return `${mainLyric}\n${translatedLyric}`;
  }
  return mainLyric;
}

function pickBestLrcLibRecord(records: LrcLibRecord[], durationSec?: number): string {
  const synced = records.filter((item) => hasSyncedTimestamp(item?.syncedLyrics));
  if (synced.length === 0) return '';

  if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
    synced.sort((a, b) => {
      const diffA = typeof a.duration === 'number' ? Math.abs(a.duration - durationSec) : 9999;
      const diffB = typeof b.duration === 'number' ? Math.abs(b.duration - durationSec) : 9999;
      return diffA - diffB;
    });
  }
  return synced[0].syncedLyrics!.trim();
}

/**
 * 源 C：LRCLIB 国际开源公共歌词库（先精确 /api/get，未命中再回退 /api/search）
 */
export async function fetchFromLrcLib(
  fetchImpl: FetchLike,
  query: LyricQuery,
): Promise<string> {
  const headers = { Accept: 'application/json' };

  if (query.artist) {
    const params = new URLSearchParams({
      track_name: query.title,
      artist_name: query.artist,
    });
    if (
      typeof query.durationSec === 'number' &&
      Number.isFinite(query.durationSec) &&
      query.durationSec > 0
    ) {
      params.set('duration', String(Math.round(query.durationSec)));
    }
    const exactRes = await fetchWithTimeout(
      fetchImpl,
      `${LRCLIB_API_BASE}/get?${params.toString()}`,
      headers,
    );
    if (exactRes) {
      const exact = (await exactRes.json()) as LrcLibRecord | null;
      if (hasSyncedTimestamp(exact?.syncedLyrics)) {
        return exact!.syncedLyrics!.trim();
      }
    }
  }

  const searchParams = new URLSearchParams({
    track_name: query.title,
    ...(query.artist ? { artist_name: query.artist } : {}),
  });
  const listRes = await fetchWithTimeout(
    fetchImpl,
    `${LRCLIB_API_BASE}/search?${searchParams.toString()}`,
    headers,
  );
  if (!listRes) return '';

  const list = await listRes.json();
  return Array.isArray(list) ? pickBestLrcLibRecord(list as LrcLibRecord[], query.durationSec) : '';
}
