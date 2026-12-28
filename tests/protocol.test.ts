import { describe, expect, it } from 'vitest';
import { parseProtocolUrl, resolveAutomationCommand } from '../src/shared/protocol';

describe('fnmusic:// 协议与自动化指令解析 (protocol)', () => {
  it('解析标准播控协议 URL（兼容双斜杠与三斜杠格式）', () => {
    expect(parseProtocolUrl('fnmusic://toggle')).toEqual({
      type: 'player',
      command: 'toggle',
    });
    expect(parseProtocolUrl('fnmusic:///next')).toEqual({
      type: 'player',
      command: 'next',
    });
    expect(parseProtocolUrl('fnmusic://like')).toEqual({
      type: 'player',
      command: 'favorite',
    });
    expect(parseProtocolUrl('fnmusic://seek?pos=92.5')).toEqual({
      type: 'seek',
      positionSec: 92.5,
    });
  });

  it('解析浮窗开关与音效场景切换指令', () => {
    expect(parseProtocolUrl('fnmusic://lyrics?action=on')).toEqual({
      type: 'lyrics',
      mode: 'on',
    });
    expect(parseProtocolUrl('fnmusic://notch?action=off')).toEqual({
      type: 'notch',
      mode: 'off',
    });
    expect(parseProtocolUrl('fnmusic://mini')).toEqual({
      type: 'mini',
      mode: 'toggle',
    });
    expect(parseProtocolUrl('fnmusic://scene?id=livehouse')).toEqual({
      type: 'scene',
      sceneId: 'livehouse',
    });
    expect(parseProtocolUrl('fnmusic://settings')).toEqual({
      type: 'window',
      target: 'settings',
    });
  });

  it('拒绝非法协议头、未知指令与越界参数', () => {
    expect(parseProtocolUrl('https://example.com/toggle')).toBeNull();
    expect(parseProtocolUrl('fnmusic://unknown-cmd')).toBeNull();
    expect(parseProtocolUrl('fnmusic://seek?pos=-5')).toBeNull();
    expect(parseProtocolUrl('fnmusic://scene?id=invalid-scene')).toBeNull();
    expect(resolveAutomationCommand('')).toBeNull();
  });
});
