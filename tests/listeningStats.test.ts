import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ListeningStatsStore } from '../src/main/stats/ListeningStatsStore';
import type { PlaybackState } from '../src/shared/types';

const tempDirs: string[] = [];

function createTempStatsPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fn-music-stats-'));
  tempDirs.push(dir);
  return join(dir, 'listening-stats.json');
}

function makePlayback(overrides: Partial<PlaybackState> = {}): PlaybackState {
  return {
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    artworkUrl: 'http://nas/cover.jpg',
    isPlaying: true,
    position: 0,
    duration: 269,
    isFavorite: false,
    currentLyric: '',
    nextLyric: '',
    translatedLyric: '',
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('ListeningStatsStore 本地隐私听歌统计', () => {
  it('真实收听满 30 秒计 1 次有效完播，快速切歌与休眠时间大跳变不虚增数据', () => {
    const filePath = createTempStatsPath();
    const store = new ListeningStatsStore(filePath);
    const baseMs = new Date(2026, 11, 28, 22, 10, 0).getTime();

    // 首帧建立时间锚点
    store.onPlaybackState(makePlayback({ position: 0 }), baseMs);
    // 听 10 秒后切歌，未满 30 秒不应计入 playCount
    store.onPlaybackState(makePlayback({ position: 10 }), baseMs + 10_000);
    expect(store.getSummary('week', new Date(baseMs + 10_000)).totalPlays).toBe(0);
    expect(store.getSummary('week', new Date(baseMs + 10_000)).totalSeconds).toBe(10);

    // 切到新歌《七里香》，连续听满 32 秒（分 3 步推进）
    const t2 = baseMs + 20_000;
    store.onPlaybackState(makePlayback({ title: '七里香', position: 0 }), t2);
    store.onPlaybackState(makePlayback({ title: '七里香', position: 12 }), t2 + 12_000);
    store.onPlaybackState(makePlayback({ title: '七里香', position: 24 }), t2 + 24_000);
    store.onPlaybackState(makePlayback({ title: '七里香', position: 32 }), t2 + 32_000);

    // 模拟系统休眠产生 60 秒跨度跳变（>15s 单步上限），应安全忽略不虚增
    store.onPlaybackState(makePlayback({ title: '七里香', position: 33 }), t2 + 92_000);

    const summary = store.getSummary('all', new Date(t2 + 92_000));
    expect(summary.totalPlays).toBe(1);
    expect(summary.totalSeconds).toBe(42);
    expect(summary.streakDays).toBe(1);
    expect(summary.peakPeriodLabel).toContain('深夜沉浸');
    expect(summary.topTracks[0]?.title).toBe('七里香');
    expect(summary.topTracks[0]?.playCount).toBe(1);

    // 验证同步落盘与重载一致性
    store.flushSync();
    const reloaded = new ListeningStatsStore(filePath);
    expect(reloaded.getSummary('all', new Date(t2 + 92_000)).totalSeconds).toBe(42);

    // 验证清空
    const cleared = reloaded.clear();
    expect(cleared.totalSeconds).toBe(0);
    expect(cleared.totalPlays).toBe(0);
  });

  it('关闭统计开关时完全跳过计数', () => {
    const store = new ListeningStatsStore(createTempStatsPath());
    store.setEnabled(false);
    const now = Date.now();
    store.onPlaybackState(makePlayback({ position: 0 }), now);
    store.onPlaybackState(makePlayback({ position: 10 }), now + 10_000);
    expect(store.getSummary('all').totalSeconds).toBe(0);
  });
});
