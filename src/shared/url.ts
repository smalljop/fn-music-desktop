import { DEFAULT_PROXY_BYPASS_RULES } from './constants';

/**
 * 规范化 NAS 飞牛音乐地址：
 * - 去除首尾空白
 * - 补全 http:// 协议头
 * - 仅允许 http/https 协议
 * - 若未指定路径则自动补全 /music/
 */
export function normalizeMusicUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `http://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (parsed.pathname === '/' || parsed.pathname === '') {
      parsed.pathname = '/music/';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * 提取 URL 的标准主机名（小写、去除 IPv6 方括号）
 */
export function extractHostname(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return '';
  }
}

/**
 * 判断主机名是否属于局域网或本地回环地址
 */
export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return false;

  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 私有网段与回环/链路本地地址
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return false;
    const [a, b] = octets;
    if (a === 10 || a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale
    return false;
  }

  // IPv6 ULA (fc00::/7) 与链路本地 (fe80::/10)，必须包含冒号以避免误匹配 fc*/fd* 公网域名
  if (host.includes(':') && (/^f[cd][0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host))) {
    return true;
  }

  return false;
}

/**
 * 提取配置地址中的非加密 HTTP 源（origin），供 Chromium --unsafely-treat-insecure-origin-as-secure 使用，
 * 使局域网 http:// NAS 页面同样具备 SecureContext（支持 navigator.mediaDevices 与 AudioContext.setSinkId）。
 */
export function extractInsecureOrigins(urls: string[]): string[] {
  const origins = new Set<string>();
  for (const rawUrl of urls) {
    const normalized = normalizeMusicUrl(rawUrl);
    if (!normalized) continue;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol === 'http:') {
        origins.add(parsed.origin);
      }
    } catch {
      // 忽略无效 URL
    }
  }
  return Array.from(origins);
}

/**
 * 生成 PAC 脚本：局域网私有网段、本地回环及指定自定义主机一律 DIRECT 直连，
 * 公网地址沿用系统代理并在代理离线时自动回退 DIRECT。
 */
export function buildProxyBypassPacScript(
  extraHosts: string[] = [],
  systemProxyResult = 'DIRECT',
): string {
  const cleanedHosts = Array.from(
    new Set(
      extraHosts
        .map((h) => h.trim().replace(/^\[|\]$/g, '').toLowerCase())
        .filter(Boolean),
    ),
  );

  const normalizedProxy = systemProxyResult.trim();
  const publicRoute =
    normalizedProxy && normalizedProxy.toUpperCase() !== 'DIRECT'
      ? normalizedProxy.toUpperCase().includes('DIRECT')
        ? normalizedProxy
        : `${normalizedProxy}; DIRECT`
      : 'DIRECT';

  return `function FindProxyForURL(url, host) {
  var h = String(host || '').replace(/^\\[|\\]$/g, '').toLowerCase();
  var extraHosts = ${JSON.stringify(cleanedHosts)};
  if (
    isPlainHostName(h) ||
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    extraHosts.indexOf(h) !== -1 ||
    shExpMatch(h, '*.local') ||
    shExpMatch(h, '*.lan') ||
    shExpMatch(h, '*.internal') ||
    shExpMatch(h, '10.*') ||
    shExpMatch(h, '127.*') ||
    shExpMatch(h, '192.168.*') ||
    shExpMatch(h, '169.254.*') ||
    /^172\\.(1[6-9]|2[0-9]|3[0-1])\\./.test(h) ||
    /^100\\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\\./.test(h) ||
    (h.indexOf(':') !== -1 && (/^f[cd][0-9a-f]{2}:/i.test(h) || /^fe[89ab][0-9a-f]:/i.test(h)))
  ) {
    return 'DIRECT';
  }
  return ${JSON.stringify(publicRoute)};
}`;
}

/**
 * 生成 Chromium proxy-bypass-list 规则字符串
 */
export function buildProxyBypassList(extraHosts: string[] = []): string {
  const unique = new Set<string>(DEFAULT_PROXY_BYPASS_RULES);
  for (const host of extraHosts) {
    const cleaned = host.trim().toLowerCase();
    if (cleaned) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique).join(',');
}

/**
 * 截断过长的菜单栏展示文本，按中英文视觉宽度控制上限，避免撑爆 macOS 状态栏
 */
export function formatTrayText(text: string, maxUnits = 26): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  let units = 0;
  let out = '';
  for (const ch of cleaned) {
    const code = ch.codePointAt(0) ?? 0;
    const width = code > 0x2e7f ? 2 : 1;
    if (units + width > maxUnits) {
      return `${out.trimEnd()}…`;
    }
    out += ch;
    units += width;
  }
  return out;
}
