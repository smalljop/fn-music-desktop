import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultConfig } from '../src/main/config/ConfigStore';
import {
  isTrustedSelfSignedHost,
  probeEndpoint,
  probeNasEndpoints,
} from '../src/main/network/NetworkService';

const servers: http.Server[] = [];

function startMockServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<string> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    servers.push(server);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}/music/`);
    });
  });
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve());
        }),
    ),
  );
});

describe('NetworkService 内外网探测与证书信任策略', () => {
  it('仅放行局域网私有地址与已配置 NAS 主机的自签名证书', () => {
    const cfg = {
      ...createDefaultConfig(),
      lanUrl: 'https://192.168.1.100:5666/music/',
      wanUrl: 'https://my-fnos.example.com/music/',
    };

    expect(isTrustedSelfSignedHost('192.168.1.100', cfg)).toBe(true);
    expect(isTrustedSelfSignedHost('my-fnos.example.com', cfg)).toBe(true);
    expect(isTrustedSelfSignedHost('localhost', cfg)).toBe(true);
    expect(isTrustedSelfSignedHost('untrusted.example.org', cfg)).toBe(false);
    expect(isTrustedSelfSignedHost('fc2.com', cfg)).toBe(false);
    expect(isTrustedSelfSignedHost('fdroid.org', cfg)).toBe(false);
  });

  it('404 响应不视为可用线路并触发外网回退', async () => {
    const lan404Url = await startMockServer((_req, res) => {
      res.writeHead(404);
      res.end('not found');
    });
    const wanUrl = await startMockServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });

    const result = await probeNasEndpoints({
      ...createDefaultConfig(),
      lanUrl: lan404Url,
      wanUrl,
      probeTimeoutMs: 1000,
    });

    expect(result.selectedMode).toBe('wan');
    expect(result.selectedUrl).toBe(wanUrl);
    expect(result.attempts[0].reachable).toBe(false);
    expect(result.attempts[0].error).toBe('HTTP 404');
  });

  it('HEAD 返回 405 时自动回退 GET 并判定可达', async () => {
    const url = await startMockServer((req, res) => {
      if (req.method === 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      res.writeHead(200);
      res.end('ok');
    });

    const attempt = await probeEndpoint('局域网', url, 1500);
    expect(attempt.reachable).toBe(true);
    expect(attempt.latencyMs).toBeGreaterThan(0);
    expect(attempt.error).toBeNull();
  });

  it('局域网不可达时自动回退至外网线路', async () => {
    const wanUrl = await startMockServer((_req, res) => {
      res.writeHead(200);
      res.end('wan-ok');
    });

    // 使用本地未监听端口模拟 LAN 不可达
    const cfg = {
      ...createDefaultConfig(),
      lanUrl: 'http://127.0.0.1:1/music/',
      wanUrl,
      probeTimeoutMs: 800,
    };

    const result = await probeNasEndpoints(cfg);
    expect(result.selectedMode).toBe('wan');
    expect(result.selectedUrl).toBe(wanUrl);
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0].reachable).toBe(false);
    expect(result.attempts[1].reachable).toBe(true);
  });
});
