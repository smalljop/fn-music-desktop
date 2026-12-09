import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  buildProxyBypassList,
  buildProxyBypassPacScript,
  extractHostname,
  extractInsecureOrigins,
  formatTrayText,
  isPrivateOrLocalHost,
  normalizeMusicUrl,
} from '../src/shared/url';

describe('URL 与代理绕过工具', () => {
  it('规范化飞牛音乐地址并自动补全协议与 /music/ 路径', () => {
    expect(normalizeMusicUrl('192.168.1.100:5666')).toBe('http://192.168.1.100:5666/music/');
    expect(normalizeMusicUrl('https://nas.example.com')).toBe('https://nas.example.com/music/');
    expect(normalizeMusicUrl('http://192.168.1.100:5666/custom/path')).toBe(
      'http://192.168.1.100:5666/custom/path',
    );
    expect(normalizeMusicUrl('   ')).toBe('');
    expect(normalizeMusicUrl('ftp://192.168.1.100')).toBe('');
    expect(normalizeMusicUrl('javascript:alert(1)')).toBe('');
  });

  it('正确识别私有局域网与本地主机', () => {
    expect(isPrivateOrLocalHost('localhost')).toBe(true);
    expect(isPrivateOrLocalHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrLocalHost('192.168.1.100')).toBe(true);
    expect(isPrivateOrLocalHost('10.0.0.5')).toBe(true);
    expect(isPrivateOrLocalHost('172.16.0.1')).toBe(true);
    expect(isPrivateOrLocalHost('172.31.255.254')).toBe(true);
    expect(isPrivateOrLocalHost('172.32.0.1')).toBe(false);
    expect(isPrivateOrLocalHost('my-nas.local')).toBe(true);
    expect(isPrivateOrLocalHost('8.8.8.8')).toBe(false);
    expect(isPrivateOrLocalHost('music.example.com')).toBe(false);
    // 防止 fc*/fd* 公网域名被误判为 IPv6 ULA 私有地址
    expect(isPrivateOrLocalHost('fc2.com')).toBe(false);
    expect(isPrivateOrLocalHost('fdroid.org')).toBe(false);
    expect(isPrivateOrLocalHost('fd12:3456::1')).toBe(true);
    expect(isPrivateOrLocalHost('fe80::1')).toBe(true);
  });

  it('提取非加密 HTTP 源供 SecureContext 标记使用', () => {
    expect(
      extractInsecureOrigins([
        'http://192.168.1.100:5666/music/',
        'https://nas.example.com/music/',
        '192.168.1.100:5666/other',
        '',
      ]),
    ).toEqual(['http://192.168.1.100:5666']);
  });

  it('生成的 PAC 脚本可正确绕过局域网与自定义主机并为公网保留代理回退', () => {
    const pacCode = buildProxyBypassPacScript(['custom-nas.home'], 'PROXY 127.0.0.1:7897');
    const sandbox = {
      isPlainHostName: (h: string) => !h.includes('.'),
      shExpMatch: (str: string, pattern: string) => {
        const re = new RegExp(`^${pattern.replace(/\./g, '\\.').replace(/\*/g, '.*')}$`);
        return re.test(str);
      },
      FindProxyForURL: null as unknown as (url: string, host: string) => string,
    };
    vm.runInNewContext(pacCode, sandbox);

    expect(sandbox.FindProxyForURL('http://192.168.1.100:5666/music/', '192.168.1.100')).toBe('DIRECT');
    expect(sandbox.FindProxyForURL('http://custom-nas.home:5666/music/', 'custom-nas.home')).toBe('DIRECT');
    expect(sandbox.FindProxyForURL('http://[fd12::1]:5666/music/', '[fd12::1]')).toBe('DIRECT');
    expect(sandbox.FindProxyForURL('https://fc2.com/', 'fc2.com')).toBe('PROXY 127.0.0.1:7897; DIRECT');
    expect(sandbox.FindProxyForURL('https://music.example.com/', 'music.example.com')).toBe(
      'PROXY 127.0.0.1:7897; DIRECT',
    );
  });

  it('生成包含私有网段与自定义主机的代理绕过列表', () => {
    const list = buildProxyBypassList(['192.168.1.100', 'my-nas.home', '192.168.1.100']);
    expect(list).toContain('192.168.0.0/16');
    expect(list).toContain('192.168.1.100');
    expect(list).toContain('my-nas.home');
    expect(list.split(',').filter((x) => x === '192.168.1.100')).toHaveLength(1);
  });

  it('提取主机名并处理 IPv6 方括号', () => {
    expect(extractHostname('http://192.168.1.100:5666/music/')).toBe('192.168.1.100');
    expect(extractHostname('http://[::1]:5666/music/')).toBe('::1');
    expect(extractHostname('not-a-url')).toBe('');
  });

  it('按视觉宽度安全截断菜单栏文本', () => {
    expect(formatTrayText('   夜曲   -   周杰伦   ', 26)).toBe('夜曲 - 周杰伦');
    expect(formatTrayText('一二三四五六七八九十十一十二', 10)).toBe('一二三四五…');
    expect(formatTrayText('   ')).toBe('');
  });
});
