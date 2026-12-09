import { describe, expect, it, vi } from 'vitest';
import { PlaybackStore } from '../src/main/state/PlaybackStore';

describe('PlaybackStore 播放状态仓库', () => {
  it('规范化输入并在等价状态更新时短路跳过重复广播', () => {
    const store = new PlaybackStore();
    const listener = vi.fn();
    store.subscribe(listener);

    store.update({
      title: '  夜曲  ',
      artist: '周杰伦',
      isPlaying: true,
      position: 12,
      duration: 210,
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get().title).toBe('夜曲');

    // 传入等价状态（含多余空白与非法负数兜底）不应重复触发订阅回调
    store.update({
      title: '夜曲',
      artist: ' 周杰伦 ',
      isPlaying: true,
      position: 12,
      duration: 210,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    // 任一字段变化后正常通知订阅者
    store.update({
      title: '夜曲',
      artist: '周杰伦',
      isPlaying: true,
      position: 13,
      duration: 210,
    });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
