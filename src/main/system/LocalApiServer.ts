import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { resolveAutomationCommand, type AutomationAction } from '../../shared/protocol';
import type { AppConfig, PlaybackState } from '../../shared/types';

/**
 * 本地环回自动化 HTTP 控制接口（严格仅绑定 127.0.0.1，供 Raycast / 快捷指令 / Stream Deck 读取状态与控歌）
 */

export interface LocalApiServerDeps {
  getPlaybackState: () => PlaybackState;
  getConfig: () => AppConfig;
  executeAction: (action: AutomationAction) => void;
}

const LOOPBACK_HOST = '127.0.0.1';

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

export class LocalApiServer {
  private server: Server | null = null;
  private activePort: number | null = null;

  constructor(private readonly deps: LocalApiServerDeps) {}

  sync(enabled: boolean, port: number): void {
    if (!enabled) {
      this.stop();
      return;
    }
    if (this.server && this.activePort === port) {
      return;
    }
    this.stop();
    this.start(port);
  }

  stop(): void {
    if (this.server) {
      try {
        this.server.close();
      } catch {
        // 忽略关闭异常
      }
      this.server = null;
      this.activePort = null;
    }
  }

  private start(port: number): void {
    const server = createServer((req, res) => this.handleRequest(req, res));
    server.on('error', (err) => {
      console.warn(`[FnMusic] 本地自动化接口启动失败 (127.0.0.1:${port}):`, err.message);
      if (this.server === server) {
        this.server = null;
        this.activePort = null;
      }
    });
    server.listen(port, LOOPBACK_HOST, () => {
      this.activePort = port;
    });
    this.server = server;
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse): void {
    if (req.method === 'OPTIONS') {
      sendJson(res, 200, { ok: true });
      return;
    }

    const parsed = new URL(req.url || '/', `http://${LOOPBACK_HOST}`);
    const pathname = parsed.pathname.replace(/\/+$/g, '') || '/';

    if (pathname === '/' || pathname === '/status') {
      const playback = this.deps.getPlaybackState();
      const cfg = this.deps.getConfig();
      sendJson(res, 200, {
        ok: true,
        playback,
        audioScene: cfg.audioEffects.scene,
        desktopLyricsEnabled: cfg.desktopLyricsEnabled,
        notchPlayerEnabled: cfg.notchPlayerEnabled,
      });
      return;
    }

    if (pathname.startsWith('/cmd/')) {
      const rawAction = pathname.slice('/cmd/'.length);
      const action = resolveAutomationCommand(rawAction, parsed.searchParams);
      if (!action) {
        sendJson(res, 400, { ok: false, error: '不支持的控制指令' });
        return;
      }
      this.deps.executeAction(action);
      sendJson(res, 200, { ok: true, action });
      return;
    }

    sendJson(res, 404, { ok: false, error: '未知路径，可用 /status 或 /cmd/:action' });
  }
}
