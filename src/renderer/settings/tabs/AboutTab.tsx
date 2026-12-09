import { useState } from 'react';
import { Check, Copy, Mail, Music2, Tag, User } from 'lucide-react';
import {
  APP_DEVELOPER,
  APP_DEVELOPER_EMAIL,
  APP_DISPLAY_NAME,
  APP_VERSION,
} from '../../../shared/constants';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SettingCard, SettingRow } from '../components/SettingRow';

interface AboutTabProps {
  showToast: (msg: string, isError?: boolean) => void;
}

export function AboutTab({ showToast }: AboutTabProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyEmail = () => {
    void navigator.clipboard?.writeText(APP_DEVELOPER_EMAIL).then(() => {
      setCopied(true);
      showToast('已复制联系邮箱');
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="space-y-4">
      {/* 顶部品牌名片 */}
      <section className="flex items-center gap-4 rounded-xl border border-white/[0.08] bg-gradient-to-br from-brand/15 via-white/[0.04] to-transparent p-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand/35 bg-brand/20 text-brand-soft shadow-[0_8px_24px_rgba(var(--color-brand-rgb,249,61,99),0.22)]">
          <Music2 className="h-6 w-6" strokeWidth={1.9} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-white/95">{APP_DISPLAY_NAME} 桌面增强版</h2>
            <Badge variant="brand">{APP_VERSION}</Badge>
          </div>
          <p className="mt-1 text-xs text-white/55">
            面向 macOS 打造的飞牛音乐桌面客户端，支持沉浸式顶栏、桌面歌词、多风格实时频谱律动与 10 段专业音效。
          </p>
        </div>
      </section>

      {/* 版本与开发者信息 */}
      <SettingCard title="应用与开发者信息">
        <SettingRow label="当前版本" description="飞牛音乐 macOS 桌面增强版">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90 tabular-nums">
            <Tag className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            {APP_VERSION}
          </span>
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
