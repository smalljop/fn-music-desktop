import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigStore, createDefaultConfig, sanitizeConfig } from '../src/main/config/ConfigStore';
import { DEFAULT_LAN_URL } from '../src/shared/constants';

const tempDirs: string[] = [];

function createTempConfigPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fn-music-cfg-'));
  tempDirs.push(dir);
  return join(dir, 'config.json');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('ConfigStore 与配置规范化', () => {
  it('规范化非法数值范围与无效枚举值', () => {
    const cfg = sanitizeConfig({
      lanUrl: '192.168.1.100:5666',
      probeTimeoutMs: 10,
      desktopLyricsFontSize: 120,
      desktopLyricsOffsetMs: 99999,
      desktopLyricsTheme: 'bad-theme' as never,
      vibrancyMode: 'invalid' as never,
      visualizerStyle: 'invalid-style' as never,
      mainWindowBounds: { x: 10, y: 20, width: 30, height: 40 },
      miniPlayerBounds: { x: 10, y: 20, width: 328, height: 100 },
      audioEffects: {
        enabled: true,
        preset: 'bass',
        bands: [50, -50],
        loudnessNormalization: true,
        vocalEnhancement: 150,
        stereoWidth: 75,
        smoothFade: true,
      },
      shortcuts: {
        togglePlay: 'CommandOrControl+Shift+Space',
        nextTrack: 'NotAValidKey',
      } as never,
    });

    expect(cfg.lanUrl).toBe('http://192.168.1.100:5666/music/');
    expect(createDefaultConfig().lanUrl).toBe(DEFAULT_LAN_URL);
    expect(cfg.probeTimeoutMs).toBe(500);
    expect(cfg.desktopLyricsFontSize).toBe(48);
    expect(cfg.desktopLyricsOffsetMs).toBe(5000);
    expect(cfg.desktopLyricsTheme).toBe('theme-white');
    expect(cfg.vibrancyMode).toBe('none');
    expect(cfg.visualizerStyle).toBe('bars');
    expect(cfg.mainWindowBounds).toBeNull();
    expect(cfg.miniPlayerBounds).toEqual({ x: 10, y: 20, width: 328, height: 100 });
    expect(cfg.audioEffects.bands[0]).toBe(12);
    expect(cfg.audioEffects.bands[1]).toBe(-12);
    expect(cfg.audioEffects.vocalEnhancement).toBe(100);
    expect(cfg.shortcuts.togglePlay).toBe('CommandOrControl+Shift+Space');
    expect(cfg.shortcuts.nextTrack).toBe('Control+CommandOrControl+Right');
  });

  it('原子持久化配置并在损坏 JSON 时回退默认值', async () => {
    const filePath = createTempConfigPath();
    const store = new ConfigStore(filePath);
    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    expect(store.get()).toEqual(createDefaultConfig());

    const saved = store.save({
      wanUrl: 'https://nas.example.com',
      desktopLyricsEnabled: true,
      desktopLyricsFontSize: 30,
      vibrancyMode: 'under-window',
      audioOutputDeviceId: 'speaker-1',
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(saved.wanUrl).toBe('https://nas.example.com/music/');
    expect(saved.vibrancyMode).toBe('under-window');
    expect(saved.audioOutputDeviceId).toBe('speaker-1');

    // 等待异步原子写盘完成并重新加载验证磁盘一致性
    await store.flush();
    const reloaded = new ConfigStore(filePath);
    expect(reloaded.get()).toEqual(saved);

    // 验证退出前 flushSync 同步冲刷能力
    const savedSync = store.save({ desktopLyricsFontSize: 36 });
    store.flushSync();
    expect(new ConfigStore(filePath).get()).toEqual(savedSync);

    unsub();

    // 写入损坏 JSON 应优雅回退默认值
    writeFileSync(filePath, '{ broken-json', 'utf8');
    const recovered = new ConfigStore(filePath);
    expect(recovered.get()).toEqual(createDefaultConfig());
  });

  it('规范化自定义歌词颜色（统一单一数据源）', () => {
    expect(sanitizeConfig({ desktopLyricsColor: ' #FFAA33 ' }).desktopLyricsColor).toBe('#ffaa33');
    expect(sanitizeConfig({ desktopLyricsColor: 'not-a-color' }).desktopLyricsColor).toBe('');
    expect(sanitizeConfig({ desktopLyricsColor: '#fff' }).desktopLyricsColor).toBe('');
  });

  it('规范化自定义应用名称与 Dock/托盘图标配置', () => {
    const cfg = sanitizeConfig({
      customAppName: '  私人   音乐台  ',
      customDockIconPath: ' /tmp/dock-1.png ',
      customTrayIconPath: 'bad\u0000path.png',
      customTrayIconTemplate: true,
    });

    expect(cfg.customAppName).toBe('私人 音乐台');
    expect(cfg.customDockIconPath).toBe('/tmp/dock-1.png');
    expect(cfg.customTrayIconPath).toBe('');
    expect(cfg.customTrayIconTemplate).toBe(true);
  });

  it('配置未发生实际变更时短路跳过冗余写盘与广播', async () => {
    const filePath = createTempConfigPath();
    const store = new ConfigStore(filePath);
    const listener = vi.fn();
    store.subscribe(listener);

    store.save({ desktopLyricsFontSize: 28 });
    expect(listener).toHaveBeenCalledTimes(1);

    // 再次保存等价配置不应触发重复广播
    store.save({ desktopLyricsFontSize: 28 });
    expect(listener).toHaveBeenCalledTimes(1);
    await store.flush();
  });

  it('在途异步写入期间调用 flushSync 不会被旧值覆盖', async () => {
    const filePath = createTempConfigPath();
    const store = new ConfigStore(filePath);

    // 连续触发异步写盘并立即同步冲刷最新值
    store.save({ desktopLyricsFontSize: 26 });
    const latest = store.save({ desktopLyricsFontSize: 42 });
    store.flushSync();

    // 等待早期在途异步写盘链路排空后，磁盘仍必须保留最新同步冲刷的配置
    await store.flush();
    expect(new ConfigStore(filePath).get()).toEqual(latest);
  });

  it('flushSync 遇到不可写路径时静默兜底且保留脏标记以便后续重试', async () => {
    const filePath = createTempConfigPath();
    const store = new ConfigStore(filePath);
    // 删除父目录模拟退出期磁盘不可写
    const parentDir = join(filePath, '..');
    rmSync(parentDir, { recursive: true, force: true });
    const saved = store.save({ desktopLyricsFontSize: 32 });
    expect(() => store.flushSync()).not.toThrow();

    // 目录恢复后再次 flushSync 应仍能成功落盘
    mkdirSync(parentDir, { recursive: true });
    store.flushSync();
    await store.flush();
    expect(new ConfigStore(filePath).get()).toEqual(saved);
  });
});
