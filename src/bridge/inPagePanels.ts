import {
  EQ_BAND_LABELS,
  EQ_MAX_GAIN_DB,
  EQ_MIN_GAIN_DB,
  EQ_PRESETS,
  type AudioEffectsConfig,
} from '../shared/audioEffects';
import type { SleepTimerState } from '../shared/types';
import { BRIDGE_ICONS } from './icons';

export function formatTimerBadge(timer: SleepTimerState): string {
  if (timer.mode === 'after-track') return '末曲';
  if (timer.mode === 'countdown' && timer.remainingSec > 0) {
    const mins = Math.floor(timer.remainingSec / 60);
    const secs = timer.remainingSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return '';
}

export function renderControlBarMarkup(): string {
  return [
    '<span class="fn-inj-divider" aria-hidden="true"></span>',
    `<button type="button" class="fn-inj-btn" data-fn-btn="eq" title="专业 10 段音效中心" aria-label="专业 10 段音效中心">${BRIDGE_ICONS.eq}<span class="fn-inj-label">EQ</span></button>`,
    `<button type="button" class="fn-inj-btn" data-fn-btn="lyrics" title="开关桌面歌词" aria-label="开关桌面歌词">${BRIDGE_ICONS.lyrics}<span class="fn-inj-label">歌词</span></button>`,
    `<button type="button" class="fn-inj-btn" data-fn-btn="sleep" title="睡眠定时关闭" aria-label="睡眠定时关闭">${BRIDGE_ICONS.timer}<span class="fn-inj-badge" data-fn-sleep-badge></span></button>`,
    `<button type="button" class="fn-inj-btn" data-fn-btn="mini" title="切换迷你播放器" aria-label="切换迷你播放器">${BRIDGE_ICONS.mini}<span class="fn-inj-label">迷你</span></button>`,
  ].join('');
}

export function renderTopSettingsButtonMarkup(): string {
  return [
    BRIDGE_ICONS.desktop,
    '<span class="fn-top-desktop-dot" aria-hidden="true"></span>',
    '<span class="fn-top-desktop-tooltip" role="tooltip">桌面偏好设置 <kbd>⌘,</kbd></span>',
  ].join('');
}

export function renderSleepMenuMarkup(): string {
  return [
    '<button type="button" class="fn-sleep-opt" data-sleep-mode="off">关闭睡眠定时</button>',
    '<button type="button" class="fn-sleep-opt" data-sleep-mode="countdown" data-sleep-mins="15">15 分钟后暂停</button>',
    '<button type="button" class="fn-sleep-opt" data-sleep-mode="countdown" data-sleep-mins="30">30 分钟后暂停</button>',
    '<button type="button" class="fn-sleep-opt" data-sleep-mode="countdown" data-sleep-mins="60">60 分钟后暂停</button>',
    '<button type="button" class="fn-sleep-opt" data-sleep-mode="after-track">播完当前这首后暂停</button>',
  ].join('');
}

export function renderEqPanelMarkup(): string {
  const presetButtons = EQ_PRESETS.map(
    (p) => `<button type="button" class="fn-eq-preset-btn" data-eq-preset="${p.id}">${p.name}</button>`,
  ).join('');

  const bandColumns = EQ_BAND_LABELS.map(
    (label, idx) => `
      <div class="fn-eq-band">
        <span class="fn-eq-db" data-eq-db="${idx}">0</span>
        <div class="fn-eq-slider-wrap">
          <input class="fn-eq-slider" type="range" min="${EQ_MIN_GAIN_DB}" max="${EQ_MAX_GAIN_DB}" step="0.5" value="0" data-eq-band="${idx}" />
        </div>
        <span class="fn-eq-freq">${label}</span>
      </div>
    `,
  ).join('');

  return `
    <div class="fn-eq-header">
      <div class="fn-eq-title-group">
        <span class="fn-eq-title">专业音效中心</span>
        <label class="fn-eq-extra-row" style="gap:5px;cursor:pointer">
          <input type="checkbox" data-eq-enabled />
          <span>启用</span>
        </label>
      </div>
      <div class="fn-eq-actions">
        <button type="button" class="fn-eq-pill-btn" data-eq-reset>重置</button>
        <button type="button" class="fn-eq-pill-btn" data-eq-close>收起</button>
      </div>
    </div>
    <div class="fn-eq-presets">${presetButtons}</div>
    <div class="fn-eq-bands">${bandColumns}</div>
    <div class="fn-eq-extras">
      <label class="fn-eq-extra-row" style="cursor:pointer">
        <span>响度均衡</span>
        <input type="checkbox" data-eq-loudness />
      </label>
      <label class="fn-eq-extra-row" style="cursor:pointer">
        <span>暂停淡入淡出</span>
        <input type="checkbox" data-eq-fade />
      </label>
      <div class="fn-eq-extra-row">
        <span>人声增强</span>
        <input type="range" min="0" max="100" step="5" value="0" data-eq-vocal />
      </div>
      <div class="fn-eq-extra-row">
        <span>立体声场</span>
        <input type="range" min="0" max="100" step="5" value="50" data-eq-stereo />
      </div>
    </div>
  `;
}

export function syncEqPanelState(eqPanel: HTMLElement, effects: AudioEffectsConfig): void {
  eqPanel.classList.toggle('is-disabled', !effects.enabled);

  const enabledInput = eqPanel.querySelector<HTMLInputElement>('[data-eq-enabled]');
  const loudnessInput = eqPanel.querySelector<HTMLInputElement>('[data-eq-loudness]');
  const fadeInput = eqPanel.querySelector<HTMLInputElement>('[data-eq-fade]');
  const vocalInput = eqPanel.querySelector<HTMLInputElement>('[data-eq-vocal]');
  const stereoInput = eqPanel.querySelector<HTMLInputElement>('[data-eq-stereo]');

  if (enabledInput) enabledInput.checked = effects.enabled;
  if (loudnessInput) loudnessInput.checked = effects.loudnessNormalization;
  if (fadeInput) fadeInput.checked = effects.smoothFade;
  if (vocalInput) vocalInput.value = String(effects.vocalEnhancement);
  if (stereoInput) stereoInput.value = String(effects.stereoWidth);

  const presetButtons = eqPanel.querySelectorAll<HTMLButtonElement>('[data-eq-preset]');
  for (const btn of presetButtons) {
    btn.classList.toggle('is-active', btn.dataset.eqPreset === effects.preset);
  }

  const dbLabels = eqPanel.querySelectorAll<HTMLElement>('[data-eq-db]');
  const sliders = eqPanel.querySelectorAll<HTMLInputElement>('[data-eq-band]');
  for (const slider of sliders) {
    const idx = Number(slider.dataset.eqBand);
    const gain = effects.bands[idx] ?? 0;
    slider.value = String(gain);
    const dbEl = dbLabels[idx];
    if (dbEl) {
      dbEl.textContent = gain > 0 ? `+${gain}` : String(gain);
    }
  }
}

export function syncSleepMenuState(sleepMenu: HTMLElement, sleepTimer: SleepTimerState): void {
  const opts = sleepMenu.querySelectorAll<HTMLButtonElement>('.fn-sleep-opt');
  for (const opt of opts) {
    const mode = opt.dataset.sleepMode;
    const optMins = opt.dataset.sleepMins ? Number(opt.dataset.sleepMins) : 0;
    const active =
      (mode === 'off' && sleepTimer.mode === 'off') ||
      (mode === 'after-track' && sleepTimer.mode === 'after-track') ||
      (mode === 'countdown' &&
        sleepTimer.mode === 'countdown' &&
        optMins > 0 &&
        sleepTimer.durationMinutes === optMins);
    opt.classList.toggle('is-active', active);
  }
}
