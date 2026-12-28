import { useEffect, useState } from 'react';
import { Check, Copy, Download, Languages, Sparkles } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { useAppConfig, usePlaybackState } from '../lib/hooks';
import { renderLyricPosterDataUrl } from './lyricPosterRenderer';

export function PosterApp() {
  const { config } = useAppConfig();
  const playback = usePlaybackState();
  const [customLyric, setCustomLyric] = useState('');
  const [lyricEdited, setLyricEdited] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const [artworkDataUrl, setArtworkDataUrl] = useState('');
  const [posterDataUrl, setPosterDataUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState('');

  // 曲目切换时自动重置手动编辑状态并重新通过主进程拉取无跨域污染的封面 DataURL
  useEffect(() => {
    setLyricEdited(false);
    setCustomLyric('');
  }, [playback.title, playback.artist]);

  useEffect(() => {
    let active = true;
    if (!playback.artworkUrl) {
      setArtworkDataUrl('');
      return;
    }
    void window.fnMusic.fetchImageAsDataUrl(playback.artworkUrl).then((dataUrl) => {
      if (active) setArtworkDataUrl(dataUrl);
    });
    return () => {
      active = false;
    };
  }, [playback.artworkUrl]);

  const effectiveLyric = lyricEdited
    ? customLyric
    : playback.currentLyric || playback.nextLyric || `${playback.title || '飞牛音乐'} — 此刻正在聆听`;

  useEffect(() => {
    let active = true;
    void renderLyricPosterDataUrl({
      title: playback.title || '飞牛音乐',
      artist: playback.artist || '未知歌手',
      album: playback.album || '',
      lyric: effectiveLyric,
      translatedLyric: showTranslation ? playback.translatedLyric : '',
      artworkDataUrl,
      accentColor: config?.themeColor || '#f93d63',
    }).then((url) => {
      if (active) setPosterDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [
    playback.title,
    playback.artist,
    playback.album,
    playback.translatedLyric,
    effectiveLyric,
    showTranslation,
    artworkDataUrl,
    config?.themeColor,
  ]);

  const showMessage = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2000);
  };

  const handleCopy = async () => {
    if (!posterDataUrl) return;
    const ok = await window.fnMusic.copyImageDataUrl(posterDataUrl);
    if (ok) {
      setCopied(true);
      showMessage('已复制到剪贴板，可直接 ⌘V 粘贴分享');
      setTimeout(() => setCopied(false), 1800);
    } else {
      showMessage('复制失败，请尝试保存 PNG');
    }
  };

  const handleSave = async () => {
    if (!posterDataUrl) return;
    const safeTitle = (playback.title || '歌词海报').replace(/[\\/:*?"<>|]/g, '_');
    const saved = await window.fnMusic.saveImageDataUrl(posterDataUrl, `${safeTitle}-歌词卡片.png`);
    if (saved) {
      showMessage('海报已保存');
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col justify-between bg-gradient-to-b from-[#1b1829] to-[#12101c] px-5 pt-10 pb-4 text-white">
      {/* 顶部拖拽标题区 */}
      <div className="app-drag fixed inset-x-0 top-0 flex h-10 items-center justify-center">
        <span className="flex items-center gap-1.5 text-xs font-medium text-white/75">
          <Sparkles className="h-3.5 w-3.5 text-brand-hover" strokeWidth={1.9} />
          歌词分享海报
        </span>
      </div>

      {/* 海报高清缩略预览 */}
      <div className="flex flex-1 items-center justify-center overflow-hidden py-1">
        {posterDataUrl ? (
          <img
            src={posterDataUrl}
            alt="歌词分享海报预览"
            className="max-h-[368px] w-auto rounded-2xl border border-white/[0.14] shadow-[0_16px_40px_rgba(0,0,0,0.55)]"
          />
        ) : (
          <div className="text-xs text-white/45">正在生成高清海报...</div>
        )}
      </div>

      {/* 文案微调与导出操作栏 */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Input
            value={lyricEdited ? customLyric : effectiveLyric}
            onChange={(e) => {
              setLyricEdited(true);
              setCustomLyric(e.target.value);
            }}
            placeholder="可微调海报上展示的歌词金句..."
            className="h-8 text-xs"
          />
          {playback.translatedLyric && (
            <Button
              variant={showTranslation ? 'active' : 'glass'}
              size="icon"
              title="包含双语翻译"
              onClick={() => setShowTranslation((v) => !v)}
              className="h-8 w-8 shrink-0"
            >
              <Languages className="h-3.5 w-3.5" strokeWidth={1.9} />
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" className="flex-1" onClick={() => void handleCopy()}>
            {copied ? (
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.9} />
            )}
            {copied ? '已复制图片' : '复制到剪贴板'}
          </Button>
          <Button variant="glass" size="sm" onClick={() => void handleSave()}>
            <Download className="h-3.5 w-3.5" strokeWidth={1.9} />
            保存 PNG
          </Button>
        </div>

        {toast && <div className="text-center text-[11px] text-brand-hover">{toast}</div>}
      </div>
    </div>
  );
}
