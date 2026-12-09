import {
  fetchFromLrcApi,
  fetchFromLrcLib,
  fetchFromNetease,
  normalizeLrcApiUrl,
  PUBLIC_LRCAPI_URL,
  type FetchLike,
  type LyricQuery,
} from './lyricProviders';

export type { FetchLike } from './lyricProviders';

/**
 * 在线歌词自动补全服务（多源级联：自定义 LrcApi -> 网易云公开接口 -> LrcApi 公益节点 -> LRCLIB）
 */

const MAX_CACHE_ENTRIES = 120;

function buildCacheKey(title: string, artist: string, customApiUrl: string): string {
  return `${customApiUrl}|${title.trim().toLowerCase()}|${artist.trim().toLowerCase()}`;
}

export class OnlineLyricService {
  private readonly cache = new Map<string, string>();
  private readonly inflight = new Map<string, Promise<string>>();

  constructor(private readonly fetchImpl: FetchLike = globalThis.fetch.bind(globalThis)) {}

  async fetchSyncedLyric(
    title: string,
    artist: string,
    durationSec?: number,
    customApiUrl?: string,
  ): Promise<string> {
    const cleanTitle = (title || '').trim();
    const cleanArtist = (artist || '').trim();
    if (!cleanTitle) return '';

    const normalizedCustomUrl = normalizeLrcApiUrl(customApiUrl);
    const key = buildCacheKey(cleanTitle, cleanArtist, normalizedCustomUrl);
    if (this.cache.has(key)) {
      return this.cache.get(key) ?? '';
    }
    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }

    const query: LyricQuery = {
      title: cleanTitle,
      artist: cleanArtist,
      durationSec,
    };

    const promise = this.queryCascade(query, normalizedCustomUrl)
      .then(({ lyric, hadTransientError }) => {
        // 仅在命中歌词或全部数据源均无瞬时故障时写入缓存，避免临时网络波动锁死空结果
        if (lyric || !hadTransientError) {
          this.remember(key, lyric);
        }
        return lyric;
      })
      .catch(() => '')
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }

  clearCache(): void {
    this.cache.clear();
  }

  private remember(key: string, value: string): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, value);
  }

  private async queryCascade(
    query: LyricQuery,
    customApiUrl: string,
  ): Promise<{ lyric: string; hadTransientError: boolean }> {
    const providers: Array<() => Promise<string>> = [];

    if (customApiUrl) {
      providers.push(() => fetchFromLrcApi(this.fetchImpl, customApiUrl, query));
    }
    providers.push(
      () => fetchFromNetease(this.fetchImpl, query),
      () => fetchFromLrcApi(this.fetchImpl, PUBLIC_LRCAPI_URL, query),
      () => fetchFromLrcLib(this.fetchImpl, query),
    );

    let hadTransientError = false;
    for (const runProvider of providers) {
      try {
        const lyric = await runProvider();
        if (lyric) {
          return { lyric, hadTransientError };
        }
      } catch {
        hadTransientError = true;
      }
    }
    return { lyric: '', hadTransientError };
  }
}
