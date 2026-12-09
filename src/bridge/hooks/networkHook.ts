import { extractLyricContentFromPayload } from '../../shared/lrc';
import type { FnMusicRemoteBridgeApi, PlaybackState } from '../../shared/types';
import type { LyricCoordinator } from '../features/lyricCoordinator';

interface TrackedXhr extends XMLHttpRequest {
  __fnMusicUrl?: string;
}

export interface NetworkHookContext {
  state: PlaybackState;
  electronBridge?: FnMusicRemoteBridgeApi;
  lyricCoordinator: LyricCoordinator;
}

export interface NetworkHookController {
  getFavoriteRequestSeq: () => number;
  getCurrentTrackGuid: () => string;
  toggleFavoriteViaApi: (targetFavorite?: boolean) => Promise<boolean>;
}

const MUSIC_API_PREFIX = '/music/api/v1';
const FAVORITE_CREATE_PATH = `${MUSIC_API_PREFIX}/favorite-track/create`;
const FAVORITE_DELETE_PATH = `${MUSIC_API_PREFIX}/favorite-track/delete`;

function extractTrackGuidFromUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const qGuid =
      parsed.searchParams.get('trackGUID') ||
      parsed.searchParams.get('trackGuid') ||
      parsed.searchParams.get('guid');
    if (qGuid && qGuid.trim()) return qGuid.trim();
    const pathMatch = parsed.pathname.match(/\/(?:stream|play|audio|track)\/([a-zA-Z0-9_-]{8,})/i);
    if (pathMatch && pathMatch[1]) return pathMatch[1];
  } catch {
    // 忽略无效 URL
  }
  return '';
}

function isApiPayloadSuccess(json: unknown): boolean {
  if (!json || typeof json !== 'object') return true;
  const record = json as Record<string, unknown>;
  if (typeof record.success === 'boolean' && !record.success) return false;
  if (typeof record.code === 'number' && record.code !== 0 && record.code !== 200) return false;
  return true;
}

/**
 * 双网络栈拦截（window.fetch + XMLHttpRequest）：
 * - 捕获歌词接口 /lyric/list、收藏状态与曲目元数据
 * - 首页播放未打开全屏页时提取 trackGUID 并通过 authx 签名主动拉取歌词
 * - 提供飞牛音乐收藏接口直连兜底（POST /music/api/v1/favorite-track/{create,delete}）
 */
export function installNetworkHook(ctx: NetworkHookContext): NetworkHookController {
  const { state, electronBridge, lyricCoordinator } = ctx;
  const capturedAuthHeaders: Record<string, string> = {};
  let rawOrigFetch: typeof window.fetch | null = null;
  let lastTrackGuid = '';
  let lastAutoFetchedGuid = '';
  let favoriteRequestSeq = 0;

  function collectAuthHeader(key: string, value: string): void {
    const lower = key.toLowerCase();
    if (
      (lower === 'authorization' || lower === 'token' || lower === 'x-token' || lower === 'accesstoken') &&
      value
    ) {
      capturedAuthHeaders[key] = value;
    }
  }

  function captureAuthHeaders(input: RequestInfo | URL, init?: RequestInit): void {
    try {
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => collectAuthHeader(k, v));
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) collectAuthHeader(k, v);
        } else {
          for (const [k, v] of Object.entries(init.headers)) {
            if (typeof v === 'string') collectAuthHeader(k, v);
          }
        }
      }
      if (typeof Request !== 'undefined' && input instanceof Request) {
        input.headers.forEach((v, k) => collectAuthHeader(k, v));
      }
    } catch {
      // 忽略读取 header 异常
    }
  }

  function autoFetchLyricsForTrack(trackGuid: string): void {
    if (!trackGuid || trackGuid === lastAutoFetchedGuid || !rawOrigFetch) return;
    if (typeof electronBridge?.signAuthx !== 'function') return;

    lastAutoFetchedGuid = trackGuid;
    const pathname = `${MUSIC_API_PREFIX}/lyric/list`;
    const query = `trackGUID=${encodeURIComponent(trackGuid)}`;
    const fetcher = rawOrigFetch;

    void Promise.resolve(electronBridge.signAuthx(pathname, query))
      .then((authx) => {
        if (!authx || trackGuid !== lastTrackGuid) return null;
        return fetcher(`${window.location.origin}${pathname}?${query}`, {
          method: 'GET',
          credentials: 'include',
          headers: { ...capturedAuthHeaders, authx },
        });
      })
      .then((res) => (res && res.ok ? res.json() : null))
      .then((json) => {
        if (!json || trackGuid !== lastTrackGuid) return;
        const raw = extractLyricContentFromPayload(json);
        if (raw) {
          lyricCoordinator.setLyricsFromRaw(raw, true);
        }
      })
      .catch(() => {});
  }

  async function toggleFavoriteViaApi(targetFavorite?: boolean): Promise<boolean> {
    if (!lastTrackGuid || !rawOrigFetch) return false;
    const wantFavorite = typeof targetFavorite === 'boolean' ? targetFavorite : !state.isFavorite;
    const pathname = wantFavorite ? FAVORITE_CREATE_PATH : FAVORITE_DELETE_PATH;
    const body = JSON.stringify({ trackGUID: lastTrackGuid });
    const headers: Record<string, string> = {
      ...capturedAuthHeaders,
      'Content-Type': 'application/json',
    };
    if (typeof electronBridge?.signAuthx === 'function') {
      const authx = await Promise.resolve(electronBridge.signAuthx(pathname, body));
      if (authx) headers.authx = authx;
    }

    favoriteRequestSeq += 1;
    try {
      const response = await rawOrigFetch(`${window.location?.origin || ''}${pathname}`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body,
      });
      if (!response?.ok) return false;
      try {
        const json = await response.clone().json();
        if (!isApiPayloadSuccess(json)) return false;
      } catch {
        // 空响应体时以 HTTP 2xx 为准
      }
      state.isFavorite = wantFavorite;
      lyricCoordinator.scheduleReport(true);
      return true;
    } catch {
      return false;
    }
  }

  function handleApiResponse(url: string, ok: boolean, parseJson: () => unknown): void {
    if (!url || typeof url !== 'string') return;

    if (
      url.includes('/track/metadata') ||
      url.includes('/stream') ||
      url.includes('/play-history') ||
      url.includes('/lyric/list')
    ) {
      const guid = extractTrackGuidFromUrl(url);
      if (guid && guid !== lastTrackGuid) {
        lastTrackGuid = guid;
        if (!url.includes('/lyric/list')) {
          autoFetchLyricsForTrack(guid);
        }
      }
    }

    if (url.includes('/lyric/list')) {
      Promise.resolve()
        .then(parseJson)
        .then((json) => {
          const raw = extractLyricContentFromPayload(json);
          if (raw) {
            lyricCoordinator.setLyricsFromRaw(raw, true);
          }
        })
        .catch(() => {});
    } else if (url.includes('/favorite-track/create')) {
      if (ok) {
        state.isFavorite = true;
        lyricCoordinator.scheduleReport(true);
      }
    } else if (url.includes('/favorite-track/delete')) {
      if (ok) {
        state.isFavorite = false;
        lyricCoordinator.scheduleReport(true);
      }
    } else if (url.includes('/track/metadata')) {
      Promise.resolve()
        .then(parseJson)
        .then((json) => {
          const root = json as Record<string, unknown> | null;
          const data =
            root && root.data && typeof root.data === 'object'
              ? (root.data as Record<string, unknown>)
              : root;
          if (data && typeof data.isFavorite === 'boolean') {
            state.isFavorite = data.isFavorite;
          }
          const guid =
            (typeof data?.guid === 'string' && data.guid) ||
            (typeof data?.trackGUID === 'string' && data.trackGUID) ||
            extractTrackGuidFromUrl(url);
          if (guid && guid !== lastTrackGuid) {
            lastTrackGuid = guid;
          }
          const rawLyric = extractLyricContentFromPayload(data);
          if (rawLyric && !lyricCoordinator.hasLyrics()) {
            lyricCoordinator.setLyricsFromRaw(rawLyric, false);
          } else if (guid && !lyricCoordinator.hasLyrics()) {
            autoFetchLyricsForTrack(guid);
          }
          lyricCoordinator.scheduleReport(false);
        })
        .catch(() => {});
    }
  }

  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    rawOrigFetch = origFetch;
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      captureAuthHeaders(input, init);
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input?.url || '';
      if (url.includes('/favorite-track/create') || url.includes('/favorite-track/delete')) {
        favoriteRequestSeq += 1;
      }

      const response = await origFetch(input, init);
      try {
        handleApiResponse(url, Boolean(response?.ok), () => response.clone().json());
      } catch {
        // 忽略解析异常，不影响页面正常请求
      }
      return response;
    };
  }

  if (typeof window.XMLHttpRequest === 'function' && window.XMLHttpRequest.prototype) {
    const xhrProto = window.XMLHttpRequest.prototype;
    const origOpen = xhrProto.open;
    const origSend = xhrProto.send;
    const origSetRequestHeader = xhrProto.setRequestHeader;
    xhrProto.open = function (this: TrackedXhr, method: string, url: string | URL, ...rest: unknown[]) {
      this.__fnMusicUrl = typeof url === 'string' ? url : String(url || '');
      return (origOpen as (...args: unknown[]) => void).apply(this, [method, url, ...rest]);
    };
    if (typeof origSetRequestHeader === 'function') {
      xhrProto.setRequestHeader = function (this: TrackedXhr, header: string, value: string) {
        if (typeof header === 'string' && typeof value === 'string') {
          collectAuthHeader(header, value);
        }
        return origSetRequestHeader.call(this, header, value);
      };
    }
    xhrProto.send = function (this: TrackedXhr, body?: Document | XMLHttpRequestBodyInit | null) {
      const reqUrl = this.__fnMusicUrl || '';
      if (reqUrl.includes('/favorite-track/create') || reqUrl.includes('/favorite-track/delete')) {
        favoriteRequestSeq += 1;
      }
      this.addEventListener(
        'load',
        () => {
          try {
            const url = this.__fnMusicUrl || this.responseURL || '';
            const ok = this.status >= 200 && this.status < 300;
            handleApiResponse(url, ok, () => {
              if (this.responseType === 'json' && this.response) return this.response;
              if (typeof this.responseText === 'string' && this.responseText.trim()) {
                return JSON.parse(this.responseText);
              }
              return null;
            });
          } catch {
            // 忽略解析异常
          }
        },
        { once: true },
      );
      return origSend.call(this, body);
    };
  }

  return {
    getFavoriteRequestSeq: () => favoriteRequestSeq,
    getCurrentTrackGuid: () => lastTrackGuid,
    toggleFavoriteViaApi,
  };
}
