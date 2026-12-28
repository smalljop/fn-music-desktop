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
:root:fullscreen,
:root:has(:fullscreen) {
  --fn-titlebar-height: 0px;
}
:root:fullscreen #${DRAG_STRIP_ID},
:root:has(:fullscreen) #${DRAG_STRIP_ID} {
  display: none !important;
}
`;

/**
 * macOS 沉浸式外观控制器：
 * - 常驻注入 38px 顶部安全区、透明拖拽条与顶栏双击最大化（不受外观开关关闭影响）
 * - 按配置动态开关可选 macOS 视觉美化样式（滚动条与回弹）
 */
export class MacosAppearanceController {
  private enabled: boolean;
  private installed = false;
  private externalHidden = false;
  private observer: MutationObserver | null = null;
  private observedHead: HTMLHeadElement | null = null;
  private observedBody: HTMLElement | null = null;
  private dblClickListenerAttached = false;
  private readonly handleDomContentLoaded = () => {
    if (!this.installed) return;
    this.ensureBaseChrome();
    this.apply(this.enabled);
    if (!this.externalHidden) {
      this.attachObserver();
    }
  };
  private readonly handleDocumentDblClick = (event: MouseEvent) => {
    if (event.clientY > 38) return;
    const target = event.target as HTMLElement | null;
    if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) {
      return;
    }
    this.onToggleMaximize?.();
  };

  constructor(
    initialEnabled: boolean,
    private readonly onToggleMaximize?: () => void,
  ) {
    this.enabled = Boolean(initialEnabled);
  }

  install(): void {
    if (this.installed || typeof document === 'undefined') return;
    this.installed = true;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', this.handleDomContentLoaded, { once: true });
    } else {
      this.handleDomContentLoaded();
    }

    if (!this.externalHidden) {
      this.attachObserver();
    }

    if (!this.dblClickListenerAttached && typeof document.addEventListener === 'function') {
      this.dblClickListenerAttached = true;
      document.addEventListener('dblclick', this.handleDocumentDblClick);
    }
  }

  /** 主窗口隐藏时断开直接容器观察者，恢复可见后重新挂载并补齐基础样式/拖拽条 */
  setExternalHidden(hidden: boolean): void {
    const next = Boolean(hidden);
    if (this.externalHidden === next) return;
    this.externalHidden = next;
    if (!this.installed || typeof document === 'undefined') return;
    if (next) {
      this.detachObserver();
    } else {
      this.ensureBaseChrome();
      this.apply(this.enabled);
      this.attachObserver();
    }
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

  dispose(): void {
    this.installed = false;
    this.detachObserver();
    this.observer = null;
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('DOMContentLoaded', this.handleDomContentLoaded);
      if (this.dblClickListenerAttached) {
        document.removeEventListener('dblclick', this.handleDocumentDblClick);
        this.dblClickListenerAttached = false;
      }
    }
  }

  private attachObserver(): void {
    if (typeof MutationObserver !== 'function' || !document.documentElement) return;
    if (!this.observer) {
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
    }
    this.observer.observe(document.documentElement, { childList: true });
    this.observeDirectContainers();
  }

  private detachObserver(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observedHead = null;
      this.observedBody = null;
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
