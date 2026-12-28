import { sanitizeAudioEffectsConfig, type AudioEffectsConfig } from '../shared/audioEffects';
import { SMOOTH_FADE_MS } from '../shared/constants';
import {
  buildAudioContextChain,
  connectRaw,
  syncAudioChainParameters,
  type AudioContextChain,
  type RawConnectFn,
} from './audioGraph';
import { sampleSpectrumFromChains } from './spectrumAnalyzer';

/**
 * 专业 Web Audio 音效与实时频谱引擎：
 * - 通过 Hook AudioNode.prototype.connect 透明接管所有路由至 AudioContext.destination 的音频流
 *   （同时兼容 FFmpeg WASM / AudioWorklet 与标准 <audio> 元素）
 * - 音效节点图构建与参数同步委托给 audioGraph.ts，频谱采样委托给 spectrumAnalyzer.ts
 */
export class AudioEffectsEngine {
  private config: AudioEffectsConfig;
  private readonly chains = new Map<AudioContext, AudioContextChain>();
  private readonly internalNodes = new WeakSet<AudioNode>();
  private readonly boundMediaElements = new WeakSet<HTMLMediaElement>();
  private mediaAudioContext: AudioContext | null = null;
  private origConnect: RawConnectFn | null = null;
  private hookInstalled = false;
  private fadeOutTimer: ReturnType<typeof setTimeout> | null = null;
  private fadeResetTimer: ReturnType<typeof setTimeout> | null = null;
  private bypassPreview = false;

  constructor(initialConfig: Partial<AudioEffectsConfig> | null | undefined) {
    this.config = sanitizeAudioEffectsConfig(initialConfig);
  }

  getConfig(): AudioEffectsConfig {
    return {
      ...this.config,
      bands: [...this.config.bands],
    };
  }

  installNodeHook(): void {
    if (this.hookInstalled) return;
    if (typeof AudioNode === 'undefined' || !AudioNode.prototype?.connect) return;
    this.hookInstalled = true;

    const origConnect = AudioNode.prototype.connect as unknown as RawConnectFn;
    this.origConnect = origConnect;
    const engine = this;

    AudioNode.prototype.connect = function (
      this: AudioNode,
      destination: AudioNode | AudioParam,
      outputIndex?: number,
      inputIndex?: number,
    ): AudioNode | void {
      try {
        const ctx = this.context as AudioContext | undefined;
        if (
          ctx &&
          typeof ctx.createBiquadFilter === 'function' &&
          destination === ctx.destination &&
          !engine.internalNodes.has(this)
        ) {
          const chain = engine.getOrCreateChain(ctx);
          if (chain) {
            return connectRaw(origConnect, this, chain.inputGain, outputIndex, inputIndex);
          }
        }
      } catch {
        // 任何 Web Audio 异常均回退直连，确保绝不静音
      }

      return connectRaw(origConnect, this, destination, outputIndex, inputIndex);
    } as typeof AudioNode.prototype.connect;

    // 对称 Hook disconnect：宿主调用 node.disconnect(ctx.destination) 时重定向至 chain.inputGain，
    // 避免抛出 InvalidAccessError 打断宿主切歌或资源释放状态机
    const origDisconnect = AudioNode.prototype.disconnect as unknown as (
      this: AudioNode,
      ...args: unknown[]
    ) => void;
    if (typeof origDisconnect === 'function') {
      AudioNode.prototype.disconnect = function (this: AudioNode, ...args: unknown[]): void {
        try {
          const ctx = this.context as AudioContext | undefined;
          if (
            args.length > 0 &&
            ctx &&
            args[0] === ctx.destination &&
            !engine.internalNodes.has(this)
          ) {
            const chain = engine.chains.get(ctx);
            if (chain) {
              try {
                origDisconnect.apply(this, [chain.inputGain, ...args.slice(1)]);
                return;
              } catch {
                // 回退至原生 disconnect 尝试
              }
            }
          }
          origDisconnect.apply(this, args);
        } catch (err) {
          if ((err as { name?: string } | null)?.name !== 'InvalidAccessError') {
            throw err;
          }
        }
      } as typeof AudioNode.prototype.disconnect;
    }
  }

  /**
   * 尝试将标准 <audio> 元素接入独立 AudioContext 音效链（仅在同源或允许 CORS 时生效）
   */
  attachMediaElement(el: HTMLMediaElement): void {
    if (!el || this.boundMediaElements.has(el)) return;
    if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return;

    try {
      const src = el.currentSrc || el.src || '';
      if (src && /^https?:/i.test(src)) {
        const srcOrigin = new URL(src, window.location.origin).origin;
        if (srcOrigin !== window.location.origin && !el.crossOrigin) {
          return;
        }
      }
      if (!this.mediaAudioContext || this.mediaAudioContext.state === 'closed') {
        // 经由 window.AudioContext 创建以便纳入 mediaElementHook 的输出设备（setSinkId）与关闭自动清理追踪
        this.mediaAudioContext = new window.AudioContext();
      }
      if (
        this.mediaAudioContext.state === 'suspended' &&
        typeof this.mediaAudioContext.resume === 'function'
      ) {
        void this.mediaAudioContext.resume().catch(() => {});
      }
      if (typeof this.mediaAudioContext.createMediaElementSource !== 'function') return;
      const source = this.mediaAudioContext.createMediaElementSource(el);
      this.boundMediaElements.add(el);
      const chain = this.getOrCreateChain(this.mediaAudioContext);
      if (chain && this.origConnect) {
        this.origConnect.call(source, chain.inputGain);
      } else {
        source.connect(this.mediaAudioContext.destination);
      }
    } catch {
      // 忽略重复绑定或浏览器限制
    }
  }

  registerContext(ctx: AudioContext): void {
    this.getOrCreateChain(ctx);
  }

  applyConfig(next: Partial<AudioEffectsConfig>): AudioEffectsConfig {
    this.config = sanitizeAudioEffectsConfig(next);
    this.bypassPreview = false;
    this.syncAllChains();
    return this.getConfig();
  }

  /**
   * 瞬时 A/B 原声对比预览：不修改持久化配置，仅临时旁路 DSP 链
   */
  setBypassPreview(bypass: boolean): void {
    const nextBypass = Boolean(bypass);
    if (this.bypassPreview === nextBypass) return;
    this.bypassPreview = nextBypass;
    this.syncAllChains();
  }

  isBypassPreview(): boolean {
    return this.bypassPreview;
  }

  private getEffectiveConfig(): AudioEffectsConfig {
    return this.bypassPreview ? { ...this.config, enabled: false } : this.config;
  }

  private syncAllChains(): void {
    const effective = this.getEffectiveConfig();
    for (const [ctx, chain] of this.chains) {
      if (ctx.state === 'closed') {
        this.chains.delete(ctx);
        continue;
      }
      syncAudioChainParameters(chain, effective, this.internalNodes, this.origConnect);
    }
  }

  fadeIn(): void {
    this.cancelPendingFadeTimers();
    const durationSec = this.config.smoothFade ? SMOOTH_FADE_MS / 1000 : 0.015;
    for (const [ctx, chain] of this.chains) {
      if (ctx.state === 'closed') {
        this.chains.delete(ctx);
        continue;
      }
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        void ctx.resume().catch(() => {});
      }
      try {
        const now = ctx.currentTime;
        chain.fadeGain.gain.cancelScheduledValues(now);
        if (this.config.smoothFade) {
          chain.fadeGain.gain.setValueAtTime(Math.max(0.001, chain.fadeGain.gain.value), now);
          chain.fadeGain.gain.linearRampToValueAtTime(1, now + durationSec);
        } else {
          chain.fadeGain.gain.setValueAtTime(1, now);
        }
      } catch {
        // 忽略调度异常
      }
    }
  }

  fadeOutAndRun(action: () => void): void {
    this.cancelPendingFadeTimers();
    if (!this.config.smoothFade || this.chains.size === 0) {
      action();
      return;
    }

    const durationSec = SMOOTH_FADE_MS / 1000;
    for (const [ctx, chain] of this.chains) {
      if (ctx.state === 'closed') {
        this.chains.delete(ctx);
        continue;
      }
      try {
        const now = ctx.currentTime;
        chain.fadeGain.gain.cancelScheduledValues(now);
        chain.fadeGain.gain.setValueAtTime(chain.fadeGain.gain.value, now);
        chain.fadeGain.gain.linearRampToValueAtTime(0.001, now + durationSec);
      } catch {
        // 忽略调度异常
      }
    }

    this.fadeOutTimer = setTimeout(() => {
      this.fadeOutTimer = null;
      action();
      this.fadeResetTimer = setTimeout(() => {
        this.fadeResetTimer = null;
        for (const [ctx, chain] of this.chains) {
          if (ctx.state === 'closed') continue;
          try {
            chain.fadeGain.gain.setValueAtTime(1, ctx.currentTime);
          } catch {
            // 忽略异常
          }
        }
      }, 40);
    }, SMOOTH_FADE_MS);
  }

  /**
   * 恢复被系统挂起/中断的 AudioContext，并防止 fadeGain 残留静音（页面原生按钮恢复播放或设备切换时兜底）
   */
  ensureAudible(): void {
    for (const [ctx, chain] of this.chains) {
      if (ctx.state === 'closed') {
        this.chains.delete(ctx);
        continue;
      }
      const state = ctx.state as string;
      if ((state === 'suspended' || state === 'interrupted') && typeof ctx.resume === 'function') {
        void ctx.resume().catch(() => {});
      }
      if (!this.fadeOutTimer) {
        try {
          if (chain.fadeGain.gain.value < 0.99) {
            const now = ctx.currentTime || 0;
            chain.fadeGain.gain.cancelScheduledValues(now);
            chain.fadeGain.gain.setValueAtTime(1, now);
          }
        } catch {
          // 忽略调度异常
        }
      }
    }
  }

  sampleSpectrum(): number[] {
    return sampleSpectrumFromChains(this.chains);
  }

  getActiveChainCount(): number {
    return this.chains.size;
  }

  private cancelPendingFadeTimers(): void {
    if (this.fadeOutTimer) {
      clearTimeout(this.fadeOutTimer);
      this.fadeOutTimer = null;
    }
    if (this.fadeResetTimer) {
      clearTimeout(this.fadeResetTimer);
      this.fadeResetTimer = null;
    }
  }

  private cleanupClosedContext(ctx: AudioContext): void {
    this.chains.delete(ctx);
    if (this.mediaAudioContext === ctx) {
      this.mediaAudioContext = null;
    }
  }

  private getOrCreateChain(ctx: AudioContext): AudioContextChain | null {
    const existing = this.chains.get(ctx);
    if (existing) return existing;
    const chain = buildAudioContextChain(ctx, this.internalNodes, this.origConnect);
    if (!chain) return null;
    this.chains.set(ctx, chain);
    if (typeof ctx.addEventListener === 'function') {
      const onStateChange = () => {
        if (ctx.state === 'closed') {
          this.cleanupClosedContext(ctx);
          if (typeof ctx.removeEventListener === 'function') {
            ctx.removeEventListener('statechange', onStateChange);
          }
        }
      };
      ctx.addEventListener('statechange', onStateChange);
    }
    syncAudioChainParameters(chain, this.getEffectiveConfig(), this.internalNodes, this.origConnect);
    return chain;
  }
}
