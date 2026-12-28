import { app, session } from 'electron';
import { buildProxyBypassPacScript, extractHostname } from '../../shared/url';
import type { ConfigStore } from '../config/ConfigStore';
import { isTrustedSelfSignedHost } from '../network/NetworkService';

export interface SessionController {
  updateProxyBypass(lanUrl: string): Promise<void>;
  flushCookies(): Promise<void>;
  clearSessionData(): Promise<void>;
}

const COOKIE_PERSIST_DAYS = 30;
const ALLOWED_PERMISSIONS = new Set([
  'media',
  'speaker-selection',
  'audioCapture',
  'fullscreen',
  'clipboard-sanitized-write',
]);

/**
 * 注册自签名 TLS 证书校验（仅放行私网与用户配置的 NAS 主机）
 */
export function registerCertificateErrorHandler(configStore: ConfigStore): void {
  app.on('certificate-error', (event, _webContents, url, _error, _certificate, callback) => {
    const host = extractHostname(url);
    if (isTrustedSelfSignedHost(host, configStore.get())) {
      event.preventDefault();
      callback(true);
      return;
    }
    callback(false);
  });
}

/**
 * 配置默认会话的网络代理绕过、飞牛会话 Cookie 30 天持久化与音频权限放行
 */
export async function setupDefaultSession(configStore: ConfigStore): Promise<SessionController> {
  // 通过 PAC 脚本在会话层真正绕过系统代理（弥补 Chromium 在系统代理模式下忽略 --proxy-bypass-list 的限制）
  let detectedSystemProxy = 'DIRECT';
  let lastProxyBypassHost: string | null = null;
  try {
    detectedSystemProxy = await session.defaultSession.resolveProxy('https://www.example.com/');
  } catch {
    detectedSystemProxy = 'DIRECT';
  }

  const updateProxyBypass = async (lanUrl: string): Promise<void> => {
    const nextHost = extractHostname(lanUrl);
    if (nextHost === lastProxyBypassHost) return;
    lastProxyBypassHost = nextHost;
    const pac = buildProxyBypassPacScript(nextHost ? [nextHost] : [], detectedSystemProxy);
    await session.defaultSession.setProxy({
      mode: 'pac_script',
      pacScript: `data:application/x-ns-proxy-autoconfig;charset=utf-8,${encodeURIComponent(pac)}`,
    });
  };

  await updateProxyBypass(configStore.get().lanUrl);

  // 将飞牛音乐的会话型 Cookie 自动转为 30 天持久 Cookie，实现跨重启/跨升级免重复登录
  const persistedCookieKeys = new Set<string>();
  session.defaultSession.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (removed || !cookie.session || !cookie.domain) return;
    const cfg = configStore.get();
    const targetHosts = [extractHostname(cfg.lanUrl), extractHostname(cfg.wanUrl)].filter(Boolean);
    const cookieDomain = cookie.domain.replace(/^\./, '').toLowerCase();
    if (!targetHosts.some((h) => h === cookieDomain || h.endsWith(`.${cookieDomain}`))) {
      return;
    }

    const key = `${cookie.domain}|${cookie.path}|${cookie.name}|${cookie.value}`;
    if (persistedCookieKeys.has(key)) return;
    persistedCookieKeys.add(key);

    const protocol = cookie.secure ? 'https' : 'http';
    const url = `${protocol}://${cookieDomain}${cookie.path || '/'}`;
    void session.defaultSession.cookies
      .set({
        url,
        name: cookie.name,
        value: cookie.value,
        path: cookie.path || '/',
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        sameSite: cookie.sameSite,
        expirationDate: Math.floor(Date.now() / 1000) + COOKIE_PERSIST_DAYS * 24 * 60 * 60,
      })
      .catch(() => {});
  });

  // 放行音频输出、HTML 全屏（播放页右上角全屏按钮）与安全剪贴板写入权限
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ALLOWED_PERMISSIONS.has(permission),
  );

  return {
    updateProxyBypass,
    flushCookies: async () => {
      try {
        await session.defaultSession.cookies.flushStore();
      } catch {
        // 忽略退出时 Cookie 落盘异常
      }
    },
    clearSessionData: async () => {
      persistedCookieKeys.clear();
      await session.defaultSession.clearCache();
      await session.defaultSession.clearStorageData({
        storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage'],
      });
      await session.defaultSession.cookies.flushStore();
    },
  };
}
