import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { STATS_FLUSH_INTERVAL_MS } from '../../shared/constants';
import {
  MAX_DAILY_STATS_DAYS,
  MAX_TRACK_STATS_ENTRIES,
  MIN_QUALIFIED_PLAY_SECONDS,
  buildTrackStatsKey,
  computeStatsSummary,
  createEmptyListeningStats,
  formatLocalDateKey,
  sanitizeListeningStats,
  type ListeningStatsData,
  type ListeningStatsSummary,
  type StatsTimeRange,
} from '../../shared/stats';
import type { PlaybackState } from '../../shared/types';

/**
 * 零轮询本地隐私听歌统计服务：
 * - 纯事件驱动（仅在收到 PlaybackStore 状态更新时计算时间戳差值，0 后台轮询定时器）
 * - 内存聚合 + 120s 极低频异步原子落盘 + 有界容量淘汰（文件恒定 <50KB）
 */
export class ListeningStatsStore {
  private data: ListeningStatsData;
  private enabled = true;
  private activeTrackKey = '';
  private activeTrackPlayedSec = 0;
  private activeTrackQualified = false;
  private lastPlayingTickMs: number | null = null;
  private lastPositionSec = 0;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    this.data = this.loadFromDisk();
  }

  setEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.enabled === next) return;
    this.enabled = next;
    if (!next) {
      this.lastPlayingTickMs = null;
    }
  }

  onPlaybackState(state: PlaybackState, nowMs = Date.now()): void {
    if (!this.enabled) return;

    const title = state.title.trim();
    if (!title || !state.isPlaying) {
      this.lastPlayingTickMs = null;
      this.lastPositionSec = state.position;
      return;
    }

    const nextKey = buildTrackStatsKey(title, state.artist);
    if (nextKey !== this.activeTrackKey) {
      this.activeTrackKey = nextKey;
      this.activeTrackPlayedSec = 0;
      this.activeTrackQualified = false;
      this.lastPlayingTickMs = nowMs;
      this.lastPositionSec = state.position;
      return;
    }

    // 单曲循环重播回到开头时，允许开启新一轮完播计次
    if (this.activeTrackQualified && state.position < 4 && this.lastPositionSec > 20) {
      this.activeTrackPlayedSec = 0;
      this.activeTrackQualified = false;
    }
    this.lastPositionSec = state.position;

    if (this.lastPlayingTickMs === null) {
      this.lastPlayingTickMs = nowMs;
      return;
    }

    const elapsedSec = (nowMs - this.lastPlayingTickMs) / 1000;
    this.lastPlayingTickMs = nowMs;
    // 单步合理范围保护（忽略系统休眠唤醒产生的大跨度时间跳变）
    if (elapsedSec <= 0 || elapsedSec > 15) {
      return;
    }

    this.recordElapsed(state, nextKey, elapsedSec, new Date(nowMs));
  }

  getSummary(range: StatsTimeRange, now = new Date()): ListeningStatsSummary {
    return computeStatsSummary(this.data, range, now);
  }

  clear(): ListeningStatsSummary {
    this.data = createEmptyListeningStats();
    this.activeTrackKey = '';
    this.activeTrackPlayedSec = 0;
    this.activeTrackQualified = false;
    this.lastPlayingTickMs = null;
    this.dirty = true;
    this.flushSync();
    return this.getSummary('week');
  }

  flushSync(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.pruneCapacity();
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.${process.pid}.sync.tmp`;
      writeFileSync(tmpPath, JSON.stringify(this.data), 'utf8');
      renameSync(tmpPath, this.filePath);
    } catch (err) {
      console.error('[FnMusic] 同步保存听歌统计失败:', err);
    }
  }

  private recordElapsed(
    state: PlaybackState,
    trackKey: string,
    elapsedSec: number,
    nowDate: Date,
  ): void {
    const rounded = Math.max(0, elapsedSec);
    const dateKey = formatLocalDateKey(nowDate);
    const hour = nowDate.getHours();

    this.data.totalSeconds = Math.round(this.data.totalSeconds + rounded);
    this.data.dailySeconds[dateKey] = Math.round((this.data.dailySeconds[dateKey] ?? 0) + rounded);
    this.data.hourlySeconds[hour] = Math.round((this.data.hourlySeconds[hour] ?? 0) + rounded);

    let entry = this.data.tracks[trackKey];
    if (!entry) {
      entry = {
        key: trackKey,
        title: state.title.trim(),
        artist: state.artist.trim() || '未知歌手',
        album: state.album.trim(),
        artworkUrl: state.artworkUrl.trim(),
        playCount: 0,
        totalSeconds: 0,
        lastPlayedAt: nowDate.getTime(),
        recentDailySeconds: {},
        recentDailyPlays: {},
      };
      this.data.tracks[trackKey] = entry;
    } else {
      if (state.artworkUrl.trim()) entry.artworkUrl = state.artworkUrl.trim();
      if (state.album.trim()) entry.album = state.album.trim();
      entry.lastPlayedAt = nowDate.getTime();
    }

    entry.totalSeconds = Math.round(entry.totalSeconds + rounded);
    entry.recentDailySeconds ??= {};
    entry.recentDailySeconds[dateKey] = Math.round((entry.recentDailySeconds[dateKey] ?? 0) + rounded);

    this.activeTrackPlayedSec += rounded;
    const threshold =
      state.duration >= 20
        ? Math.min(MIN_QUALIFIED_PLAY_SECONDS, Math.max(10, state.duration * 0.5))
        : MIN_QUALIFIED_PLAY_SECONDS;

    if (!this.activeTrackQualified && this.activeTrackPlayedSec >= threshold) {
      this.activeTrackQualified = true;
      this.data.totalPlays += 1;
      this.data.dailyPlays[dateKey] = (this.data.dailyPlays[dateKey] ?? 0) + 1;
      entry.playCount += 1;
      entry.recentDailyPlays ??= {};
      entry.recentDailyPlays[dateKey] = (entry.recentDailyPlays[dateKey] ?? 0) + 1;
    }

    this.dirty = true;
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (!this.dirty) return;
      this.dirty = false;
      this.pruneCapacity();
      const payload = JSON.stringify(this.data);
      this.writeChain = this.writeChain.then(async () => {
        try {
          mkdirSync(dirname(this.filePath), { recursive: true });
          const tmpPath = `${this.filePath}.${process.pid}.tmp`;
          await writeFile(tmpPath, payload, 'utf8');
          await rename(tmpPath, this.filePath);
        } catch (err) {
          console.error('[FnMusic] 异步保存听歌统计失败:', err);
        }
      });
    }, STATS_FLUSH_INTERVAL_MS);
  }

  private pruneCapacity(): void {
    const pruneDays = (map: Record<string, number>, maxDays: number) => {
      const keys = Object.keys(map);
      if (keys.length <= maxDays) return;
      keys.sort();
      for (let i = 0; i < keys.length - maxDays; i++) {
        delete map[keys[i]];
      }
    };
    pruneDays(this.data.dailySeconds, MAX_DAILY_STATS_DAYS);
    pruneDays(this.data.dailyPlays, MAX_DAILY_STATS_DAYS);

    const trackKeys = Object.keys(this.data.tracks);
    for (const key of trackKeys) {
      const item = this.data.tracks[key];
      if (item.recentDailySeconds) pruneDays(item.recentDailySeconds, 35);
      if (item.recentDailyPlays) pruneDays(item.recentDailyPlays, 35);
    }

    if (trackKeys.length > MAX_TRACK_STATS_ENTRIES) {
      const sorted = Object.values(this.data.tracks).sort(
        (a, b) => b.totalSeconds - a.totalSeconds || b.lastPlayedAt - a.lastPlayedAt,
      );
      for (let i = MAX_TRACK_STATS_ENTRIES; i < sorted.length; i++) {
        delete this.data.tracks[sorted[i].key];
      }
    }
  }

  private loadFromDisk(): ListeningStatsData {
    try {
      if (existsSync(this.filePath)) {
        const raw = readFileSync(this.filePath, 'utf8');
        return sanitizeListeningStats(JSON.parse(raw));
      }
    } catch {
      // 文件损坏时安全重置为空统计
    }
    return createEmptyListeningStats();
  }
}
