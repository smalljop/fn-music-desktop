import { describe, expect, it, vi } from 'vitest';
import { UpdateService, type UpdateFetchLike } from '../src/main/network/UpdateService';
import {
  buildDefaultDmgDownloadUrl,
  buildMirrorDownloadUrl,
  compareVersions,
  isNewerVersion,
  normalizeVersionTag,
  parseVersionTuple,
} from '../src/shared/update';

describe('版本号比较与国内镜像下载工具', () => {
  it('正确解析与比较不同格式的版本号', () => {
    expect(parseVersionTuple('v0.1')).toEqual([0, 1, 0]);
    expect(parseVersionTuple('0.1.0')).toEqual([0, 1, 0]);
    expect(parseVersionTuple('v1.10.2-beta.1')).toEqual([1, 10, 2]);

    expect(compareVersions('v0.1', '0.1.0')).toBe(0);
    expect(compareVersions('v0.2', 'v0.1')).toBe(1);
    expect(compareVersions('v0.10', 'v0.2')).toBe(1);
    expect(compareVersions('v0.1.0', 'v0.1.1')).toBe(-1);

    expect(isNewerVersion('v0.2', 'v0.1')).toBe(true);
    expect(isNewerVersion('v0.1.0', 'v0.1')).toBe(false);
    expect(normalizeVersionTag('0.2')).toBe('v0.2');
    expect(normalizeVersionTag('V0.2.1')).toBe('v0.2.1');
  });

  it('仅为 github.com 链接拼接国内镜像加速前缀', () => {
    const dmgUrl = buildDefaultDmgDownloadUrl('v0.2');
    expect(dmgUrl).toContain('/releases/download/v0.2/fn-music-0.2.0-mac-universal.dmg');

    expect(buildMirrorDownloadUrl(dmgUrl, 'https://gh-proxy.com/')).toBe(
      `https://gh-proxy.com/${dmgUrl}`,
    );
    expect(buildMirrorDownloadUrl('https://example.com/file.dmg', 'https://gh-proxy.com/')).toBe(
      'https://example.com/file.dmg',
    );
  });
});

describe('UpdateService 多源级联检查更新', () => {
  it('优先从 GitHub 官方 Releases API 获取新版本并生成国内镜像直链', async () => {
    const fetchMock = vi.fn<UpdateFetchLike>(async (url) => {
      expect(url).toContain('api.github.com/repos/smalljop/fn-music-desktop/releases/latest');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v0.2',
          name: 'Release v0.2',
          body: '新增自动检查更新与国内镜像下载',
          html_url: 'https://github.com/smalljop/fn-music-desktop/releases/tag/v0.2',
          assets: [
            {
              name: 'fn-music-0.2.0-mac-universal.dmg',
              browser_download_url:
                'https://github.com/smalljop/fn-music-desktop/releases/download/v0.2/fn-music-0.2.0-mac-universal.dmg',
            },
          ],
        }),
      };
    });

    const service = new UpdateService(fetchMock, 'v0.1', 2000);
    const result = await service.checkForUpdates();

    expect(result.status).toBe('update-available');
    expect(result.latestVersion).toBe('v0.2');
    expect(result.source).toBe('github');
    expect(result.downloadUrl).toContain('fn-music-0.2.0-mac-universal.dmg');
    expect(result.mirrorDownloadUrl).toMatch(/^https:\/\/gh-proxy\.com\/https:\/\/github\.com\//);
  });

  it('国内直连 GitHub 失败时自动回退至 jsDelivr 国内 CDN 源', async () => {
    const fetchMock = vi.fn<UpdateFetchLike>(async (url) => {
      if (url.includes('api.github.com')) {
        throw new Error('network timeout');
      }
      if (url.includes('data.jsdelivr.com')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            versions: [{ version: '0.1' }, { version: '0.3' }, { version: '0.2' }],
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });

    const service = new UpdateService(fetchMock, 'v0.1', 2000);
    const result = await service.checkForUpdates();

    expect(result.status).toBe('update-available');
    expect(result.latestVersion).toBe('v0.3');
    expect(result.source).toBe('mirror');
    expect(result.sourceLabel).toContain('jsDelivr');
    expect(result.mirrorDownloadUrl).toContain('fn-music-0.3.0-mac-universal.dmg');
  });

  it('GitHub 与 jsDelivr 均不可用时回退至国内镜像源读取 package.json', async () => {
    const fetchMock = vi.fn<UpdateFetchLike>(async (url) => {
      if (url.includes('api.github.com') || url.includes('data.jsdelivr.com')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      if (url.includes('gh-proxy.com') && url.endsWith('package.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ version: '0.1.0' }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });

    const service = new UpdateService(fetchMock, 'v0.1', 2000);
    const result = await service.checkForUpdates();

    expect(result.status).toBe('up-to-date');
    expect(result.latestVersion).toBe('v0.1.0');
    expect(result.source).toBe('mirror');
  });

  it('所有更新源均不可达时优雅返回错误提示', async () => {
    const fetchMock = vi.fn<UpdateFetchLike>(async () => {
      throw new Error('offline');
    });

    const service = new UpdateService(fetchMock, 'v0.1', 2000);
    const result = await service.checkForUpdates();

    expect(result.status).toBe('error');
    expect(result.source).toBe('none');
    expect(result.error).toBeTruthy();
  });
});
