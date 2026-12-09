import type { VisualizerPhysicsState, VisualizerStyleId } from '../../../shared/visualizer';

export interface VisualizerPalette {
  primary: string;
  soft: string;
  rgb: string;
}

export interface VisualizerRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  state: VisualizerPhysicsState;
  palette: VisualizerPalette;
  isPlaying: boolean;
}

export type VisualizerRenderer = (context: VisualizerRenderContext) => void;

interface GradientCache {
  key: string;
  barsGrad: CanvasGradient;
  mirrorGrad: CanvasGradient;
  mirrorAxisGrad: CanvasGradient;
  waveGrads: CanvasGradient[];
}

const gradientCacheByCtx = new WeakMap<CanvasRenderingContext2D, GradientCache>();

const WAVE_LAYERS = [
  { phaseShift: 1.9, ampScale: 0.62, fillAlpha: 0.14, strokeAlpha: 0.32, lineWidth: 1.1 },
  { phaseShift: 0.9, ampScale: 0.82, fillAlpha: 0.22, strokeAlpha: 0.55, lineWidth: 1.4 },
  { phaseShift: 0, ampScale: 1.0, fillAlpha: 0.34, strokeAlpha: 0.95, lineWidth: 1.8 },
] as const;

function getCachedGradients(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: VisualizerPalette,
): GradientCache {
  const key = `${width}|${height}|${palette.primary}|${palette.soft}|${palette.rgb}`;
  const cached = gradientCacheByCtx.get(ctx);
  if (cached && cached.key === key) return cached;

  const padX = 2;
  const padTop = 3;
  const padBottom = 2;
  const barsGrad = ctx.createLinearGradient(0, height - padBottom, 0, padTop);
  barsGrad.addColorStop(0, `rgba(${palette.rgb}, 0.42)`);
  barsGrad.addColorStop(0.55, palette.primary);
  barsGrad.addColorStop(1, palette.soft);

  const midY = height / 2;
  const maxHalfH = Math.max(2, height / 2 - 2);
  const mirrorGrad = ctx.createLinearGradient(0, midY - maxHalfH, 0, midY + maxHalfH);
  mirrorGrad.addColorStop(0, `rgba(${palette.rgb}, 0.5)`);
  mirrorGrad.addColorStop(0.35, palette.primary);
  mirrorGrad.addColorStop(0.5, palette.soft);
  mirrorGrad.addColorStop(0.65, palette.primary);
  mirrorGrad.addColorStop(1, `rgba(${palette.rgb}, 0.5)`);

  const mirrorAxisGrad = ctx.createLinearGradient(padX, 0, Math.max(padX + 1, width - padX), 0);
  mirrorAxisGrad.addColorStop(0, `rgba(${palette.rgb}, 0.1)`);
  mirrorAxisGrad.addColorStop(0.5, `rgba(${palette.rgb}, 1)`);
  mirrorAxisGrad.addColorStop(1, `rgba(${palette.rgb}, 0.1)`);

  const baseY = height - 2;
  const waveGrads = WAVE_LAYERS.map((layer) => {
    const grad = ctx.createLinearGradient(0, 2, 0, baseY);
    grad.addColorStop(0, `rgba(${palette.rgb}, ${layer.fillAlpha})`);
    grad.addColorStop(1, `rgba(${palette.rgb}, 0.02)`);
    return grad;
  });

  const next: GradientCache = { key, barsGrad, mirrorGrad, mirrorAxisGrad, waveGrads };
  gradientCacheByCtx.set(ctx, next);
  return next;
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  if (w <= 0 || h <= 0) return;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  ctx.fill();
}

/**
 * 效果 1：律动柱状（高动态频谱柱 + 重力悬浮峰值帽 + 微光晕）
 */
function drawBars({ ctx, width, height, state, palette }: VisualizerRenderContext): void {
  const { bars, peaks } = state;
  const count = bars.length;
  if (count === 0) return;

  const padX = 2;
  const padTop = 3;
  const padBottom = 2;
  const usableW = Math.max(1, width - padX * 2);
  const usableH = Math.max(1, height - padTop - padBottom);
  const gap = Math.max(2, Math.min(4, usableW / (count * 3.4)));
  const barW = Math.max(2, (usableW - gap * (count - 1)) / count);
  const radius = Math.min(barW / 2, 3);

  // 底部极淡基线
  ctx.fillStyle = `rgba(${palette.rgb}, 0.14)`;
  ctx.fillRect(padX, height - padBottom, usableW, 1);

  const { barsGrad } = getCachedGradients(ctx, width, height, palette);
  const minBarH = 2.5;
  const capH = 2.2;

  ctx.fillStyle = barsGrad;
  for (let i = 0; i < count; i++) {
    const val = bars[i] ?? 0;
    const x = padX + i * (barW + gap);
    const barH = Math.max(minBarH, val * usableH);
    const y = height - padBottom - barH;

    // 高能量柱体使用轻量半透明外框模拟霓虹光晕，替代耗时的 shadowBlur
    if (val > 0.52) {
      ctx.fillStyle = `rgba(${palette.rgb}, ${(val - 0.42) * 0.28})`;
      fillRoundedRect(ctx, x - 1, Math.max(padTop, y - 1), barW + 2, barH + 1, radius + 1);
      ctx.fillStyle = barsGrad;
    }
    fillRoundedRect(ctx, x, y, barW, barH, radius);
  }

  // 批量绘制重力悬浮峰值帽，减少 fillStyle 切换
  ctx.fillStyle = palette.soft;
  for (let i = 0; i < count; i++) {
    const peak = peaks[i] ?? 0;
    if (peak <= 0.08) continue;
    const x = padX + i * (barW + gap);
    const peakY = Math.max(padTop, height - padBottom - peak * usableH - capH - 1.5);
    ctx.globalAlpha = Math.min(1, 0.45 + peak * 0.55);
    fillRoundedRect(ctx, x, peakY, barW, capH, capH / 2);
  }
  ctx.globalAlpha = 1;
}

/**
 * 效果 2：镜像声波（中轴上下对称律动胶囊 + 中心呼吸光带）
 */
function drawMirror({ ctx, width, height, state, palette }: VisualizerRenderContext): void {
  const { bars, energy } = state;
  const count = bars.length;
  if (count === 0) return;

  const padX = 2;
  const midY = height / 2;
  const maxHalfH = Math.max(2, height / 2 - 2);
  const usableW = Math.max(1, width - padX * 2);
  const gap = Math.max(2, Math.min(4, usableW / (count * 3.2)));
  const barW = Math.max(2, (usableW - gap * (count - 1)) / count);
  const radius = barW / 2;

  const { mirrorGrad, mirrorAxisGrad } = getCachedGradients(ctx, width, height, palette);

  // 中心呼吸轴线（复用缓存渐变 + 动态透明度，避免 60fps 每帧新建 LinearGradient）
  ctx.fillStyle = mirrorAxisGrad;
  ctx.globalAlpha = 0.22 + energy * 0.38;
  ctx.fillRect(padX, midY - 0.5, usableW, 1);
  ctx.globalAlpha = 1;

  ctx.fillStyle = mirrorGrad;
  for (let i = 0; i < count; i++) {
    const val = bars[i] ?? 0;
    // 两侧做轻微窗函数包裹，让整体声波呈中间饱满、两端收束的优雅轮廓
    const centerBias = 0.72 + 0.28 * Math.sin(((i + 0.5) / count) * Math.PI);
    const halfH = Math.max(1.8, val * centerBias * maxHalfH);
    const x = padX + i * (barW + gap);

    if (val > 0.55) {
      ctx.fillStyle = `rgba(${palette.rgb}, 0.22)`;
      fillRoundedRect(ctx, x - 1, midY - halfH - 1, barW + 2, halfH * 2 + 2, radius + 1);
      ctx.fillStyle = mirrorGrad;
    }
    fillRoundedRect(ctx, x, midY - halfH, barW, halfH * 2, radius);
  }
}

// 复用声浪采样点坐标缓冲，避免 60fps 下每帧创建 70+ 个 {x, y} 临时对象
let waveXs = new Float32Array(32);
let waveYs = new Float32Array(32);

function ensureWaveBuffer(pointCount: number): void {
  if (waveXs.length < pointCount) {
    waveXs = new Float32Array(pointCount);
    waveYs = new Float32Array(pointCount);
  }
}

function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pointCount: number,
  closeToBaseY?: number,
  width?: number,
): void {
  ctx.beginPath();
  if (closeToBaseY !== undefined) {
    ctx.moveTo(0, closeToBaseY);
    ctx.lineTo(waveXs[0], waveYs[0]);
  } else {
    ctx.moveTo(waveXs[0], waveYs[0]);
  }
  for (let i = 0; i < pointCount - 1; i++) {
    const cx = (waveXs[i] + waveXs[i + 1]) * 0.5;
    const cy = (waveYs[i] + waveYs[i + 1]) * 0.5;
    ctx.quadraticCurveTo(waveXs[i], waveYs[i], cx, cy);
  }
  const lastIdx = pointCount - 1;
  ctx.lineTo(waveXs[lastIdx], waveYs[lastIdx]);
  if (closeToBaseY !== undefined && width !== undefined) {
    ctx.lineTo(width, closeToBaseY);
    ctx.closePath();
  }
}

/**
 * 效果 3：流体声浪（三层相位交错平滑贝塞尔声浪）
 */
function drawWave({ ctx, width, height, state, palette }: VisualizerRenderContext): void {
  const { bars, energy, phase } = state;
  const count = bars.length;
  if (count === 0) return;

  const baseY = height - 2;
  const maxAmp = Math.max(4, height - 6);
  const sampleCount = Math.max(20, count);
  const pointCount = sampleCount + 1;
  ensureWaveBuffer(pointCount);

  const { waveGrads } = getCachedGradients(ctx, width, height, palette);

  for (let layerIdx = 0; layerIdx < WAVE_LAYERS.length; layerIdx++) {
    const layer = WAVE_LAYERS[layerIdx];
    for (let i = 0; i <= sampleCount; i++) {
      const t = i / sampleCount;
      const barPos = t * (count - 1);
      const lo = Math.floor(barPos);
      const hi = Math.min(count - 1, lo + 1);
      const frac = barPos - lo;
      const spec = (bars[lo] ?? 0) * (1 - frac) + (bars[hi] ?? 0) * frac;

      // 两端汉宁窗柔和收尾，中间融合频谱能量与行波涟漪
      const envelope = Math.sin(t * Math.PI);
      const ripple = 0.5 + 0.5 * Math.sin(t * Math.PI * 4.5 + phase + layer.phaseShift);
      const idleWave = 0.04 * envelope * (0.5 + 0.5 * Math.sin(t * Math.PI * 3 + phase * 0.6));
      const amp = Math.min(
        1,
        (spec * 0.78 + energy * ripple * 0.32) * (0.45 + 0.55 * envelope) * layer.ampScale + idleWave,
      );

      waveXs[i] = t * width;
      waveYs[i] = baseY - amp * maxAmp;
    }

    traceSmoothCurve(ctx, pointCount, baseY, width);
    ctx.fillStyle = waveGrads[layerIdx];
    ctx.fill();

    // 顶部霓虹高光描边（使用双层轻描边替代耗时 shadowBlur）
    traceSmoothCurve(ctx, pointCount);
    ctx.lineCap = 'round';
    if (layer.phaseShift === 0 && energy > 0.35) {
      ctx.strokeStyle = `rgba(${palette.rgb}, 0.3)`;
      ctx.lineWidth = layer.lineWidth + 3;
      ctx.stroke();
    }
    ctx.strokeStyle =
      layer.phaseShift === 0
        ? palette.soft
        : `rgba(${palette.rgb}, ${layer.strokeAlpha})`;
    ctx.lineWidth = layer.lineWidth;
    ctx.stroke();
  }
}

// 复用点阵灯柱预计算缓冲，避免双遍循环重复计算每列 litRows / peakRow
let particleLitRows = new Int8Array(32);
let particlePeakRows = new Int8Array(32);

function ensureParticleBuffers(count: number): void {
  if (particleLitRows.length < count) {
    particleLitRows = new Int8Array(count);
    particlePeakRows = new Int8Array(count);
  }
}

/**
 * 效果 4：点阵灯柱（LED 分段像素灯珠 + 顶格峰值保持）
 * 预计算列状态后按行合并 path 批量绘制，最小化 fill() 与 fillStyle/globalAlpha 切换次数。
 */
function drawParticles({ ctx, width, height, state, palette }: VisualizerRenderContext): void {
  const { bars, peaks } = state;
  const count = bars.length;
  if (count === 0) return;

  const padX = 2;
  const padY = 2;
  const usableW = Math.max(1, width - padX * 2);
  const usableH = Math.max(1, height - padY * 2);
  const gapX = Math.max(2, Math.min(3.5, usableW / (count * 3.5)));
  const colW = Math.max(2.5, (usableW - gapX * (count - 1)) / count);

  const rows = Math.max(5, Math.min(9, Math.floor(usableH / 4.2)));
  const gapY = 1.6;
  const cellH = Math.max(1.8, (usableH - gapY * (rows - 1)) / rows);
  const cellR = Math.min(1.5, cellH / 2);

  ensureParticleBuffers(count);
  for (let i = 0; i < count; i++) {
    const val = bars[i] ?? 0;
    const peak = peaks[i] ?? 0;
    particleLitRows[i] = Math.round(val * rows);
    particlePeakRows[i] = peak > 0.08 ? Math.min(rows - 1, Math.floor(peak * rows)) : -1;
  }

  // 第 1 遍：合并全部未点亮底格为单次 fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const litRows = particleLitRows[i];
    const peakRow = particlePeakRows[i];
    const x = padX + i * (colW + gapX);
    for (let r = litRows; r < rows; r++) {
      if (r === peakRow) continue;
      const y = height - padY - (r + 1) * cellH - r * gapY;
      ctx.roundRect(x, y, colW, cellH, cellR);
    }
  }
  ctx.fill();

  // 第 2 遍：按行合并同透明度点亮灯珠，每行仅 1 次 fill()
  const denom = Math.max(1, rows - 1);
  for (let r = 0; r < rows; r++) {
    const ratio = r / denom;
    const y = height - padY - (r + 1) * cellH - r * gapY;
    let hasCell = false;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (r < particleLitRows[i]) {
        ctx.roundRect(padX + i * (colW + gapX), y, colW, cellH, cellR);
        hasCell = true;
      }
    }
    if (hasCell) {
      ctx.fillStyle = ratio > 0.72 ? palette.soft : palette.primary;
      ctx.globalAlpha = 0.45 + ratio * 0.55;
      ctx.fill();
    }
  }

  // 第 3 遍：合并全部顶格峰值帽为单次 fill()
  let hasPeak = false;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const peakRow = particlePeakRows[i];
    if (peakRow >= particleLitRows[i] && peakRow >= 0) {
      const y = height - padY - (peakRow + 1) * cellH - peakRow * gapY;
      ctx.roundRect(padX + i * (colW + gapX), y, colW, cellH, cellR);
      hasPeak = true;
    }
  }
  if (hasPeak) {
    ctx.fillStyle = palette.soft;
    ctx.globalAlpha = 0.92;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * 策略注册表：新增效果只需在此注册对应绘制函数
 */
export const VISUALIZER_RENDERERS: Record<VisualizerStyleId, VisualizerRenderer> = {
  bars: drawBars,
  mirror: drawMirror,
  wave: drawWave,
  particles: drawParticles,
};
