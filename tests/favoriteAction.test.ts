import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialPlaybackState } from '../src/bridge/bridgeOptions';
import { findFavoriteButton, triggerFavoriteButton } from '../src/bridge/features/favoriteAction';
import { LyricCoordinator } from '../src/bridge/features/lyricCoordinator';
import { installNetworkHook } from '../src/bridge/hooks/networkHook';

interface MockElement {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  parentElement: MockElement | null;
  attrs: Record<string, string>;
  rect: { top: number; left: number; width: number; height: number };
  children: MockElement[];
  click: ReturnType<typeof vi.fn>;
  getAttribute: (name: string) => string | null;
  getBoundingClientRect: () => { top: number; left: number; width: number; height: number };
  closest: (selector: string) => MockElement | null;
  querySelectorAll: (selector: string) => MockElement[];
}

function createMockEl(opts: {
  tagName?: string;
  id?: string;
  className?: string;
  textContent?: string;
  attrs?: Record<string, string>;
  rect?: { top: number; left: number; width: number; height: number };
  children?: MockElement[];
}): MockElement {
  const el: MockElement = {
    tagName: (opts.tagName || 'DIV').toUpperCase(),
    id: opts.id || '',
    className: opts.className || '',
    textContent: opts.textContent || '',
    parentElement: null,
    attrs: opts.attrs ?? {},
    rect: opts.rect ?? { top: 740, left: 200, width: 40, height: 40 },
    children: opts.children ?? [],
    click: vi.fn(),
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
    getBoundingClientRect() {
      return this.rect;
    },
    closest(selector: string) {
      let cur: MockElement | null = this;
      const parts = selector.split(',').map((s) => s.trim());
      while (cur) {
        for (const part of parts) {
          if (part.startsWith('#') && cur.id === part.slice(1)) return cur;
          if (part.startsWith('.') && cur.className.split(/\s+/).includes(part.slice(1))) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector: string) {
      const results: MockElement[] = [];
      const parts = selector.split(',').map((s) => s.trim());
      const visit = (node: MockElement) => {
        for (const child of node.children) {
          const matched = parts.some((part) => {
            if (part === '[role="button"]') return child.attrs.role === 'button';
            return child.tagName === part.toUpperCase();
          });
          if (matched) results.push(child);
          visit(child);
        }
      };
      visit(this);
      return results;
    },
  };
  for (const child of el.children) child.parentElement = el;
  return el;
}

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  (globalThis as { document?: unknown }).document = originalDocument;
  (globalThis as { window?: unknown }).window = originalWindow;
});

describe('收藏按钮识别与 API 兜底 (favoriteAction + networkHook)', () => {
  it('排除侧边栏「我的收藏」导航项，精准命中 .music-player-glass 内的收藏按钮', () => {
    const navBtn = createMockEl({
      tagName: 'BUTTON',
      textContent: '我的收藏',
      rect: { top: 220, left: 20, width: 180, height: 40 },
    });
    const playerFavBtn = createMockEl({
      tagName: 'BUTTON',
      attrs: { 'aria-label': '取消喜欢' },
      rect: { top: 740, left: 320, width: 40, height: 40 },
    });
    const playerBar = createMockEl({
      tagName: 'DIV',
      className: 'music-player-glass',
      children: [playerFavBtn],
    });
    const root = createMockEl({ children: [navBtn, playerBar] });

    (globalThis as { document?: unknown }).document = {
      querySelectorAll: (s: string) => root.querySelectorAll(s),
    };
    (globalThis as { window?: unknown }).window = { innerHeight: 800 };

    expect(findFavoriteButton()).toBe(playerFavBtn);
    expect(triggerFavoriteButton()).toBe(true);
    expect(playerFavBtn.click).toHaveBeenCalledTimes(1);
    expect(navBtn.click).not.toHaveBeenCalled();
  });

  it('通过 networkHook.toggleFavoriteViaApi 直连官方收藏接口并同步 isFavorite', async () => {
    const state = createInitialPlaybackState();
    state.isFavorite = true;
    const reported: boolean[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/track/metadata')) {
        return {
          ok: true,
          clone: () => ({
            json: async () => ({ data: { guid: 'track-guid-001', isFavorite: true } }),
          }),
        };
      }
      if (url.includes('/favorite-track/delete') || url.includes('/favorite-track/create')) {
        expect(init?.method).toBe('POST');
        expect(init?.body).toBe(JSON.stringify({ trackGUID: 'track-guid-001' }));
        expect((init?.headers as Record<string, string>)?.authx).toBe('signed-authx');
        return {
          ok: true,
          clone: () => ({ json: async () => ({ code: 0 }) }),
        };
      }
      return { ok: false, clone: () => ({ json: async () => ({}) }) };
    });

    (globalThis as { window?: unknown }).window = {
      location: { origin: 'http://192.168.1.10:5666' },
      fetch: fetchMock,
    };

    const electronBridge = {
      reportPlaybackState: (s: { isFavorite: boolean }) => reported.push(s.isFavorite),
      signAuthx: async () => 'signed-authx',
    } as never;

    const lyricCoordinator = new LyricCoordinator({
      state,
      electronBridge,
      initialOffsetMs: 0,
      initialOnlineFallback: false,
      getActivePlayableAudio: () => null,
    });

    const controller = installNetworkHook({ state, electronBridge, lyricCoordinator });
    await window.fetch('http://192.168.1.10:5666/music/api/v1/track/metadata?trackGUID=track-guid-001');
    await new Promise((r) => setTimeout(r, 10));

    expect(await controller.toggleFavoriteViaApi()).toBe(true);
    expect(state.isFavorite).toBe(false);
    await new Promise((r) => setTimeout(r, 10));

    expect(await controller.toggleFavoriteViaApi()).toBe(true);
    expect(state.isFavorite).toBe(true);
    await new Promise((r) => setTimeout(r, 10));

    expect(reported.slice(-2)).toEqual([false, true]);
  });
});
