import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Music2,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { resolveAppDisplayName } from '../../shared/branding';
import { APP_DISPLAY_NAME, APP_VERSION } from '../../shared/constants';
import type { ProbeAttempt } from '../../shared/types';
import { normalizeMusicUrl } from '../../shared/url';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { cn } from '../lib/cn';
import { useSyncTheme } from '../lib/hooks';

type ConnectionPhase = 'setup' | 'probing' | 'connected' | 'failed';

const EQUALIZER_DELAYS = ['0ms', '160ms', '320ms', '120ms', '260ms'] as const;

export function LauncherApp() {
  useSyncTheme();
  const [displayName, setDisplayName] = useState(APP_DISPLAY_NAME);
  const [customIconUrl, setCustomIconUrl] = useState('');
  const [phase, setPhase] = useState<ConnectionPhase>('probing');
  const [status, setStatus] = useState(`正在连接${APP_DISPLAY_NAME}...`);
  const [subStatus, setSubStatus] = useState('自动探测局域网直连与外网线路');
  const [attempts, setAttempts] = useState<ProbeAttempt[]>([]);
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [canDirect, setCanDirect] = useState(false);
  const [setupLanUrl, setSetupLanUrl] = useState('');
  const [setupWanUrl, setSetupWanUrl] = useState('');
  const [setupError, setSetupError] = useState('');
  const [savingSetup, setSavingSetup] = useState(false);
  const consumedInitialReasonRef = useRef(false);

  const runProbe = useCallback(async (ignoreQueryReason = false) => {
    setPhase('probing');
    setCanDirect(false);
    setAttempts([]);
    setSetupError('');
    setStatus('正在连接飞牛音乐...');
    setSubStatus('自动探测局域网直连与外网线路');

    const config = await window.fnMusic.getConfig();
    const resolvedName = resolveAppDisplayName(config.customAppName);
    setDisplayName(resolvedName);
    setStatus(`正在连接${resolvedName}...`);
    if (config.customDockIconPath) {
      void window.fnMusic.getCustomIconPreview('dock').then((url) => setCustomIconUrl(url));
    } else {
      setCustomIconUrl('');
    }
    const targetFallback = config.lanUrl || config.wanUrl || '';
    setFallbackUrl(targetFallback);

    if (!targetFallback) {
      setPhase('setup');
      setStatus(`欢迎使用${resolvedName}`);
      setSubStatus(`首次使用请填写你的 NAS ${resolvedName}访问地址，支持局域网直连与外网兜底`);
      return;
    }

    // 主窗口加载失败或渲染进程异常回退时，先展示错误原因，由用户主动重试，避免死循环
    if (!ignoreQueryReason && !consumedInitialReasonRef.current) {
      consumedInitialReasonRef.current = true;
      const initialReason = new URLSearchParams(window.location.search).get('reason')?.trim();
      if (initialReason) {
        setPhase('failed');
        setStatus(`${resolvedName}连接中断`);
        setSubStatus(initialReason);
        setCanDirect(true);
        return;
      }
    }

    try {
      const result = await window.fnMusic.probeAndConnect(true);
      setAttempts(result.attempts);

      if (result.selectedUrl) {
        const modeLabel = result.selectedMode === 'lan' ? '局域网高速直连' : '外网安全线路';
        const hit = result.attempts.find((item) => item.url === result.selectedUrl);
        const latencyText = hit?.latencyMs != null ? ` · ${hit.latencyMs}ms` : '';
        setPhase('connected');
        setStatus('连接成功，即将进入');
        setSubStatus(`${modeLabel}${latencyText}`);
        return;
      }

      setPhase('failed');
      setStatus('未能探测到可用线路');
      setSubStatus('若 macOS 拦截了局域网探测权限，可尝试「直接进入」或检查线路配置');
      setCanDirect(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPhase('failed');
      setStatus('线路探测异常');
      setSubStatus(msg);
      setCanDirect(true);
    }
  }, []);

  useEffect(() => {
    void runProbe(false);
  }, [runProbe]);

  const handleSaveInitialSetup = async () => {
    const rawLan = setupLanUrl.trim();
    const rawWan = setupWanUrl.trim();
    const normalizedLan = rawLan ? normalizeMusicUrl(rawLan) : '';
    const normalizedWan = rawWan ? normalizeMusicUrl(rawWan) : '';

    if (rawLan && !normalizedLan) {
      setSetupError('局域网地址格式无效，例如 192.168.1.100:5666');
      return;
    }
    if (rawWan && !normalizedWan) {
      setSetupError('外网地址格式无效，请以 http:// 或 https:// 开头');
      return;
    }
    if (!normalizedLan && !normalizedWan) {
      setSetupError('请至少填写一个局域网或外网访问地址');
      return;
    }

    setSavingSetup(true);
    setSetupError('');
    try {
      await window.fnMusic.saveConfig({
        lanUrl: normalizedLan,
        wanUrl: normalizedWan,
      });
      await runProbe(true);
    } finally {
      setSavingSetup(false);
    }
  };

  const handleDirectEnter = () => {
    if (!fallbackUrl) return;
    setPhase('probing');
    setStatus(`正在直接载入${displayName}...`);
    setSubStatus(fallbackUrl);
    void window.fnMusic.navigateToUrl(fallbackUrl);
  };

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#0c0b13] px-6 text-white select-none">
      {/* 顶部透明拖拽区与右上角克制的设置入口 */}
      <div className="app-drag fixed inset-x-0 top-0 z-20 flex h-11 items-center justify-end px-4">
        <Button
          variant="ghost"
          size="iconSm"
          title="线路与偏好设置"
          onClick={() => void window.fnMusic.openSettings()}
          className="app-no-drag rounded-full text-white/45 hover:bg-white/[0.08] hover:text-white/90"
        >
          <Settings className="h-4 w-4" strokeWidth={1.9} />
        </Button>
      </div>

      {/* 双层沉浸式环境极光背景 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 h-[360px] w-[580px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,_rgba(var(--color-brand-rgb,249,61,99),0.26),_transparent_68%)] blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 left-1/2 h-[300px] w-[520px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,_rgba(116,92,255,0.16),_transparent_70%)] blur-3xl"
      />

      {/* 居中主舞台 */}
      <div className="relative z-10 flex w-full max-w-[460px] flex-col items-center">
        {/* 声波涟漪 + 液态玻璃品牌徽章 */}
        <div className="relative mb-7 flex h-24 w-24 items-center justify-center">
          {phase === 'probing' && (
            <>
              <span className="animate-fn-ripple pointer-events-none absolute inset-1 rounded-[26px] border border-brand/45" />
              <span className="animate-fn-ripple-delayed pointer-events-none absolute inset-1 rounded-[26px] border border-brand/30" />
            </>
          )}

          <div
            className={cn(
              'relative flex h-[76px] w-[76px] items-center justify-center overflow-hidden rounded-[24px] border border-white/20 bg-gradient-to-br from-brand via-brand to-brand-hover shadow-[0_18px_48px_rgba(var(--color-brand-rgb,249,61,99),0.42),inset_0_1px_1px_rgba(255,255,255,0.4)] transition-transform duration-500',
              phase === 'connected' && 'scale-105',
              phase === 'failed' && 'from-white/12 via-white/8 to-white/6 shadow-[0_14px_36px_rgba(0,0,0,0.45)]',
            )}
          >
            {customIconUrl ? (
              <img src={customIconUrl} alt={displayName} className="h-full w-full object-cover" />
            ) : (
              <Music2 className="h-9 w-9 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.25)]" strokeWidth={1.85} />
            )}
          </div>
        </div>

        {/* 品牌标题与版本标识 */}
        <div className="flex items-center gap-2">
          <h1 className="text-[22px] font-semibold tracking-tight text-white/95">
            {displayName}
          </h1>
          <span className="rounded-full border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-white/65 tabular-nums">
            {APP_VERSION}
          </span>
        </div>

        {/* 动态状态指示行 */}
        <div className="mt-4 flex items-center gap-2.5">
          {phase === 'probing' && (
            <div className="flex h-3.5 items-end gap-[2.5px]" aria-hidden="true">
              {EQUALIZER_DELAYS.map((delay, idx) => (
                <span
                  key={idx}
                  style={{ animationDelay: delay }}
                  className="animate-fn-eq-bar h-full w-[2.5px] origin-bottom rounded-full bg-gradient-to-t from-brand to-brand-soft"
                />
              ))}
            </div>
          )}
          {phase === 'setup' && (
            <Sparkles className="h-4 w-4 text-brand-soft" strokeWidth={2} />
          )}
          {phase === 'connected' && (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" strokeWidth={2} />
          )}
          {phase === 'failed' && (
            <AlertCircle className="h-4 w-4 text-amber-400" strokeWidth={2} />
          )}
          <span className="text-sm font-medium text-white/90">{status}</span>
        </div>

        <p className="mt-1.5 text-center text-xs text-white/45">{subStatus}</p>

        {/* 首次使用内联配置卡片 */}
        {phase === 'setup' && (
          <form
            className="mt-6 w-full space-y-3 rounded-2xl border border-white/[0.1] bg-white/[0.04] p-4 shadow-[0_20px_50px_rgba(0,0,0,0.45)] backdrop-blur-2xl"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveInitialSetup();
            }}
          >
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-white/80">
                局域网地址（优先直连）
              </label>
              <Input
                value={setupLanUrl}
                onChange={(e) => setSetupLanUrl(e.target.value)}
                placeholder="例如 http://192.168.1.100:5666/music/"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-white/80">
                外网 / FN Connect 地址（可选兜底）
              </label>
              <Input
                value={setupWanUrl}
                onChange={(e) => setSetupWanUrl(e.target.value)}
                placeholder="例如 https://music.example.com/music/"
              />
            </div>

            {setupError && <p className="text-xs text-amber-300">{setupError}</p>}

            <div className="flex items-center gap-2 pt-1">
              <Button type="submit" variant="primary" size="sm" disabled={savingSetup}>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />
                {savingSetup ? '正在连接...' : '保存并连接'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void window.fnMusic.openSettings()}
                className="ml-auto text-white/65 hover:text-white"
              >
                <Settings className="h-3.5 w-3.5" strokeWidth={1.9} />
                偏好设置
              </Button>
            </div>
          </form>
        )}

        {/* 仅在连接异常时渐进展开的玻璃诊断卡片 */}
        {phase === 'failed' && (
          <div className="mt-6 w-full rounded-2xl border border-white/[0.1] bg-white/[0.04] p-4 shadow-[0_20px_50px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
            {attempts.length > 0 && (
              <div className="mb-4 space-y-2">
                {attempts.map((item) => (
                  <div
                    key={`${item.label}-${item.url}`}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-white/85">{item.label}</div>
                      <div className="truncate text-[11px] text-white/45" title={item.url}>
                        {item.url}
                      </div>
                    </div>
                    <Badge variant={item.reachable ? 'success' : 'danger'} className="shrink-0">
                      {item.reachable ? `${item.latencyMs ?? 0}ms` : item.error || '不可达'}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {canDirect && (
                <Button variant="primary" size="sm" onClick={handleDirectEnter}>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.9} />
                  直接进入
                </Button>
              )}
              <Button variant="glass" size="sm" onClick={() => void runProbe(true)}>
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.9} />
                重新探测
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void window.fnMusic.openSettings()}
                className="ml-auto text-white/65 hover:text-white"
              >
                <Settings className="h-3.5 w-3.5" strokeWidth={1.9} />
                线路设置
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* 底部极简标识 */}
      <footer className="pointer-events-none fixed inset-x-0 bottom-5 text-center text-[11px] tracking-wide text-white/25">
        {displayName} macOS 桌面增强版
      </footer>
    </div>
  );
}
