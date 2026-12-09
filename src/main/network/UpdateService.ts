import {
  APP_RELEASES_URL,
  APP_REPO_NAME,
  APP_REPO_OWNER,
  APP_VERSION,
  GITHUB_MIRROR_PREFIXES,
  UPDATE_CHECK_TIMEOUT_MS,
} from '../../shared/constants';
import type { UpdateCheckResult } from '../../shared/types';
import {
  buildDefaultDmgDownloadUrl,
  buildMirrorDownloadUrl,
  compareVersions,
  isNewerVersion,
  normalizeVersionTag,
} from '../../shared/update';

export type UpdateFetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubLatestReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

interface JsDelivrPackagePayload {
  versions?: Array<string | { version?: string }>;
}

const GITHUB_LATEST_API = `https://api.github.com/repos/${APP_REPO_OWNER}/${APP_REPO_NAME}/releases/latest`;
const JSDELIVR_TAGS_API = `https://data.jsdelivr.com/v1/packages/gh/${APP_REPO_OWNER}/${APP_REPO_NAME}`;
const GITHUB_RAW_PACKAGE_URL = `https://github.com/${APP_REPO_OWNER}/${APP_REPO_NAME}/raw/main/package.json`;

/**
 * 轻量更新检查服务：
 * 1. 优先直连 GitHub Releases API；
 * 2. 若国内网络直连 GitHub 失败/超时，自动回退国内可直连的 jsDelivr CDN 查询最新 Release 标签；
 * 3. 若仍不可达，再回退国内 GitHub 镜像代理读取仓库 package.json 版本号；
 * 4. 始终同时生成官方下载地址与国内镜像加速下载直链。
 */
export class UpdateService {
  constructor(
    private readonly fetchImpl: UpdateFetchLike = (url, init) => fetch(url, init),
    private readonly currentVersion: string = APP_VERSION,
    private readonly timeoutMs: number = UPDATE_CHECK_TIMEOUT_MS,
  ) {}

  async checkForUpdates(): Promise<UpdateCheckResult> {
    // 1. 优先尝试 GitHub 官方 Releases API
    const githubResult = await this.tryCheckFromGitHub();
    if (githubResult) {
      return githubResult;
    }

    // 2. 官方不通时回退 jsDelivr 国内 CDN 源
    const jsDelivrResult = await this.tryCheckFromJsDelivr();
    if (jsDelivrResult) {
      return jsDelivrResult;
    }

    // 3. 最后尝试通过国内镜像代理读取最新版本号
    const mirrorPkgResult = await this.tryCheckFromMirrorPackageJson();
    if (mirrorPkgResult) {
      return mirrorPkgResult;
    }

    return {
      status: 'error',
      currentVersion: this.currentVersion,
      latestVersion: null,
      releaseName: '',
      releaseNotes: '',
      releaseUrl: APP_RELEASES_URL,
      downloadUrl: '',
      mirrorDownloadUrl: '',
      source: 'none',
      sourceLabel: '检查失败',
      error: 'GitHub 官方接口与国内镜像源均暂时不可达，请检查网络或手动访问 Releases 页面',
    };
  }

  private async tryCheckFromGitHub(): Promise<UpdateCheckResult | null> {
    const data = await this.fetchJson<GitHubLatestReleasePayload>(GITHUB_LATEST_API, {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'fn-music-desktop',
    });
    const tag = normalizeVersionTag(data?.tag_name ?? '');
    if (!tag) return null;

    const dmgAsset = (data?.assets ?? []).find(
      (asset) => typeof asset.name === 'string' && asset.name.toLowerCase().endsWith('.dmg'),
    );
    const downloadUrl = dmgAsset?.browser_download_url || buildDefaultDmgDownloadUrl(tag);
    const releaseUrl = data?.html_url || `${APP_RELEASES_URL}/tag/${tag}`;

    return this.buildSuccessResult({
      latestVersion: tag,
      releaseName: data?.name?.trim() || tag,
      releaseNotes: (data?.body ?? '').trim(),
      releaseUrl,
      downloadUrl,
      source: 'github',
      sourceLabel: 'GitHub 官方',
    });
  }

  private async tryCheckFromJsDelivr(): Promise<UpdateCheckResult | null> {
    const data = await this.fetchJson<JsDelivrPackagePayload>(JSDELIVR_TAGS_API);
    const rawVersions = (data?.versions ?? [])
      .map((item) => (typeof item === 'string' ? item : item?.version ?? ''))
      .map((v) => v.trim())
      .filter((v) => /^v?\d+\.\d+/i.test(v));

    if (rawVersions.length === 0) return null;

    rawVersions.sort((a, b) => compareVersions(b, a));
    const latestTag = normalizeVersionTag(rawVersions[0]);
    const downloadUrl = buildDefaultDmgDownloadUrl(latestTag);

    return this.buildSuccessResult({
      latestVersion: latestTag,
      releaseName: `飞牛音乐 ${latestTag}`,
      releaseNotes: '通过国内 CDN 检测到新版本，点击下方「国内镜像下载」可直接高速获取安装包。',
      releaseUrl: `${APP_RELEASES_URL}/tag/${latestTag}`,
      downloadUrl,
      source: 'mirror',
      sourceLabel: '国内加速源（jsDelivr）',
    });
  }

  private async tryCheckFromMirrorPackageJson(): Promise<UpdateCheckResult | null> {
    for (const prefix of GITHUB_MIRROR_PREFIXES) {
      const mirroredUrl = buildMirrorDownloadUrl(GITHUB_RAW_PACKAGE_URL, prefix);
      if (!mirroredUrl) continue;
      const data = await this.fetchJson<{ version?: string }>(mirroredUrl);
      const rawVersion = typeof data?.version === 'string' ? data.version.trim() : '';
      if (!rawVersion || !/^\d+\.\d+/.test(rawVersion)) continue;

      const latestTag = normalizeVersionTag(rawVersion);
      const downloadUrl = buildDefaultDmgDownloadUrl(latestTag);
      return this.buildSuccessResult({
        latestVersion: latestTag,
        releaseName: `飞牛音乐 ${latestTag}`,
        releaseNotes: '通过国内镜像源检测到新版本，可直接点击下方按钮下载安装包。',
        releaseUrl: `${APP_RELEASES_URL}/tag/${latestTag}`,
        downloadUrl,
        mirrorPrefix: prefix,
        source: 'mirror',
        sourceLabel: '国内镜像源',
      });
    }
    return null;
  }

  private buildSuccessResult(params: {
    latestVersion: string;
    releaseName: string;
    releaseNotes: string;
    releaseUrl: string;
    downloadUrl: string;
    mirrorPrefix?: string;
    source: 'github' | 'mirror';
    sourceLabel: string;
  }): UpdateCheckResult {
    const hasUpdate = isNewerVersion(params.latestVersion, this.currentVersion);
    const mirrorDownloadUrl = buildMirrorDownloadUrl(
      params.downloadUrl,
      params.mirrorPrefix ?? GITHUB_MIRROR_PREFIXES[0],
    );

    return {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      currentVersion: this.currentVersion,
      latestVersion: params.latestVersion,
      releaseName: params.releaseName,
      releaseNotes: params.releaseNotes,
      releaseUrl: params.releaseUrl,
      downloadUrl: params.downloadUrl,
      mirrorDownloadUrl,
      source: params.source,
      sourceLabel: params.sourceLabel,
    };
  }

  private async fetchJson<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return (await response.json()) as T;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
