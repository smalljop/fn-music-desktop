import { useState } from 'react';
import { Check, Copy, Link2, Terminal } from 'lucide-react';
import type { AppConfig } from '../../../shared/types';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Switch } from '../../components/ui/Switch';
import { SettingCard, SettingRow } from './SettingRow';

interface AutomationCardProps {
  config: AppConfig;
  patchConfig: (partial: Partial<AppConfig>, toast?: string) => Promise<void>;
}

const URL_SCHEME_PRESETS = [
  { label: '播放 / 暂停', url: 'fnmusic://toggle' },
  { label: '下一首', url: 'fnmusic://next' },
  { label: '上一首', url: 'fnmusic://previous' },
  { label: '收藏当前歌曲', url: 'fnmusic://like' },
  { label: '开关桌面歌词', url: 'fnmusic://lyrics?action=toggle' },
  { label: '开关灵动岛', url: 'fnmusic://notch?action=toggle' },
  { label: '开关迷你窗', url: 'fnmusic://mini?action=toggle' },
  { label: '切换 Livehouse 音效', url: 'fnmusic://scene?id=livehouse' },
] as const;

export function AutomationCard({ config, patchConfig }: AutomationCardProps) {
  const [copiedText, setCopiedText] = useState('');
  const [portInput, setPortInput] = useState(String(config.localApiPort));

  const copyToClipboard = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedText(text);
    setTimeout(() => {
      setCopiedText((prev) => (prev === text ? '' : prev));
    }, 1500);
  };

  const baseHttpUrl = `http://127.0.0.1:${config.localApiPort}`;

  return (
    <SettingCard title="自动化与外部生态联动（快捷指令 / Raycast / Stream Deck）">
      <div className="space-y-2 py-3 border-b border-white/[0.06]">
        <div className="flex items-center gap-1.5 text-xs font-medium text-white/85">
          <Link2 className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
          <span>系统级 URL Scheme（默认已启用，点击即可复制指令链接）</span>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {URL_SCHEME_PRESETS.map((item) => {
            const isCopied = copiedText === item.url;
            return (
              <Button
                key={item.url}
                variant={isCopied ? 'active' : 'glass'}
                size="xs"
                title={item.url}
                onClick={() => copyToClipboard(item.url)}
              >
                {isCopied ? (
                  <Check className="h-3 w-3" strokeWidth={2} />
                ) : (
                  <Copy className="h-3 w-3" strokeWidth={1.9} />
                )}
                {item.label}
              </Button>
            );
          })}
        </div>
      </div>

      <SettingRow
        label="启用本地环回 HTTP 控制与状态接口"
        description="仅监听本机 127.0.0.1，支持外部脚本或快捷指令读取当前歌名/歌词与下发控制"
      >
        <Switch
          checked={config.localApiEnabled}
          onCheckedChange={(checked) =>
            void patchConfig(
              { localApiEnabled: checked },
              checked ? `本地接口已启动 (${baseHttpUrl})` : '本地接口已关闭',
            )
          }
        />
      </SettingRow>

      {config.localApiEnabled && (
        <div className="space-y-2 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-white/65">本地监听端口（1024 - 65535）</span>
            <div className="flex items-center gap-1.5">
              <Input
                value={portInput}
                onChange={(e) => setPortInput(e.target.value)}
                className="h-7 w-24 text-center font-mono text-xs"
              />
              <Button
                variant="glass"
                size="xs"
                onClick={() => {
                  const num = Number(portInput);
                  if (Number.isInteger(num) && num >= 1024 && num <= 65535) {
                    void patchConfig({ localApiPort: num }, '监听端口已更新');
                  }
                }}
              >
                应用
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
            <Terminal className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
            <button
              type="button"
              onClick={() => copyToClipboard(`${baseHttpUrl}/status`)}
              className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono hover:bg-white/[0.12] cursor-pointer"
            >
              GET {baseHttpUrl}/status
            </button>
            <button
              type="button"
              onClick={() => copyToClipboard(`${baseHttpUrl}/cmd/toggle`)}
              className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono hover:bg-white/[0.12] cursor-pointer"
            >
              GET {baseHttpUrl}/cmd/toggle
            </button>
          </div>
        </div>
      )}
    </SettingCard>
  );
}
