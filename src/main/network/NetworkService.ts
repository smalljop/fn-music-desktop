import http from 'node:http';
import https from 'node:https';
import type { AppConfig, ProbeAttempt, ProbeResult } from '../../shared/types';
import { extractHostname, isPrivateOrLocalHost, normalizeMusicUrl } from '../../shared/url';

/**
 * 判断指定主机是否允许接受自签名证书（仅放行局域网私有地址与用户显式配置的 NAS 域名）
 */
export function isTrustedSelfSignedHost(hostname: string, config: AppConfig): boolean {
  const normalizedHost = hostname.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!normalizedHost) return false;
  if (isPrivateOrLocalHost(normalizedHost)) return true;

  const configuredHosts = [extractHostname(config.lanUrl), extractHostname(config.wanUrl)].filter(
    Boolean,
  );
  return configuredHosts.includes(normalizedHost);
}

/**
 * 单次直连 HTTP(S) 探测：显式绕过系统代理，兼容自签名 NAS 证书
 */
function requestEndpoint(
  url: URL,
  method: 'HEAD' | 'GET',
  timeoutMs: number,
): Promise<{ statusCode: number; latencyMs: number }> {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const isHttps = url.protocol === 'https:';
    const client = isHttps ? https : http;

    const req = client.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ''),
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method,
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'FnMusicDesktop/2.0',
          Accept: '*/*',
        },
        ...(isHttps ? { rejectUnauthorized: false } : {}),
      },
      (res) => {
        const latencyMs = Math.max(1, Math.round(performance.now() - start));
        const statusCode = res.statusCode ?? 0;
        // 立即丢弃响应体，避免下载大页面阻塞探测
        res.destroy();
        resolve({ statusCode, latencyMs });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`连接超时 (${timeoutMs}ms)`));
    });

    req.on('error', (err) => {
      reject(err);
    });

    req.end();
  });
}

/**
 * 探测单个 NAS 线路是否可达（优先 HEAD，若网关返回 405 则回退 GET）
 */
export async function probeEndpoint(
  label: string,
  rawUrl: string,
  timeoutMs: number,
): Promise<ProbeAttempt> {
  const normalized = normalizeMusicUrl(rawUrl);
  if (!normalized) {
    return {
      label,
      url: rawUrl,
      reachable: false,
      latencyMs: null,
      error: '地址格式无效',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return {
      label,
      url: normalized,
      reachable: false,
      latencyMs: null,
      error: 'URL 解析失败',
    };
  }

  try {
    let result = await requestEndpoint(parsed, 'HEAD', timeoutMs);
    if (result.statusCode === 405 || result.statusCode === 501) {
      result = await requestEndpoint(parsed, 'GET', timeoutMs);
    }

    // 2xx / 3xx / 401 / 403 均说明 NAS Web 服务在线（404 等错误页不视为可用，以便回退外网）
    const reachable =
      (result.statusCode >= 200 && result.statusCode < 400) ||
      result.statusCode === 401 ||
      result.statusCode === 403;
    return {
      label,
      url: normalized,
      reachable,
      latencyMs: result.latencyMs,
      error: reachable ? null : `HTTP ${result.statusCode}`,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      label,
      url: normalized,
      reachable: false,
      latencyMs: null,
      error: message,
    };
  }
}

/**
 * 按「局域网优先 -> 外网回退」顺序探测 NAS 线路
 */
export async function probeNasEndpoints(config: AppConfig): Promise<ProbeResult> {
  const attempts: ProbeAttempt[] = [];
  const timeoutMs = config.probeTimeoutMs;

  const lanUrl = normalizeMusicUrl(config.lanUrl);
  if (lanUrl) {
    const lanAttempt = await probeEndpoint('局域网 (LAN)', lanUrl, timeoutMs);
    attempts.push(lanAttempt);
    if (lanAttempt.reachable) {
      return {
        selectedUrl: lanAttempt.url,
        selectedMode: 'lan',
        attempts,
      };
    }
  }

  const wanUrl = normalizeMusicUrl(config.wanUrl);
  if (wanUrl) {
    const wanAttempt = await probeEndpoint('外网 / FN Connect', wanUrl, timeoutMs);
    attempts.push(wanAttempt);
    if (wanAttempt.reachable) {
      return {
        selectedUrl: wanAttempt.url,
        selectedMode: 'wan',
        attempts,
      };
    }
  }

  return {
    selectedUrl: null,
    selectedMode: 'none',
    attempts,
  };
}
