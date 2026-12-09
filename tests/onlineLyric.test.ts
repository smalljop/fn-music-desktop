import { describe, expect, it, vi } from 'vitest';
import { OnlineLyricService, type FetchLike } from '../src/main/lyrics/OnlineLyricService';

describe('在线歌词多源级联自动补全服务 (OnlineLyricService)', () => {
  it('配置自定义 LrcApi 时优先命中并缓存结果，不请求后续源', async () => {
    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      expect(url).toContain('http://192.168.1.100:28883/lyrics');
      expect(url).toContain('title=');
      return {
        ok: true,
        status: 200,
        text: async () => '[00:01.00]自定义 NAS 歌词源命中',
      } as unknown as Response;
    });

    const service = new OnlineLyricService(fetchMock);
    const first = await service.fetchSyncedLyric('晴天', '周杰伦', 269, 'http://192.168.1.100:28883');
    const second = await service.fetchSyncedLyric('晴天', '周杰伦', 269, 'http://192.168.1.100:28883');

    expect(first).toBe('[00:01.00]自定义 NAS 歌词源命中');
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('优先命中网易云公开接口并自动合并双语翻译歌词', async () => {
    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.includes('music.163.com/api/search/get')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            result: {
              songs: [
                { id: 1001, name: 'Lemon', duration: 255000, artists: [{ name: '米津玄師' }] },
              ],
            },
          }),
        } as unknown as Response;
      }
      if (url.includes('music.163.com/api/song/lyric')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            lrc: { lyric: '[00:02.00]夢ならばどれほどよかったでしょう' },
            tlyric: { lyric: '[00:02.00]如果这是一场梦该有多好' },
          }),
        } as unknown as Response;
      }
      return { ok: false, status: 404 } as unknown as Response;
    });

    const service = new OnlineLyricService(fetchMock);
    const lrc = await service.fetchSyncedLyric('Lemon', '米津玄師', 255);

    expect(lrc).toBe('[00:02.00]夢ならばどれほどよかったでしょう\n[00:02.00]如果这是一场梦该有多好');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('网易云与 LrcApi 均未命中时自动级联回退到 LRCLIB 并按时长最接近项挑选', async () => {
    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (url.includes('music.163.com')) {
        return { ok: true, status: 200, json: async () => ({ result: { songs: [] } }) } as unknown as Response;
      }
      if (url.includes('api.lrc.cx')) {
        return { ok: false, status: 404, text: async () => '' } as unknown as Response;
      }
      if (url.includes('lrclib.net/api/get')) {
        return { ok: false, status: 404, json: async () => null } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          { duration: 180, syncedLyrics: '[00:01.00]短版歌词' },
          { duration: 242, syncedLyrics: '[00:01.00]标准版歌词' },
        ],
      } as unknown as Response;
    });

    const service = new OnlineLyricService(fetchMock);
    const lrc = await service.fetchSyncedLyric('稻香', '周杰伦', 240);

    expect(lrc).toBe('[00:01.00]标准版歌词');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('空歌名短路且网络异常时静默返回空字符串', async () => {
    const fetchMock = vi.fn<FetchLike>(async () => {
      throw new Error('network down');
    });

    const service = new OnlineLyricService(fetchMock);
    expect(await service.fetchSyncedLyric('', '周杰伦')).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await service.fetchSyncedLyric('夜曲', '周杰伦')).toBe('');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('HTTP 503 瞬时故障不写入空缓存，后续重试可正常拉取歌词', async () => {
    let round = 0;
    const fetchMock = vi.fn<FetchLike>(async (input) => {
      const url = String(input);
      if (round === 0) {
        return { ok: false, status: 503, text: async () => '', json: async () => null } as unknown as Response;
      }
      if (url.includes('api.lrc.cx')) {
        return {
          ok: true,
          status: 200,
          text: async () => '[00:05.00]恢复后的歌词',
        } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => null } as unknown as Response;
    });

    const service = new OnlineLyricService(fetchMock);
    expect(await service.fetchSyncedLyric('七里香', '周杰伦', 299)).toBe('');
    round = 1;
    expect(await service.fetchSyncedLyric('七里香', '周杰伦', 299)).toBe('[00:05.00]恢复后的歌词');
  });
});
