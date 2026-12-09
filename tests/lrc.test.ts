import { describe, expect, it } from 'vitest';
import {
  extractLyricContentFromPayload,
  findActiveLyricIndex,
  parseLyrics,
} from '../src/shared/lrc';

describe('歌词解析与匹配', () => {
  it('解析标准 LRC、多时间戳、偏移量与双语翻译行', () => {
    const raw = [
      '[ti:测试曲目]',
      '[offset:500]',
      '[00:01.00]Hello World',
      '[00:01.00]你好世界',
      '[00:05.00][00:10.00]Chorus Line',
    ].join('\n');

    const lines = parseLyrics(raw);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({ time: 1.5, text: 'Hello World', translation: '你好世界' });
    expect(lines[1]).toEqual({ time: 5.5, text: 'Chorus Line' });
    expect(lines[2]).toEqual({ time: 10.5, text: 'Chorus Line' });
  });

  it('解析 YRC 与增强逐字 LRC', () => {
    const raw = [
      '[1200,3000](1200,500,0)风(1700,500,0)吹过',
      '[00:04.50]<00:04.50>夏<00:04.80>天',
    ].join('\n');

    const lines = parseLyrics(raw);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ time: 1.2, text: '风吹过' });
    expect(lines[1]).toEqual({ time: 4.5, text: '夏天' });
  });

  it('二分查找当前歌词并在首句之前返回 -1', () => {
    const lines = parseLyrics('[00:05.00]第一句\n[00:10.00]第二句');
    expect(findActiveLyricIndex(lines, 0)).toBe(-1);
    expect(findActiveLyricIndex(lines, 4.5)).toBe(-1);
    expect(findActiveLyricIndex(lines, 5.0)).toBe(0);
    expect(findActiveLyricIndex(lines, 9.9)).toBe(0);
    expect(findActiveLyricIndex(lines, 10.0)).toBe(1);
    expect(findActiveLyricIndex(lines, -3)).toBe(-1);
    expect(findActiveLyricIndex([], 5)).toBe(-1);
  });

  it('从飞牛音乐多种响应结构中提取歌词内容', () => {
    expect(
      extractLyricContentFromPayload({
        data: {
          preferred: 'g2',
          list: [
            { guid: 'g1', content: '[00:01.00]错误版本' },
            { guid: 'g2', content: '[00:01.00]首选版本' },
          ],
        },
      }),
    ).toBe('[00:01.00]首选版本');

    expect(
      extractLyricContentFromPayload({
        data: { preferred: { lrc: '[00:02.00]对象首选' } },
      }),
    ).toBe('[00:02.00]对象首选');

    expect(extractLyricContentFromPayload(null)).toBe('');
  });
});
