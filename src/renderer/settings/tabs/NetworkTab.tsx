import { useEffect, useRef, useState } from 'react';
import { Loader2, Save, Trash2, Wifi } from 'lucide-react';
import type { AppConfig } from '../../../shared/types';
import { normalizeMusicUrl } from '../../../shared/url';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface NetworkTabProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string) => Promise<void>;
  showToast: (msg: string, isError?: boolean) => void;
}

export function NetworkTab({ config, patchConfig, showToast }: NetworkTabProps) {
  const [lanUrl, setLanUrl] = useState(config.lanUrl);
  const [wanUrl, setWanUrl] = useState(config.wanUrl);
  const [probeTimeoutMs, setProbeTimeoutMs] = useState(String(config.probeTimeoutMs));
  const [probing, setProbing] = useState(false);
  const [probeMsg, setProbeMsg] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setLanUrl(config.lanUrl);
    setWanUrl(config.wanUrl);
    setProbeTimeoutMs(String(config.probeTimeoutMs));
  }, [config.lanUrl, config.wanUrl, config.probeTimeoutMs]);

  const validateAndSave = async (): Promise<boolean> => {
    const rawLan = lanUrl.trim();
    const rawWan = wanUrl.trim();
    const normalizedLan = rawLan ? normalizeMusicUrl(rawLan) : '';
    const normalizedWan = rawWan ? normalizeMusicUrl(rawWan) : '';

    if (rawLan && !normalizedLan) {
      showToast('局域网地址格式无效', true);
      return false;
    }
    if (rawWan && !normalizedWan) {
      showToast('外网地址格式无效', true);
      return false;
    }
    if (!normalizedLan && !normalizedWan) {
      showToast('请至少填写一个有效地址', true);
      return false;
    }

    const timeout = Math.min(10000, Math.max(500, Number(probeTimeoutMs) || 2000));
    await patchConfig({ lanUrl: normalizedLan, wanUrl: normalizedWan, probeTimeoutMs: timeout }, '线路配置已保存');
    return true;
  };

  const handleProbeNow = async () => {
    const ok = await validateAndSave();
    if (!ok) return;
    setProbing(true);
    setProbeMsg('正在测速...');
    try {
      const result = await window.fnMusic.probeAndConnect(true);
      if (result.selectedUrl) {
        const modeText = result.selectedMode === 'lan' ? '局域网直连' : '外网线路';
        const latency = result.attempts.find((a) => a.reachable)?.latencyMs;
        setProbeMsg(`已切换至${modeText} (${latency ?? '-'}ms)`);
        showToast(`已切至${modeText}`);
      } else {
        setProbeMsg('所有配置线路均不可达');
        showToast('线路测速不可达', true);
      }
    } finally {
      setProbing(false);
    }
  };

  const handleClearSession = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => setConfirmClear(false), 3500);
      return;
    }

    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    setConfirmClear(false);
    setClearing(true);
    try {
      await window.fnMusic.clearSessionData();
      showToast('已清除登录态与网页缓存');
    } catch {
      showToast('清除缓存失败，请重试', true);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-4">
      <SettingCard title="NAS 飞牛音乐连接地址（自动绕过本地代理）">
        <div className="space-y-3 py-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-white/80">局域网地址（优先直连）</label>
            <Input
              value={lanUrl}
              onChange={(e) => setLanUrl(e.target.value)}
              placeholder="例如 http://192.168.1.100:5666/music/"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-white/80">外网地址（可选兜底）</label>
            <Input
              value={wanUrl}
              onChange={(e) => setWanUrl(e.target.value)}
              placeholder="例如 https://music.example.com/music/"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-white/80">探测超时时间（毫秒）</label>
            <Input
              type="number"
              min={500}
              max={10000}
              step={100}
              value={probeTimeoutMs}
              onChange={(e) => setProbeTimeoutMs(e.target.value)}
              className="w-36 tabular-nums"
            />
          </div>
        </div>
      </SettingCard>

      <div className="flex flex-wrap items-center gap-2.5 px-1">
        <Button variant="primary" onClick={() => void validateAndSave()}>
          <Save className="h-3.5 w-3.5" strokeWidth={1.9} />
          保存线路配置
        </Button>
        <Button variant="glass" disabled={probing} onClick={() => void handleProbeNow()}>
          {probing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.9} />
          ) : (
            <Wifi className="h-3.5 w-3.5" strokeWidth={1.9} />
          )}
          立即测速并切换
        </Button>
        {probeMsg && <span className="text-xs text-white/65 tabular-nums">{probeMsg}</span>}
      </div>

      <SettingCard title="会话与缓存管理">
        <SettingRow
          label="清除登录态与网页缓存"
          description="遇到页面白屏、登录异常或需要切换 NAS 账号时使用，不会删除你的偏好设置"
        >
          <Button
            variant={confirmClear ? 'danger' : 'glass'}
            size="sm"
            disabled={clearing}
            onClick={() => void handleClearSession()}
          >
            {clearing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.9} />
            ) : (
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            )}
            {clearing ? '正在清除...' : confirmClear ? '再次点击确认清除' : '清除登录态与缓存'}
          </Button>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
