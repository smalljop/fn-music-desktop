import { useCallback, useEffect, useState } from 'react';
import { Clock3, Flame, Headphones, Music2, Sparkles, Trash2 } from 'lucide-react';
import type { AppConfig, ListeningStatsSummary, StatsTimeRange } from '../../../shared/types';
import { Button } from '../../components/ui/Button';
import { Switch } from '../../components/ui/Switch';
import { cn } from '../../lib/cn';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface StatsTabProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string | null) => Promise<void>;
  showToast: (msg: string, isError?: boolean) => void;
}

const RANGE_OPTIONS: Array<{ id: StatsTimeRange; label: string }> = [
  { id: 'week', label: '近 7 天' },
  { id: 'month', label: '近 30 天' },
  { id: 'all', label: '全部累计' },
];

function formatDurationReadable(totalSec: number): string {
  if (!totalSec || totalSec <= 0) return '0 分钟';
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.max(1, Math.round((totalSec % 3600) / 60));
  if (hours <= 0) return `${mins} 分钟`;
  return `${hours} 小时 ${mins % 60} 分`;
}

export function StatsTab({ config, patchConfig, showToast }: StatsTabProps) {
  const [range, setRange] = useState<StatsTimeRange>('week');
  const [summary, setSummary] = useState<ListeningStatsSummary | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadSummary = useCallback(async (targetRange: StatsTimeRange) => {
    const res = await window.fnMusic.getListeningStatsSummary(targetRange);
    setSummary(res);
  }, []);

  useEffect(() => {
    void loadSummary(range);
  }, [range, loadSummary]);

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    setConfirmClear(false);
    const empty = await window.fnMusic.clearListeningStats();
    setSummary(empty);
    showToast('本地听歌统计已清空');
  };

  const maxHourSec = Math.max(1, ...(summary?.hourlySeconds ?? [1]));
  const maxTrackSec = Math.max(1, summary?.topTracks[0]?.totalSeconds ?? 1);

  return (
    <div className="space-y-4">
      <SettingCard title="本地隐私听歌统计">
        <SettingRow
          label="记录本地听歌统计"
          description="100% 存储在本地磁盘（<50KB），零后台轮询、不上传任何服务器"
        >
          <div className="flex items-center gap-2">
            <Button
              variant={confirmClear ? 'danger' : 'ghost'}
              size="xs"
              onClick={() => void handleClear()}
            >
              <Trash2 className="h-3 w-3" strokeWidth={1.9} />
              {confirmClear ? '确认清空' : '清空记录'}
            </Button>
            <Switch
              checked={config.listeningStatsEnabled}
              onCheckedChange={(checked) => void patchConfig({ listeningStatsEnabled: checked })}
            />
          </div>
        </SettingRow>
      </SettingCard>

      {/* 时间维度切换栏 */}
      <div className="flex items-center justify-between px-0.5">
        <div className="text-xs font-medium text-white/60">统计概览</div>
        <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-black/25 p-0.5">
          {RANGE_OPTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRange(item.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                range === item.id
                  ? 'bg-brand text-white shadow-sm'
                  : 'text-white/60 hover:text-white',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 宫格核心指标 */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-white/50">
            <Clock3 className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            累计收听时长
          </div>
          <div className="mt-1.5 text-base font-semibold text-white/95 tabular-nums">
            {formatDurationReadable(summary?.totalSeconds ?? 0)}
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-white/50">
            <Headphones className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            有效播放次数
          </div>
          <div className="mt-1.5 text-base font-semibold text-white/95 tabular-nums">
            {summary?.totalPlays ?? 0} 次
            <span className="ml-1.5 text-[11px] font-normal text-white/45">
              ({summary?.uniqueTracksCount ?? 0} 首)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-white/50">
            <Sparkles className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            偏爱听歌时段
          </div>
          <div className="mt-1.5 truncate text-sm font-semibold text-white/95">
            {summary?.peakPeriodLabel ?? '暂无画像'}
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-white/50">
            <Flame className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            连续听歌打卡
          </div>
          <div className="mt-1.5 text-base font-semibold text-white/95 tabular-nums">
            {summary?.streakDays ?? 0} 天
          </div>
        </div>
      </div>

      {/* 24 小时时段热力分布 */}
      <SettingCard title="24 小时活跃时段分布">
        <div className="py-3">
          <div className="flex h-20 items-end gap-1">
            {(summary?.hourlySeconds ?? Array.from({ length: 24 }, () => 0)).map((sec, hour) => {
              const ratio = sec > 0 ? Math.max(0.12, sec / maxHourSec) : 0.05;
              return (
                <div
                  key={hour}
                  title={`${hour}:00 - ${hour}:59 · ${formatDurationReadable(sec)}`}
                  className="flex h-full flex-1 flex-col justify-end"
                >
                  <div
                    style={{ height: `${Math.round(ratio * 100)}%` }}
                    className={cn(
                      'w-full rounded-t-sm transition-all',
                      sec > 0
                        ? 'bg-gradient-to-t from-brand/55 to-brand-hover'
                        : 'bg-white/[0.06]',
                    )}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] text-white/38 tabular-nums">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>23:00</span>
          </div>
        </div>
      </SettingCard>

      {/* Top 单曲与歌手榜 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <SettingCard title="最爱单曲 Top 8">
          <div className="divide-y divide-white/[0.05] py-1">
            {!summary || summary.topTracks.length === 0 ? (
              <div className="py-6 text-center text-xs text-white/40">
                听满 30 秒即可计入榜单
              </div>
            ) : (
              summary.topTracks.slice(0, 8).map((track, idx) => (
                <div key={track.key} className="flex items-center gap-2.5 py-2">
                  <span className="w-4 text-center text-[11px] font-semibold text-white/40 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-white/[0.1] bg-white/[0.05]">
                    {track.artworkUrl ? (
                      <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Music2 className="h-3.5 w-3.5 text-white/45" strokeWidth={1.9} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-white/90">{track.title}</div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        style={{ width: `${Math.max(8, Math.round((track.totalSeconds / maxTrackSec) * 100))}%` }}
                        className="h-full rounded-full bg-brand/80"
                      />
                    </div>
                  </div>
                  <div className="shrink-0 text-right text-[10px] text-white/50 tabular-nums">
                    <div>{track.playCount} 次</div>
                    <div>{Math.max(1, Math.round(track.totalSeconds / 60))}m</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </SettingCard>

        <SettingCard title="常听歌手 Top 6">
          <div className="divide-y divide-white/[0.05] py-1">
            {!summary || summary.topArtists.length === 0 ? (
              <div className="py-6 text-center text-xs text-white/40">暂无歌手记录</div>
            ) : (
              summary.topArtists.map((item, idx) => (
                <div key={item.artist} className="flex items-center justify-between py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-4 text-center text-[11px] font-semibold text-white/40 tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="truncate text-xs font-medium text-white/90">{item.artist}</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-white/50 tabular-nums">
                    {formatDurationReadable(item.totalSeconds)}
                  </span>
                </div>
              ))
            )}
          </div>
        </SettingCard>
      </div>
    </div>
  );
}
