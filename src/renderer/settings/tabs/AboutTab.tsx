import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  Music2,
  RefreshCw,
  Tag,
  User,
} from 'lucide-react';
import { resolveAppDisplayName } from '../../../shared/branding';
import {
  APP_DEVELOPER,
  APP_DEVELOPER_EMAIL,
  APP_RELEASES_URL,
  APP_REPO_URL,
  APP_VERSION,
} from '../../../shared/constants';
import type { AppConfig, UpdateCheckResult } from '../../../shared/types';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface AboutTabProps {
  config: AppConfig;
  showToast: (msg: string, isError?: boolean) => void;
}

export function AboutTab({ config, showToast }: AboutTabProps) {
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [customIconUrl, setCustomIconUrl] = useState('');
  const displayName = resolveAppDisplayName(config.customAppName);

  useEffect(() => {
    if (!config.customDockIconPath) {
      setCustomIconUrl('');
      return;
    }
    let active = true;
    void window.fnMusic.getCustomIconPreview('dock').then((url) => {
      if (active) setCustomIconUrl(url);
    });
    return () => {
      active = false;
    };
  }, [config.customDockIconPath]);

  const handleCopyEmail = () => {
    void navigator.clipboard?.writeText(APP_DEVELOPER_EMAIL).then(() => {
      setCopied(true);
      showToast('已复制联系邮箱');
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleCheckUpdate = async () => {
    setChecking(true);
    try {
      const result = await window.fnMusic.checkForUpdates();
      setUpdateResult(result);
      if (result.status === 'update-available') {
        showToast(`发现新版本 ${result.latestVersion}`);
      } else if (result.status === 'up-to-date') {
        showToast('当前已是最新版本');
      } else {
        showToast('检查更新失败，请检查网络', true);
      }
    } catch {
      showToast('检查更新异常', true);
    } finally {
      setChecking(false);
    }
  };

  const handleOpenExternal = (url: string) => {
    if (!url) return;
    void window.fnMusic.openExternalUrl(url);
  };

  return (
    <div className="space-y-4">
      {/* 顶部品牌名片 */}
      <section className="flex items-center gap-4 rounded-xl border border-white/[0.08] bg-gradient-to-br from-brand/15 via-white/[0.04] to-transparent p-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-brand/35 bg-brand/20 text-brand-soft shadow-[0_8px_24px_rgba(var(--color-brand-rgb,249,61,99),0.22)]">
          {customIconUrl ? (
            <img src={customIconUrl} alt={displayName} className="h-full w-full object-cover" />
          ) : (
            <Music2 className="h-6 w-6" strokeWidth={1.9} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-white/95">{displayName} 桌面增强版</h2>
            <Badge variant="brand">{APP_VERSION}</Badge>
          </div>
          <p className="mt-1 text-xs text-white/55">
            面向 macOS 打造的飞牛音乐桌面客户端，支持沉浸式顶栏、桌面歌词、多风格实时频谱律动与 10 段专业音效。
          </p>
        </div>
      </section>

      {/* 软件更新（支持 GitHub 官方与国内加速镜像自动回退） */}
      <SettingCard title="软件更新">
        <SettingRow
          label="检查新版本"
          description="优先直连 GitHub 官方源，国内不通时自动切换国内 CDN 与镜像加速下载"
        >
          <Button
            variant="glass"
            size="sm"
            disabled={checking}
            onClick={() => void handleCheckUpdate()}
          >
            {checking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.9} />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.9} />
            )}
            {checking ? '正在检查...' : '检查更新'}
          </Button>
        </SettingRow>

        {updateResult && (
          <div className="space-y-2.5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {updateResult.status === 'update-available' && (
                <Badge variant="brand">发现新版本 {updateResult.latestVersion}</Badge>
              )}
              {updateResult.status === 'up-to-date' && (
                <Badge variant="success">已是最新版本（{updateResult.latestVersion}）</Badge>
              )}
              {updateResult.status === 'error' && <Badge variant="danger">检查失败</Badge>}
              {updateResult.source !== 'none' && (
                <span className="text-[11px] text-white/45">
                  检测通道：{updateResult.sourceLabel}
                </span>
              )}
            </div>

            {updateResult.status === 'update-available' && (
              <>
                {updateResult.releaseNotes && (
                  <p className="line-clamp-3 whitespace-pre-line rounded-lg border border-white/[0.06] bg-black/25 px-3 py-2 text-[11px] leading-relaxed text-white/70">
                    {updateResult.releaseNotes}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {updateResult.mirrorDownloadUrl && (
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => handleOpenExternal(updateResult.mirrorDownloadUrl)}
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.9} />
                      国内镜像下载（推荐）
                    </Button>
                  )}
                  <Button
                    variant="glass"
                    size="xs"
                    onClick={() =>
                      handleOpenExternal(updateResult.downloadUrl || updateResult.releaseUrl)
                    }
                  >
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.9} />
                    GitHub 官方下载
                  </Button>
                </div>
              </>
            )}

            {updateResult.status === 'error' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/60">
                <span>{updateResult.error}</span>
                <Button
                  variant="glass"
                  size="xs"
                  onClick={() => handleOpenExternal(APP_RELEASES_URL)}
                >
                  <ExternalLink className="h-3 w-3" strokeWidth={1.9} />
                  打开 Releases
                </Button>
              </div>
            )}
          </div>
        )}
      </SettingCard>

      {/* 版本与开发者信息 */}
      <SettingCard title="应用与开发者信息">
        <SettingRow label="当前版本" description="飞牛音乐 macOS 桌面增强版">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90 tabular-nums">
            <Tag className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            {APP_VERSION}
          </span>
        </SettingRow>

        <SettingRow label="开源仓库" description="查看源码、提交反馈与历史版本">
          <Button variant="glass" size="xs" onClick={() => handleOpenExternal(APP_REPO_URL)}>
            <Globe className="h-3.5 w-3.5" strokeWidth={1.9} />
            GitHub 主页
          </Button>
        </SettingRow>

        <SettingRow label="开发者" description="维护与独立开发">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90">
            <User className="h-3.5 w-3.5 text-white/60" strokeWidth={1.9} />
            {APP_DEVELOPER}
          </span>
        </SettingRow>

        <SettingRow label="联系邮箱" description="问题反馈与功能建议">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-white/80">
              <Mail className="h-3.5 w-3.5 text-white/55" strokeWidth={1.9} />
              {APP_DEVELOPER_EMAIL}
            </span>
            <Button variant="glass" size="xs" onClick={handleCopyEmail}>
              {copied ? (
                <Check className="h-3 w-3 text-emerald-300" strokeWidth={2} />
              ) : (
                <Copy className="h-3 w-3" strokeWidth={1.9} />
              )}
              {copied ? '已复制' : '复制'}
            </Button>
          </div>
        </SettingRow>
      </SettingCard>
    </div>
  );
}
