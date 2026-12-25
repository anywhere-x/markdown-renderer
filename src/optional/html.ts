import type { ComponentFactory, ComponentHandle } from '../types/component';
import { downloadByBase64, withTimestamp } from '../utils/file';
import { observeTheme, readTheme, type ThemeSnapshot } from '../ui/theme';
import { measureHtmlHeight } from './html-height';
// 截图库源码以字符串形式注入沙箱：沙箱是 opaque origin，父页面无法代跑
import domToImageScript from './dom-to-image.txt?raw';

export interface HtmlComponentOptions {
  /** 沙箱内是否允许脚本执行，缺省 true（仍隔离在 opaque origin，不含 allow-same-origin） */
  allowScripts?: boolean;
  /** 高度上限，缺省 10000px */
  maxHeight?: number;
  /** 文档基础样式注入（如字体/颜色），缺省透明背景、无外边距，仅隐藏视口滚动条 */
  documentStyle?: string;
  /** 预览态下载的图片背景色；缺省使用当前主题表面色 */
  screenshotBackground?: string;
  /** 下载文件名，缺省按语言名 */
  fileName?: string;
}

/**
 * 沙箱内桥接脚本：
 * 1. 上报内容高度驱动 iframe 自适应；
 * 2. 响应截图请求，调用注入的 dom-to-image 在沙箱内部生成 PNG 回传。
 *
 * 高度按可见内容的布局边界计算，遵守内部裁剪，不将隐藏下拉菜单的
 * scrollHeight 当成页面高度。内容展开、收起和异步加载均重新测量。
 */
const BRIDGE_SCRIPT = `<script>
(function () {
  var measureHeight = ${measureHtmlHeight.toString()};
  var post = function (msg) { try { parent.postMessage(msg, '*'); } catch (e) {} };
  var lastHeight = -1;
  var heightTimer = null;
  var reportHeight = function () {
    heightTimer = null;
    var h = measureHeight(document);
    if (h !== lastHeight) {
      lastHeight = h;
      post({ type: 'md-html-height', height: h });
    }
  };
  var scheduleHeight = function () {
    // Sandboxed iframe RAF pauses when offscreen; measurements must still reach
    // the host so later content does not retain the wrong layout height.
    if (heightTimer === null) heightTimer = setTimeout(reportHeight, 0);
  };
  reportHeight();
  var ro;
  if (window.ResizeObserver) {
    ro = new ResizeObserver(scheduleHeight);
    var observe = function (root) {
      if (root.nodeType !== 1) return;
      ro.observe(root);
      root.querySelectorAll('*').forEach(function (el) { ro.observe(el); });
    };
    if (document.body) observe(document.body);
  }
  // Out-of-flow panels can change without resizing body. Observe their content
  // and attributes as well, then coalesce all events into one measurement.
  var mo = new MutationObserver(function (records) {
    if (ro) records.forEach(function (record) {
      record.removedNodes.forEach(function (node) {
        if (node.nodeType !== 1) return;
        ro.unobserve(node);
        node.querySelectorAll('*').forEach(function (el) { ro.unobserve(el); });
      });
      record.addedNodes.forEach(function (node) { observe(node); });
    });
    scheduleHeight();
  });
  mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  document.addEventListener('load', scheduleHeight, true);
  document.addEventListener('transitionend', scheduleHeight, true);
  document.addEventListener('animationend', scheduleHeight, true);
  // :hover, :focus-within and :checked can reveal out-of-flow content without
  // changing attributes or dimensions, so include the matching interaction events.
  ['pointerover', 'pointerout', 'focusin', 'focusout', 'input', 'change'].forEach(function (type) {
    document.addEventListener(type, scheduleHeight, true);
  });
  if (document.fonts) document.fonts.addEventListener('loadingdone', scheduleHeight);
  var lastWidth = innerWidth;
  window.addEventListener('resize', function () {
    // The parent applying our height must not start another viewport-height loop.
    if (innerWidth !== lastWidth) { lastWidth = innerWidth; scheduleHeight(); }
  });
  window.addEventListener('message', function (e) {
    var msg = e.data || {};
    if (e.source !== parent) return;
    if (msg.type === 'md-html-theme' && typeof msg.css === 'string') {
      var themeStyle = document.getElementById('md-html-theme-style');
      if (themeStyle) themeStyle.textContent = msg.css;
      scheduleHeight();
    }
    if (msg.type === 'md-html-height-request') scheduleHeight();
    if (msg.type === 'md-html-screenshot') {
      if (window.domtoimage && document.body) {
        window.domtoimage
          .toPng(document.body, {
            quality: 1,
            width: document.body.scrollWidth,
            height: document.body.scrollHeight,
            bgcolor: msg.bg || 'transparent'
          })
          .then(function (data) {
            post({ type: 'md-html-screenshot-result', ok: true, data: data });
          })
          .catch(function () {
            post({ type: 'md-html-screenshot-result', ok: false });
          });
      } else {
        post({ type: 'md-html-screenshot-result', ok: false });
      }
    }
  });
})();
</` + `script>`;

const DEFAULT_DOC_STYLE = `
  html, body { margin: 0; padding: 0; background: transparent; }
  /* 隐藏视口滚动条，不替内容设置 overflow 或破坏其裁剪/下拉行为。 */
  html { scrollbar-width: none; }
  html::-webkit-scrollbar { display: none; }
  body { font-family: inherit; font-size: inherit; color: inherit; }
`;

function themeDocumentStyle(theme: ThemeSnapshot): string {
  const escape = (value: string) => value.replace(/</g, '\\3c ');
  const tokens = Object.entries(theme.variables)
    .filter(([name]) => /^--md-[a-z0-9-]+$/i.test(name))
    .map(([name, value]) => `${name}:${escape(value)};`).join('');
  return `:where(:root){${tokens}color-scheme:${theme.mode};color:var(--md-color-text, ${theme.colors.text});}`;
}

/**
 * HTML 可选组件：````html` 围栏按真实 HTML 渲染（sandbox iframe，opaque origin）。
 *
 * 视觉：无边框、无背景、无圆角——HTML 内容就像直接长在文档里，不出现"渲染框"；
 *       高度随内容自适应（含内容自身切换，如内部 tab）。
 * 安全：只放开 allow-scripts，绝不再加 allow-same-origin（否则沙箱可被自行移除）。
 * 下载：预览态下载 PNG（沙箱内 dom-to-image 截图），源码态由卡片处理。
 */
export function createHtmlComponent(opts: HtmlComponentOptions = {}): ComponentFactory {
  const allowScripts = opts.allowScripts !== false;
  const maxHeight = opts.maxHeight ?? 10000;
  const SCREENSHOT_TIMEOUT = 15000;

  return {
    mode: 'codeAndPreview',
    awaitComplete: true,
    chrome: 'immersive',
    mount(target, code, ctx): ComponentHandle {
      let destroyed = false;
      let iframe: HTMLIFrameElement | null = null;
      let themeCss = themeDocumentStyle(readTheme(target));

      // 取消预览区的固定最小高度/居中：HTML 内容按自身文档高度自然伸展
      const wrap = target.closest('.md-code-content-wrap');
      wrap?.classList.add('is-html-content');

      const onMessage = (e: MessageEvent) => {
        if (destroyed || !iframe || e.source !== iframe.contentWindow) return;
        const msg = e.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'md-html-height' && typeof msg.height === 'number' && Number.isFinite(msg.height) && !ctx.fullscreen) {
          iframe.style.height = Math.max(0, Math.min(msg.height, maxHeight)) + 'px';
        }
      };
      window.addEventListener('message', onMessage);

      iframe = document.createElement('iframe');
      iframe.className = 'md-html-frame';
      iframe.setAttribute('sandbox', allowScripts ? 'allow-scripts' : '');
      iframe.setAttribute('title', '');
      if (ctx.fullscreen) {
        iframe.style.height = '100%';
      } else {
        iframe.style.minHeight = '60px';
      }

      const docStyle = `<style>${opts.documentStyle || DEFAULT_DOC_STYLE}</style>`;
      const sourceDocument = () => `<style id="md-html-theme-style">${themeCss}</style>` + docStyle + code.text + domToImageScript + BRIDGE_SCRIPT;
      // 内容 + 截图库 + 桥接脚本整体写入 srcdoc：
      // 沙箱 iframe 的 contentDocument 跨源不可访问，doc.write / 父页面执行都不行
      iframe.srcdoc = sourceDocument();

      target.appendChild(iframe);
      const sendTheme = () => iframe?.contentWindow?.postMessage({ type: 'md-html-theme', css: themeCss }, '*');
      iframe.addEventListener('load', sendTheme);
      const stopTheme = observeTheme(target, theme => {
        const css = themeDocumentStyle(theme);
        if (css === themeCss || !iframe || destroyed) return;
        themeCss = css;
        if (allowScripts) sendTheme();
        else iframe.srcdoc = sourceDocument();
      });

      return {
        resize: () => {
          iframe?.contentWindow?.postMessage({ type: 'md-html-height-request' }, '*');
        },
        destroy: () => {
          destroyed = true;
          stopTheme();
          window.removeEventListener('message', onMessage);
          iframe?.removeEventListener('load', sendTheme);
          iframe?.remove();
          iframe = null;
          wrap?.classList.remove('is-html-content');
        },
        // 预览态下载 = 截图 PNG（沙箱内实现），失败静默（产品侧可回退源码）
        download: () => {
          if (!iframe || destroyed) return;
          const win = iframe.contentWindow;
          if (!win) return;

          const onResult = (e: MessageEvent) => {
            if (!iframe || e.source !== iframe.contentWindow) return;
            const msg = e.data;
            if (!msg || msg.type !== 'md-html-screenshot-result') return;
            window.removeEventListener('message', onResult);
            // 仅接受 data:image/ base64，防止沙箱内容借下载通道注入任意 URL
            if (msg.ok && typeof msg.data === 'string' && msg.data.startsWith('data:image/')) {
              const name = opts.fileName || withTimestamp(`${code.lang || 'page'}.png`);
              downloadByBase64(name, msg.data);
            }
          };
          window.addEventListener('message', onResult);
          setTimeout(() => window.removeEventListener('message', onResult), SCREENSHOT_TIMEOUT);

          const bg = opts.screenshotBackground || readTheme(target).colors.surface;
          win.postMessage({ type: 'md-html-screenshot', bg }, '*');
        },
      };
    },
  };
}
