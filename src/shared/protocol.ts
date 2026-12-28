import { QUICK_SOUND_SCENES, type QuickSoundSceneId } from './audioEffects';

/**
 * fnmusic:// 自定义协议与本地自动化控制动作解析（纯函数，零运行时依赖）
 */

export type ToggleMode = 'toggle' | 'on' | 'off';

export type AutomationAction =
  | { type: 'player'; command: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'favorite' }
  | { type: 'seek'; positionSec: number }
  | { type: 'lyrics'; mode: ToggleMode }
  | { type: 'mini'; mode: ToggleMode }
  | { type: 'notch'; mode: ToggleMode }
  | { type: 'scene'; sceneId: QuickSoundSceneId }
  | { type: 'window'; target: 'main' | 'settings' };

export const PROTOCOL_SCHEME = 'fnmusic';

const VALID_SCENE_IDS = new Set<string>(QUICK_SOUND_SCENES.map((s) => s.id));

function parseToggleMode(raw: string | null): ToggleMode {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (normalized === 'on' || normalized === 'true' || normalized === '1' || normalized === 'open') {
    return 'on';
  }
  if (normalized === 'off' || normalized === 'false' || normalized === '0' || normalized === 'close') {
    return 'off';
  }
  return 'toggle';
}

/**
 * 解析动作名与查询参数为统一的 AutomationAction
 */
export function resolveAutomationCommand(
  rawAction: string,
  params?: URLSearchParams,
): AutomationAction | null {
  const action = rawAction.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!action) return null;

  switch (action) {
    case 'play':
      return { type: 'player', command: 'play' };
    case 'pause':
      return { type: 'player', command: 'pause' };
    case 'toggle':
    case 'playpause':
      return { type: 'player', command: 'toggle' };
    case 'next':
      return { type: 'player', command: 'next' };
    case 'previous':
    case 'prev':
      return { type: 'player', command: 'previous' };
    case 'like':
    case 'favorite':
      return { type: 'player', command: 'favorite' };
    case 'seek': {
      const pos = Number(params?.get('pos') ?? params?.get('position') ?? NaN);
      if (!Number.isFinite(pos) || pos < 0) return null;
      return { type: 'seek', positionSec: pos };
    }
    case 'lyrics':
      return { type: 'lyrics', mode: parseToggleMode(params?.get('action') ?? null) };
    case 'mini':
      return { type: 'mini', mode: parseToggleMode(params?.get('action') ?? null) };
    case 'notch':
      return { type: 'notch', mode: parseToggleMode(params?.get('action') ?? null) };
    case 'scene': {
      const id = (params?.get('id') ?? '').trim().toLowerCase();
      if (id === 'none' || id === 'off') {
        return { type: 'scene', sceneId: 'none' };
      }
      if (!VALID_SCENE_IDS.has(id)) return null;
      return { type: 'scene', sceneId: id as QuickSoundSceneId };
    }
    case 'show':
    case 'open':
      return { type: 'window', target: 'main' };
    case 'settings':
      return { type: 'window', target: 'settings' };
    default:
      return null;
  }
}

/**
 * 解析 fnmusic:// URL（兼容 fnmusic://toggle 与 fnmusic:///toggle?x=1 两种格式）
 */
export function parseProtocolUrl(rawUrl: string): AutomationAction | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const hostPart = parsed.hostname || '';
    const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '');
    const actionName = hostPart || pathPart.split('/')[0] || '';
    return resolveAutomationCommand(actionName, parsed.searchParams);
  } catch {
    return null;
  }
}
