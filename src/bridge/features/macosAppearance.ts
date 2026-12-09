import MACOS_CSS from '../macos.css';

const CHROME_STYLE_ID = 'fn-music-chrome-css';
const STYLE_ELEMENT_ID = 'fn-music-macos-css';
const DRAG_STRIP_ID = 'fn-music-drag-strip-top';
const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, option, label, [role="button"], [role="link"], [contenteditable="true"], .no-drag';

// 无边框 hiddenInset 窗口必需的常驻基础样式：确保顶栏 38px 始终可拖拽、红绿灯与右上角注入工具条不与页面按钮重叠
const BASE_CHROME_CSS = `
:root {
  --fn-titlebar-height: 38px;
}
#root > div {
  padding-top: var(--fn-titlebar-height) !important;
  box-sizing: border-box !important;
}
#${DRAG_STRIP_ID} {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: var(--fn-titlebar-height);
  z-index: 2147483640;
  background: transparent;
  border: none;
  -webkit-app-region: drag;
  pointer-events: auto;
}
[data-now-playing-corner-control='top-left'],
[data-now-playing-corner-control='top-right'] {
  margin-top: var(--fn-titlebar-height) !important;
  -webkit-app-region: no-drag !important;
}
`;

/**
 * macOS 沉浸式外观控制器：
 * - 常驻注入 38px 顶部安全区、透明拖拽条与顶栏双击最大化（不受外观开关关闭影响）
 * - 按配置动态开关可选 macOS 视觉美化样式（滚动条与回弹）
 */
export class MacosAppearanceController {
  private enabled: boolean;
  private observer: MutationObserver | null = null;
  private observedHead: HTMLHeadElement | null = null;
  private observedBody: HTMLElement | null = null;

  constructor(
    initialEnabled: boolean,
    private readonly onToggleMaximize?: () => void,
  ) {
    this.enabled = Boolean(initialEnabled);
  }

  install(): void {
    if (typeof document === 'undefined') return;
    const mount = () => {
      this.ensureBaseChrome();
      this.apply(this.enabled);
      this.observeDirectContainers();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mount, { once: true });
    } else {
      mount();
    }

    if (typeof MutationObserver === 'function' && document.documentElement) {
      // 仅监听 html / head / body 直接子节点变动（禁止 subtree: true，避免 React SPA 高频渲染触发回调风暴）
      this.observer = new MutationObserver(() => {
        this.observeDirectContainers();
        if (
          (document.body && !document.getElementById(DRAG_STRIP_ID)) ||
          (document.head && !document.getElementById(CHROME_STYLE_ID))
        ) {
          this.ensureBaseChrome();
        }
        if (this.enabled && document.head && !document.getElementById(STYLE_ELEMENT_ID)) {
          this.apply(true);
        }
      });
      this.observer.observe(document.documentElement, { childList: true });
      this.observeDirectContainers();
    }

    document.addEventListener('dblclick', (event) => {
      if (event.clientY > 38) return;
      const target = event.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) {
        return;
      }
      this.onToggleMaximize?.();
    });
  }

  apply(enabled: boolean): void {
    this.enabled = Boolean(enabled);
    if (typeof document === 'undefined') return;

    this.ensureBaseChrome();

    const existingStyle = document.getElementById(STYLE_ELEMENT_ID);
    if (this.enabled) {
      if (!existingStyle && document.head) {
        const style = document.createElement('style');
        style.id = STYLE_ELEMENT_ID;
        style.textContent = MACOS_CSS;
        document.head.appendChild(style);
      }
    } else if (existingStyle) {
      existingStyle.remove();
    }
  }

  private observeDirectContainers(): void {
    if (!this.observer) return;
    if (document.head && this.observedHead !== document.head) {
      this.observedHead = document.head;
      this.observer.observe(document.head, { childList: true });
    }
    if (document.body && this.observedBody !== document.body) {
      this.observedBody = document.body;
      this.observer.observe(document.body, { childList: true });
    }
  }

  private ensureBaseChrome(): void {
    if (typeof document === 'undefined') return;
    if (document.head && !document.getElementById(CHROME_STYLE_ID)) {
      const style = document.createElement('style');
      style.id = CHROME_STYLE_ID;
      style.textContent = BASE_CHROME_CSS;
      document.head.appendChild(style);
    }
    if (document.body && !document.getElementById(DRAG_STRIP_ID)) {
      const div = document.createElement('div');
      div.id = DRAG_STRIP_ID;
      document.body.appendChild(div);
    }
  }
}
