/**
 * 高分屏（2x Retina）Canvas 2D 歌词分享海报绘制器：
 * - 自动从跨源转换后的封面提取主色调生成深邃弥散渐变背景
 * - 支持多行中文/英文自动换行、双语翻译展示与黑胶纹章落款
 */

export interface LyricPosterInput {
  title: string;
  artist: string;
  album: string;
  lyric: string;
  translatedLyric: string;
  artworkDataUrl: string;
  accentColor: string;
}

const POSTER_WIDTH = 720;
const POSTER_HEIGHT = 960;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function extractDominantRgb(img: HTMLImageElement | null, fallbackHex: string): [number, number, number] {
  if (img) {
    try {
      const sample = document.createElement('canvas');
      sample.width = 24;
      sample.height = 24;
      const sctx = sample.getContext('2d');
      if (sctx) {
        sctx.drawImage(img, 0, 0, 24, 24);
        const { data } = sctx.getImageData(0, 0, 24, 24);
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          if (lum > 22 && lum < 235) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count += 1;
          }
        }
        if (count > 12) {
          return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
        }
      }
    } catch {
      // 回退至强调色解析
    }
  }

  const clean = fallbackHex.replace('#', '');
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [249, 61, 99];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const paragraphs = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const lines: string[] = [];

  for (const para of paragraphs) {
    let current = '';
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) return lines;
      } else {
        current = test;
      }
    }
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) return lines;
    }
  }
  return lines;
}

export async function renderLyricPosterDataUrl(input: LyricPosterInput): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = await loadImage(input.artworkDataUrl);
  const [r, g, b] = extractDominantRgb(img, input.accentColor);

  // 1. 深邃渐变底色 + 弥散主色光斑
  const bgGrad = ctx.createLinearGradient(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  bgGrad.addColorStop(0, `rgb(${Math.round(r * 0.28)}, ${Math.round(g * 0.24)}, ${Math.round(b * 0.34)})`);
  bgGrad.addColorStop(0.55, '#13111d');
  bgGrad.addColorStop(1, '#0b0a12');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  const glow = ctx.createRadialGradient(180, 210, 30, 180, 210, 420);
  glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.38)`);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // 2. 内部毛玻璃质感卡片框
  const cardX = 48;
  const cardY = 48;
  const cardW = POSTER_WIDTH - 96;
  const cardH = POSTER_HEIGHT - 96;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.stroke();

  // 3. 顶部专辑封面（320x320 圆角）
  const coverSize = 312;
  const coverX = (POSTER_WIDTH - coverSize) / 2;
  const coverY = 104;
  ctx.save();
  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 28);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, coverX, coverY, coverSize, coverSize);
  } else {
    const fallbackGrad = ctx.createLinearGradient(coverX, coverY, coverX + coverSize, coverY + coverSize);
    fallbackGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.65)`);
    fallbackGrad.addColorStop(1, '#1e1a2e');
    ctx.fillStyle = fallbackGrad;
    ctx.fillRect(coverX, coverY, coverSize, coverSize);
    ctx.beginPath();
    ctx.arc(POSTER_WIDTH / 2, coverY + coverSize / 2, 92, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 18;
    ctx.stroke();
  }
  ctx.restore();

  drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 28);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.stroke();

  // 4. 引号装饰与主歌词排版
  const contentX = 104;
  const maxTextW = POSTER_WIDTH - 208;
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.72)`;
  ctx.font = '700 68px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('“', contentX - 8, 496);

  const mainLyric = input.lyric.trim() || '此刻好音乐，值得被珍藏';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.font = '600 34px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const mainLines = wrapTextLines(ctx, mainLyric, maxTextW, 4);
  let cursorY = 536;
  for (const line of mainLines) {
    ctx.fillText(line, contentX, cursorY);
    cursorY += 50;
  }

  if (input.translatedLyric.trim()) {
    cursorY += 10;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.font = '400 23px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    const subLines = wrapTextLines(ctx, input.translatedLyric.trim(), maxTextW, 2);
    for (const line of subLines) {
      ctx.fillText(line, contentX, cursorY);
      cursorY += 34;
    }
  }

  // 5. 底部曲目署名与黑胶落款
  const footerY = POSTER_HEIGHT - 122;
  ctx.beginPath();
  ctx.moveTo(contentX, footerY - 38);
  ctx.lineTo(POSTER_WIDTH - contentX, footerY - 38);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const titleText = input.title.trim() || '飞牛音乐';
  ctx.fillText(titleText.slice(0, 22), contentX, footerY);

  const artistMeta = [input.artist.trim(), input.album.trim()].filter(Boolean).join(' · ') || '正在聆听';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.font = '400 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(artistMeta.slice(0, 30), contentX, footerY + 30);

  // 右下角迷你黑胶徽记
  const discX = POSTER_WIDTH - contentX - 20;
  const discY = footerY + 6;
  ctx.beginPath();
  ctx.arc(discX, discY, 20, 0, Math.PI * 2);
  ctx.fillStyle = '#181624';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(discX, discY, 7, 0, Math.PI * 2);
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fill();

  return canvas.toDataURL('image/png');
}
