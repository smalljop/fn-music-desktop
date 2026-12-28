import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeFullscreenControlsDockPosition,
  computePopoverPosition,
} from '../src/bridge/domGeometry';
import { DomInjector } from '../src/bridge/domInjector';
import {
  isFullscreenNowPlayingPage,
  resolveFullscreenControlsAnchor,
} from '../src/bridge/hostAnchors';

interface FakeNode {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  attrs: Record<string, string>;
  children: FakeNode[];
  parentElement: FakeNode | null;
  parentNode: FakeNode | null;
  readonly isConnected: boolean;
  readonly firstChild: FakeNode | null;
  readonly firstElementChild: FakeNode | null;
  readonly lastElementChild: FakeNode | null;
  readonly nextSibling: FakeNode | null;
  readonly nextElementSibling: FakeNode | null;
  appendChild: (child: FakeNode) => FakeNode;
  insertBefore: (child: FakeNode, ref: FakeNode | null) => FakeNode;
  removeChild: (child: FakeNode) => FakeNode;
  remove: () => void;
  setAttribute: (name: string, value: string) => void;
  getAttribute: (name: string) => string | null;
}

function createFakeNode(tagName: string, className = ''): FakeNode {
  const node: FakeNode = {
    tagName: tagName.toUpperCase(),
    id: '',
    className,
    textContent: '',
    attrs: {},
    children: [],
    parentElement: null,
    parentNode: null,
    get isConnected() {
      let cur: FakeNode | null = this;
      while (cur) {
        if (cur.tagName === 'HTML') return true;
        cur = cur.parentElement;
      }
      return false;
    },
    get firstChild() {
      return this.children[0] ?? null;
    },
    get firstElementChild() {
      return this.children[0] ?? null;
    },
    get lastElementChild() {
      return this.children[this.children.length - 1] ?? null;
    },
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] ?? null) : null;
    },
    get nextElementSibling() {
      return this.nextSibling;
    },
    appendChild(child: FakeNode) {
      if (child.parentElement) {
        child.parentElement.removeChild(child);
      }
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child: FakeNode, ref: FakeNode | null) {
      if (child.parentElement) {
        child.parentElement.removeChild(child);
      }
      child.parentElement = this;
      child.parentNode = this;
      if (!ref) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(ref);
      if (idx === -1) {
        this.children.push(child);
      } else {
        this.children.splice(idx, 0, child);
      }
      return child;
    },
    removeChild(child: FakeNode) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (this.parentElement) {
        this.parentElement.removeChild(this);
      }
    },
    setAttribute(name: string, value: string) {
      this.attrs[name] = value;
    },
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
  };
  return node;
}

function findNodeById(root: FakeNode, id: string): FakeNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}

function findNodeByClass(root: FakeNode, className: string): FakeNode | null {
  if (root.className.split(/\s+/).includes(className)) return root;
  for (const child of root.children) {
    const found = findNodeByClass(child, className);
    if (found) return found;
  }
  return null;
}

function installFakeDom() {
  const html = createFakeNode('html');
  const head = createFakeNode('head');
  const body = createFakeNode('body');
  html.appendChild(head);
  html.appendChild(body);

  const fakeDoc = {
    readyState: 'complete',
    documentElement: html,
    head,
    body,
    createElement: (tag: string) => createFakeNode(tag),
    getElementById: (id: string) => findNodeById(html, id),
    querySelector: (selector: string) => {
      if (selector.startsWith('.')) {
        return findNodeByClass(html, selector.slice(1));
      }
      if (selector.startsWith('#')) {
        return findNodeById(html, selector.slice(1));
      }
      return null;
    },
  };

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDoc,
  });

  return { html, head, body, fakeDoc };
}

describe('DomInjector 通用 DOM 注入工具类', () => {
  const originalDocument = globalThis.document;

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: originalDocument,
    });
  });

  it('支持样式保活以及从 fallback 无损迁移到播放条容器，并在宿主重建后自动重新注入', () => {
    const { head, body } = installFakeDom();
    const createSpy = vi.fn(() => createFakeNode('div') as unknown as HTMLElement);
    const onMountSpy = vi.fn();

    const injector = new DomInjector({ observeDebounceMs: 0 });
    injector
      .registerStyle('test-style', '.demo { color: red; }')
      .registerSlot({
        id: 'test-controls',
        create: createSpy,
        targets: [
          { mode: 'player-bar', resolve: '.music-player-glass', position: 'append' },
          { mode: 'fallback', resolve: () => document.body, position: 'append' },
        ],
        onMount: onMountSpy,
      });

    // 1. 初始无播放条：样式写入 head，控件挂载至 fallback (body)
    injector.start();
    expect(head.children).toHaveLength(1);
    expect(head.children[0].id).toBe('test-style');
    expect(injector.getMode('test-controls')).toBe('fallback');
    expect(body.lastElementChild?.id).toBe('test-controls');
    expect((body.lastElementChild as FakeNode).getAttribute('data-fn-mount-mode')).toBe('fallback');
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(onMountSpy).toHaveBeenCalledTimes(1);

    // 2. 幂等校验：状态未变时再次 sync 不重复触发 onMount
    injector.sync();
    expect(onMountSpy).toHaveBeenCalledTimes(1);

    // 3. 播放条出现：同一节点无损迁移到 .music-player-glass，不重复调用 create
    const firstBar = createFakeNode('div', 'music-player-glass');
    body.appendChild(firstBar);
    injector.sync();

    expect(injector.getMode('test-controls')).toBe('player-bar');
    expect(firstBar.lastElementChild?.id).toBe('test-controls');
    expect((firstBar.lastElementChild as FakeNode).getAttribute('data-fn-mount-mode')).toBe('player-bar');
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(onMountSpy).toHaveBeenCalledTimes(2);

    // 4. 模拟进入全屏：播放条被卸载，自动回退至 body
    firstBar.remove();
    injector.sync();
    expect(injector.getMode('test-controls')).toBe('fallback');
    expect(body.lastElementChild?.id).toBe('test-controls');

    // 5. 模拟退出全屏：新的播放条重建，且样式若被误删也能自动补回
    head.children[0].remove();
    const rebuiltBar = createFakeNode('div', 'music-player-glass');
    body.appendChild(rebuiltBar);
    injector.sync();

    expect(head.children).toHaveLength(1);
    expect(injector.getMode('test-controls')).toBe('player-bar');
    expect(rebuiltBar.lastElementChild?.id).toBe('test-controls');
    expect(createSpy).toHaveBeenCalledTimes(1);

    injector.stop();
  });

  it('同父容器注册多个 append 槽位时保持幂等，不会互相争抢末尾导致反复重插打断点击', () => {
    const { body } = installFakeDom();
    const mountA = vi.fn();
    const mountB = vi.fn();

    const injector = new DomInjector({ observeDebounceMs: 0 });
    injector
      .registerSlot({
        id: 'slot-sleep',
        create: () => createFakeNode('div') as unknown as HTMLElement,
        targets: [{ mode: 'body', resolve: () => document.body, position: 'append' }],
        onMount: mountA,
      })
      .registerSlot({
        id: 'slot-eq',
        create: () => createFakeNode('div') as unknown as HTMLElement,
        targets: [{ mode: 'body', resolve: () => document.body, position: 'append' }],
        onMount: mountB,
      });

    injector.start();
    expect(mountA).toHaveBeenCalledTimes(1);
    expect(mountB).toHaveBeenCalledTimes(1);

    // 多次重复同步以及宿主在 body 末尾新增节点，都不应触发已挂载槽位重新 appendChild
    body.appendChild(createFakeNode('div', 'host-portal'));
    injector.sync();
    injector.sync();
    expect(mountA).toHaveBeenCalledTimes(1);
    expect(mountB).toHaveBeenCalledTimes(1);

    injector.stop();
  });

  it('已挂载在最高优先级且仍连通的锚点时 sync 直接短路，跳过重复 resolver 查询', () => {
    const { body } = installFakeDom();
    const resolvePrimary = vi.fn(() => body as unknown as HTMLElement);

    const injector = new DomInjector({ observeDebounceMs: 0 });
    injector.registerSlot({
      id: 'slot-primary-fastpath',
      create: () => createFakeNode('div') as unknown as HTMLElement,
      targets: [{ mode: 'body', resolve: resolvePrimary, position: 'append' }],
    });

    injector.start();
    expect(resolvePrimary).toHaveBeenCalledTimes(1);

    // 连续多次 sync 均应命中短路，不再调用 resolver
    injector.sync();
    injector.sync();
    injector.sync();
    expect(resolvePrimary).toHaveBeenCalledTimes(1);

    injector.stop();
  });

  it('computePopoverPosition 支持播放条上方弹出、回退模式下方弹出与视口边界防溢出', () => {
    // 播放条位于底部时优先向上弹出，且右侧不溢出视口
    const abovePos = computePopoverPosition({
      anchorRect: { left: 1020, right: 1056, top: 730, bottom: 766, width: 36, height: 36 },
      panelWidth: 472,
      panelHeight: 280,
      viewportWidth: 1120,
      viewportHeight: 800,
      preferredPlacement: 'top',
      gap: 12,
    });
    expect(abovePos.placement).toBe('top');
    expect(abovePos.top).toBe(730 - 12 - 280);
    expect(abovePos.left).toBe(1120 - 472 - 14);

    // 顶栏按钮下方弹出
    const belowPos = computePopoverPosition({
      anchorRect: { left: 960, right: 1010, top: 8, bottom: 30, width: 50, height: 22 },
      panelWidth: 186,
      panelHeight: 160,
      viewportWidth: 1120,
      viewportHeight: 800,
      preferredPlacement: 'bottom',
      gap: 12,
    });
    expect(belowPos.placement).toBe('bottom');
    expect(belowPos.top).toBe(30 + 12);
    expect(belowPos.left).toBe(960 + 25 - 93);
  });

  it('computeFullscreenControlsDockPosition 支持水平居中对齐到左侧播放操作按钮正下方与左下角安全回退', () => {
    // 命中左侧播放控制按钮行：胶囊水平居中对齐至操作行中心，位于操作行下方 24px
    const anchored = computeFullscreenControlsDockPosition({
      anchorRect: { left: 170, right: 530, top: 656, bottom: 702, width: 360, height: 46 },
      viewportWidth: 1280,
      viewportHeight: 800,
      barWidth: 244,
    });
    expect(anchored).toEqual({
      left: 350,
      top: 726,
      bottom: null,
      height: 40,
      centered: true,
      anchored: true,
    });

    // 窗口较矮导致下方空间紧张时，垂直位置自动钳位在视口底边安全边距内
    const clamped = computeFullscreenControlsDockPosition({
      anchorRect: { left: 20, right: 80, top: 530, bottom: 572, width: 60, height: 42 },
      viewportWidth: 1000,
      viewportHeight: 620,
      barWidth: 244,
    });
    expect(clamped).toEqual({
      left: 14 + 122,
      top: 620 - 40 - 10,
      bottom: null,
      height: 40,
      centered: true,
      anchored: true,
    });

    // 未检测到播放操作按钮行时回退到左下角默认安全边距
    const fallback = computeFullscreenControlsDockPosition({
      anchorRect: null,
      viewportWidth: 1280,
      viewportHeight: 800,
    });
    expect(fallback).toEqual({
      left: 24,
      top: null,
      bottom: 24,
      height: 40,
      centered: false,
      anchored: false,
    });
  });

  it('迁移目标插入失败（before 锚点无父节点）时不误触发 onUnmount', () => {
    const { body } = installFakeDom();
    const onUnmount = vi.fn();
    let detachedAnchor: FakeNode | null = null;

    const injector = new DomInjector({ observeDebounceMs: 0 });
    injector.registerSlot({
      id: 'slot-insert-fail',
      create: () => createFakeNode('div') as unknown as HTMLElement,
      targets: [
        {
          mode: 'before-detached',
          resolve: () => detachedAnchor as unknown as HTMLElement | null,
          position: 'before',
        },
        { mode: 'fallback', resolve: () => document.body, position: 'append' },
      ],
      onUnmount,
    });

    injector.start();
    expect(injector.getMode('slot-insert-fail')).toBe('fallback');
    expect(body.lastElementChild?.id).toBe('slot-insert-fail');

    // 提供了一个无父节点的锚点，before 插入返回 false，不应误触 onUnmount
    detachedAnchor = createFakeNode('div', 'orphan');
    injector.sync();
    expect(onUnmount).not.toHaveBeenCalled();
    expect(injector.getMode('slot-insert-fail')).toBe('fallback');

    injector.stop();
  });

  it('页面处于 document.hidden 隐藏态时挂起 MutationObserver 同步，恢复可见后再补同步', () => {
    const { body, fakeDoc } = installFakeDom();
    const origMutationObserver = globalThis.MutationObserver;
    const visibilityListeners = new Set<() => void>();
    let hidden = false;
    let observeCalls = 0;
    let disconnectCalls = 0;
    const observerCallbacks: Array<() => void> = [];
    const triggerObserver = () => {
      for (const cb of observerCallbacks) cb();
    };

    Object.defineProperty(fakeDoc, 'hidden', {
      configurable: true,
      get: () => hidden,
    });
    Object.assign(fakeDoc, {
      addEventListener: (type: string, fn: () => void) => {
        if (type === 'visibilitychange') visibilityListeners.add(fn);
      },
      removeEventListener: (type: string, fn: () => void) => {
        if (type === 'visibilitychange') visibilityListeners.delete(fn);
      },
    });

    class FakeMutationObserver {
      constructor(cb: () => void) {
        observerCallbacks.push(cb);
      }
      observe() {
        observeCalls += 1;
      }
      disconnect() {
        disconnectCalls += 1;
      }
      takeRecords() {
        return [];
      }
    }

    Object.defineProperty(globalThis, 'MutationObserver', {
      configurable: true,
      value: FakeMutationObserver,
    });

    try {
      const resolvePrimary = vi.fn(() => null as HTMLElement | null);
      const injector = new DomInjector({ observeDebounceMs: 0 });
      injector.registerSlot({
        id: 'slot-hidden-guard',
        create: () => createFakeNode('div') as unknown as HTMLElement,
        targets: [
          { mode: 'primary', resolve: resolvePrimary, position: 'append' },
          { mode: 'fallback', resolve: () => body as unknown as HTMLElement, position: 'append' },
        ],
      });

      injector.start();
      expect(resolvePrimary).toHaveBeenCalledTimes(1);
      expect(observeCalls).toBe(1);

      // 切到隐藏态并触发 visibilitychange：应主动 disconnect 观察者，期间不执行任何 DOM 查询
      hidden = true;
      for (const fn of visibilityListeners) fn();
      const disconnectsAfterHide = disconnectCalls;
      expect(disconnectsAfterHide).toBeGreaterThanOrEqual(2);
      triggerObserver();
      triggerObserver();
      expect(resolvePrimary).toHaveBeenCalledTimes(1);

      // 恢复可见后触发 visibilitychange，应重新 observe 并自动补发一次同步
      hidden = false;
      for (const fn of visibilityListeners) fn();
      expect(observeCalls).toBe(2);
      expect(resolvePrimary).toHaveBeenCalledTimes(2);

      injector.stop();
      expect(visibilityListeners.size).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'MutationObserver', {
        configurable: true,
        value: origMutationObserver,
      });
    }
  });

  it('高频 DOM 变更下通过 observeMaxWaitMs 防止防抖饥饿，按上限触发一次同步', () => {
    vi.useFakeTimers();
    const { fakeDoc } = installFakeDom();
    const origMutationObserver = globalThis.MutationObserver;
    const observerCallbacks: Array<() => void> = [];
    const triggerObserver = () => {
      for (const cb of observerCallbacks) cb();
    };

    class FakeMutationObserver {
      constructor(cb: () => void) {
        observerCallbacks.push(cb);
      }
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }

    Object.defineProperty(globalThis, 'MutationObserver', {
      configurable: true,
      value: FakeMutationObserver,
    });
    Object.assign(fakeDoc, {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    try {
      const resolveTarget = vi.fn(() => null as HTMLElement | null);
      const injector = new DomInjector({
        observeDebounceMs: 160,
        observeMaxWaitMs: 320,
      });
      injector.registerSlot({
        id: 'slot-max-wait',
        create: () => createFakeNode('div') as unknown as HTMLElement,
        targets: [{ mode: 'primary', resolve: resolveTarget, position: 'append' }],
      });

      injector.start();
      expect(resolveTarget).toHaveBeenCalledTimes(1);

      // 每 80ms 持续触发变更（始终小于 160ms 防抖间隔），若无 maxWait 会被无限推迟
      vi.advanceTimersByTime(80);
      triggerObserver();
      vi.advanceTimersByTime(80);
      triggerObserver();
      vi.advanceTimersByTime(80);
      triggerObserver();
      expect(resolveTarget).toHaveBeenCalledTimes(1);

      // 到达第一个 maxWait（80 + 320 = 400ms）时必定强制触发一次同步
      vi.advanceTimersByTime(160);
      expect(resolveTarget).toHaveBeenCalledTimes(2);

      injector.stop();
    } finally {
      Object.defineProperty(globalThis, 'MutationObserver', {
        configurable: true,
        value: origMutationObserver,
      });
    }
  });

  it('isFullscreenNowPlayingPage 仅在全屏播放页返回 true，避免首页骨架屏误挂载左下角回退胶囊', () => {
    const ids = {
      barId: 'fn-music-injected-controls',
      topSettingsId: 'fn-music-top-settings-btn',
      eqPanelId: 'fn-music-eq-panel',
      sleepMenuId: 'fn-music-sleep-menu',
    };

    let pathname = '/music/';
    let cornerEl: unknown = null;
    let sliders: Array<{
      closest: (sel: string) => unknown;
      getBoundingClientRect: () => { left: number; top: number; bottom: number; width: number; height: number };
    }> = [];

    vi.stubGlobal('window', {
      location: {
        get pathname() {
          return pathname;
        },
      },
      innerWidth: 1280,
      innerHeight: 800,
    });
    vi.stubGlobal('document', {
      querySelector: (sel: string) => (sel.includes('data-now-playing-corner-control') ? cornerEl : null),
      querySelectorAll: () => sliders,
    });

    // 1. 首页加载期（无角标且无左侧进度条）应返回 false
    expect(isFullscreenNowPlayingPage(ids)).toBe(false);

    // 2. 出现全屏页角标控制按钮时返回 true
    cornerEl = {};
    expect(isFullscreenNowPlayingPage(ids)).toBe(true);

    // 3. 登录页即使出现干扰节点也返回 false
    pathname = '/login';
    expect(isFullscreenNowPlayingPage(ids)).toBe(false);

    // 4. 无角标但命中左下区域播放进度条时兜底返回 true
    pathname = '/music/';
    cornerEl = null;
    sliders = [
      {
        closest: () => null,
        getBoundingClientRect: () => ({ left: 160, top: 520, bottom: 536, width: 320, height: 16 }),
      },
    ];
    expect(isFullscreenNowPlayingPage(ids)).toBe(true);
  });

  it('resolveFullscreenControlsAnchor 过滤全屏层遮挡干扰、支持同行水平拆分并在无标准 slider 时按专辑封面对齐', () => {
    const ids = {
      barId: 'fn-music-injected-controls',
      topSettingsId: 'fn-music-top-settings-btn',
      eqPanelId: 'fn-music-eq-panel',
      sleepMenuId: 'fn-music-sleep-menu',
    };

    interface RectSpec {
      left: number;
      top: number;
      width: number;
      height: number;
    }

    const makeElement = (
      tagName: string,
      rect: RectSpec,
      extra?: { occluded?: boolean; parent?: unknown },
    ) => {
      const domRect = {
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        width: rect.width,
        height: rect.height,
      };
      const el: Record<string, unknown> = {
        tagName: tagName.toUpperCase(),
        id: '',
        parentElement: extra?.parent ?? null,
        closest: () => null,
        contains: (other: unknown) => other === el,
        getBoundingClientRect: () => domRect,
        __occluded: Boolean(extra?.occluded),
      };
      return el;
    };

    // 1. 2048x1436 全屏遮挡场景：底层左下角 5 键行被全屏遮罩挡住，命中全屏层内真实播控行
    const overlayCoverMask = makeElement('div', { left: 0, top: 0, width: 2048, height: 1436 });
    const slider = makeElement('div', { left: 756, top: 954, width: 478, height: 12 });
    const realRow = [756, 868, 973, 1086, 1198].map((left) =>
      makeElement('button', { left, top: 1018, width: 36, height: 36 }),
    );
    const occludedBottomRow = [368, 424, 480, 536, 592].map((left) =>
      makeElement('button', { left, top: 1300, width: 32, height: 32 }, { occluded: true }),
    );

    const allNodesScenario1 = [...occludedBottomRow, ...realRow];
    vi.stubGlobal('window', {
      innerWidth: 2048,
      innerHeight: 1436,
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'static' }),
    });
    vi.stubGlobal('document', {
      body: { tagName: 'BODY' },
      documentElement: { tagName: 'HTML' },
      querySelector: () => null,
      querySelectorAll: (sel: string) => {
        if (sel.includes('semi-slider')) return [slider];
        if (sel.includes('button')) return allNodesScenario1;
        return [];
      },
      elementFromPoint: (x: number, y: number) => {
        const hit = [...allNodesScenario1, slider].find((node) => {
          const r = (node.getBoundingClientRect as () => { left: number; right: number; top: number; bottom: number })();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (hit && !hit.__occluded) return hit;
        return overlayCoverMask;
      },
    });

    const anchor1 = resolveFullscreenControlsAnchor(ids);
    expect(anchor1).not.toBeNull();
    expect(anchor1?.confident).toBe(true);
    expect(anchor1?.rect.left).toBe(756);
    expect(anchor1?.rect.right).toBe(1234);

    // 2. 同行水平间距拆分：同 Y 左右两侧出现干扰图标时不破坏真 5 键播控行
    const leftDisturb = makeElement('button', { left: 60, top: 1018, width: 32, height: 32 });
    const rightDisturb = makeElement('button', { left: 1800, top: 1018, width: 32, height: 32 });
    const allNodesScenario2 = [leftDisturb, ...realRow, rightDisturb];
    vi.stubGlobal('document', {
      body: { tagName: 'BODY' },
      documentElement: { tagName: 'HTML' },
      querySelector: () => null,
      querySelectorAll: (sel: string) => {
        if (sel.includes('semi-slider')) return [slider];
        if (sel.includes('button')) return allNodesScenario2;
        return [];
      },
      elementFromPoint: (x: number, y: number) =>
        [...allNodesScenario2, slider].find((node) => {
          const r = (node.getBoundingClientRect as () => { left: number; right: number; top: number; bottom: number })();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        }) ?? overlayCoverMask,
    });

    const anchor2 = resolveFullscreenControlsAnchor(ids);
    expect(anchor2).not.toBeNull();
    expect(anchor2?.confident).toBe(true);
    expect(anchor2?.rect.left).toBe(756);
    expect(anchor2?.rect.right).toBe(1234);

    // 3. 无标准 slider 时通过专辑封面列中心对齐选中正下方 5 键行，忽略左下角未遮挡干扰行
    const coverImg = makeElement('img', { left: 756, top: 356, width: 478, height: 488 });
    const visibleBottomDisturb = [368, 424, 480, 536, 592].map((left) =>
      makeElement('button', { left, top: 1300, width: 32, height: 32 }),
    );
    const allNodesScenario3 = [...visibleBottomDisturb, ...realRow];
    vi.stubGlobal('document', {
      body: { tagName: 'BODY' },
      documentElement: { tagName: 'HTML' },
      querySelector: () => null,
      querySelectorAll: (sel: string) => {
        if (sel.includes('semi-slider')) return [];
        if (sel === 'img') return [coverImg];
        if (sel.includes('button')) return allNodesScenario3;
        return [];
      },
      elementFromPoint: (x: number, y: number) =>
        [...allNodesScenario3, coverImg].find((node) => {
          const r = (node.getBoundingClientRect as () => { left: number; right: number; top: number; bottom: number })();
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        }) ?? overlayCoverMask,
    });

    const anchor3 = resolveFullscreenControlsAnchor(ids);
    expect(anchor3).not.toBeNull();
    expect(anchor3?.confident).toBe(true);
    expect(anchor3?.rect.left).toBe(756);
    expect(anchor3?.rect.right).toBe(1234);
  });
});
