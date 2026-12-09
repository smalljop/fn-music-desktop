import { useEffect, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { SPECTRUM_BAR_COUNT } from '../../../shared/constants';
import {
  createVisualizerPhysicsState,
  DEFAULT_VISUALIZER_STYLE,
  getNextVisualizerStyle,
  getVisualizerStylePreset,
  stepVisualizerPhysicsInPlace,
  type VisualizerPhysicsState,
  type VisualizerStyleId,
} from '../../../shared/visualizer';
import { cn } from '../../lib/cn';
import { VISUALIZER_RENDERERS, type VisualizerPalette } from './renderers';

export interface AudioVisualizerProps {
  /** 外部传入的频谱采样数据（可选；省略时自动直连订阅主进程频谱流，避免触发父组件重渲染） */
  bars?: readonly number[];
  /** 当前是否处于播放状态 */
  isPlaying: boolean;
  /** 频谱视觉效果类型 */
  variant?: VisualizerStyleId;
  /** 柱子数量（默认与全局采样段数一致） */
  barCount?: number;
  /** 组件像素高度 */
  height?: number;
  /** 律动幅度增益倍率（默认 1.18，越大跳动越夸张） */
  intensity?: number;
  /** 是否允许点击循环切换视觉效果并显示悬浮提示 */
  interactive?: boolean;
  /** 点击切换效果时的回调 */
  onVariantChange?: (next: VisualizerStyleId) => void;
  className?: string;
}

function readThemePalette(): VisualizerPalette {
  const styles = getComputedStyle(document.documentElement);
  const primary = styles.getPropertyValue('--color-brand').trim() || '#f93d63';
  const soft = styles.getPropertyValue('--color-brand-soft').trim() || '#ffdce3';
  const rgb = styles.getPropertyValue('--color-brand-rgb').trim() || '249, 61, 99';
  return { primary, soft, rgb };
}

function isPhysicsSettled(state: VisualizerPhysicsState): boolean {
  if (state.energy > 0.005) return false;
  for (let i = 0; i < state.bars.length; i++) {
    if (state.bars[i] > 0.005 || state.peaks[i] > 0.005) {
      return false;
    }
  }
  return true;
}

const EMPTY_BARS: readonly number[] = [];

/**
 * 可复用 60fps 音频频谱律动可视化组件
 * - 内部采用 Canvas 2D + DPR 自适应 + 物理快起慢落引擎，零 React 高频重渲染开销
 * - 未传 bars 时直接订阅 window.fnMusic.onSpectrumUpdated 写入 ref，父组件零重渲染
 * - 缓存主题色并监听根节点样式变更，60fps 循环内零 getComputedStyle 调用
 * - 暂停并平滑归零后自动停止 rAF 循环，平时零 CPU 占用
 */
export function AudioVisualizer({
  bars,
  isPlaying,
  variant = DEFAULT_VISUALIZER_STYLE,
  barCount = SPECTRUM_BAR_COUNT,
  height = 38,
  intensity = 1.18,
  interactive = false,
  onVariantChange,
  className,
}: AudioVisualizerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const barsRef = useRef<readonly number[]>(bars ?? EMPTY_BARS);
  const isPlayingRef = useRef(isPlaying);
  const variantRef = useRef<VisualizerStyleId>(variant);
  const intensityRef = useRef(intensity);
  const paletteRef = useRef<VisualizerPalette>(readThemePalette());
  const physicsRef = useRef<VisualizerPhysicsState>(createVisualizerPhysicsState(barCount));
  const scratchAlignedRef = useRef<number[]>(new Array<number>(barCount).fill(0));
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height });
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const wakeRef = useRef<() => void>(() => {});

  if (bars !== undefined) {
    barsRef.current = bars;
  }
  isPlayingRef.current = isPlaying;
  variantRef.current = variant;
  intensityRef.current = intensity;

  // 直连订阅频谱 IPC（不触发 React setState，彻底消除 22fps 整树重渲染）
  useEffect(() => {
    if (bars !== undefined) return;
    const api = window.fnMusic;
    if (!api?.onSpectrumUpdated) return;
    const unsubscribe = api.onSpectrumUpdated((next) => {
      barsRef.current = next;
      wakeRef.current();
    });
    return unsubscribe;
  }, [bars !== undefined]);

  // 暂停时清空缓存频谱，保证立即平滑回落
  useEffect(() => {
    if (!isPlaying && bars === undefined) {
      barsRef.current = EMPTY_BARS;
    }
  }, [isPlaying, bars === undefined]);

  // 监听根节点主题色 CSS 变量变更并缓存，避免每帧触发 getComputedStyle
  useEffect(() => {
    paletteRef.current = readThemePalette();
    const observer = new MutationObserver(() => {
      paletteRef.current = readThemePalette();
      wakeRef.current();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  // 柱数变更时重置物理状态与复用对齐缓冲
  useEffect(() => {
    if (physicsRef.current.bars.length !== barCount) {
      physicsRef.current = createVisualizerPhysicsState(barCount);
      scratchAlignedRef.current = new Array<number>(barCount).fill(0);
    }
  }, [barCount]);

  // 核心 Canvas 绘制与按需 60fps 动画调度
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height || height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.current = { width, height: h };
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const renderFrame = (dtSec: number) => {
      const { width, height: h } = sizeRef.current;
      if (width <= 0 || h <= 0) return;

      stepVisualizerPhysicsInPlace(
        physicsRef.current,
        barsRef.current,
        dtSec,
        isPlayingRef.current,
        intensityRef.current,
        scratchAlignedRef.current,
      );

      ctx.clearRect(0, 0, width, h);
      const renderer = VISUALIZER_RENDERERS[variantRef.current] ?? VISUALIZER_RENDERERS.bars;
      renderer({
        ctx,
        width,
        height: h,
        state: physicsRef.current,
        palette: paletteRef.current,
        isPlaying: isPlayingRef.current,
      });
    };

    const tick = (now: number) => {
      // Electron 托盘弹窗/迷你窗为避免唤醒卡顿关闭了 backgroundThrottling，隐藏后必须主动停表避免 60fps 后台空转
      if (document.hidden) {
        rafRef.current = null;
        lastTimeRef.current = 0;
        return;
      }
      const dtSec = lastTimeRef.current > 0 ? (now - lastTimeRef.current) / 1000 : 1 / 60;
      lastTimeRef.current = now;
      renderFrame(dtSec);

      if (isPlayingRef.current || !isPhysicsSettled(physicsRef.current)) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        lastTimeRef.current = 0;
      }
    };

    const ensureAnimating = () => {
      if (document.hidden) return;
      if (rafRef.current === null) {
        lastTimeRef.current = 0;
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        lastTimeRef.current = 0;
      } else if (isPlayingRef.current || !isPhysicsSettled(physicsRef.current)) {
        ensureAnimating();
      }
    };

    wakeRef.current = ensureAnimating;
    syncCanvasSize();
    renderFrame(1 / 60);
    if (!document.hidden && (isPlayingRef.current || !isPhysicsSettled(physicsRef.current))) {
      ensureAnimating();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    const observer = new ResizeObserver(() => {
      syncCanvasSize();
      renderFrame(1 / 60);
    });
    observer.observe(container);

    return () => {
      wakeRef.current = () => {};
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      observer.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [height]);

  // 播放状态、样式或新频谱帧到达时按需唤醒动画循环
  useEffect(() => {
    wakeRef.current();
  }, [isPlaying, variant, bars]);

  const preset = getVisualizerStylePreset(variant);

  const handleCycleVariant = () => {
    if (!interactive) return;
    const next = getNextVisualizerStyle(variant);
    onVariantChange?.(next);
  };

  return (
    <div
      ref={containerRef}
      style={{ height }}
      onClick={interactive ? handleCycleVariant : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handleCycleVariant();
              }
            }
          : undefined
      }
      title={interactive ? `当前效果：${preset.label}（点击切换）` : undefined}
      className={cn(
        'group relative w-full select-none overflow-hidden rounded-lg',
        interactive && 'cursor-pointer transition-colors hover:bg-white/[0.03]',
        className,
      )}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {interactive && (
        <span className="pointer-events-none absolute top-0.5 right-1 inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-[#181623]/80 px-1.5 py-0.5 text-[10px] leading-none text-white/75 opacity-0 backdrop-blur-md transition-opacity duration-150 group-hover:opacity-100">
          <Sparkles className="h-2.5 w-2.5 text-brand-hover" strokeWidth={1.9} />
          {preset.label}
        </span>
      )}
    </div>
  );
}
