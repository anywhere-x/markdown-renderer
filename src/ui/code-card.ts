import { create } from '../utils/dom';
import { htmlEscape } from '../security/escape';
import { copyText, downloadFile, withTimestamp } from '../utils/file';
import { renderCode } from '../builtin/render-code';
import { openDialog } from './dialog';
import {
  buildFenceHeader,
  bindCopyButton,
  bindWrapButton,
  createIconButton,
  resolveIcons,
  resolveLabels,
} from './chrome';
import type { CodeCardOptions, ChromeLabels, IconSet, HLJSLike } from '../types/options';
import type { CodeBlockInfo, ComponentHandle, RenderContext } from '../types/component';
import type Renderer from '../core/Renderer';

/**
 * 缺省代码块卡片工厂（Code And Preview 组装器）。
 *
 * - mode 'code'：纯代码卡片（header + 高亮代码 + 图标按钮）；
 * - mode 'preview'：纯预览（组件挂载，失败降级纯代码）；
 * - mode 'codeAndPreview'：tab 切换（预览/代码），预览区调 component.mount()，
 *   代码区复用 renderCode()。
 *
 * 零文案：按钮全部图标化，aria-label 缺省英文小写标识，可经 options.codeCard 覆盖。
 */
export function createCodeBlockCard(
  target: HTMLElement,
  block: CodeBlockInfo,
  ctx: RenderContext,
  opts: CodeCardOptions = {}
): ComponentHandle | void {
  const { code, component } = block;
  // 全局 labels / icons 作为底，codeCard 里的局部配置覆盖其上
  const icons: IconSet = { ...ctx.icons, ...(opts.icons || {}) };
  const labels: ChromeLabels = { ...ctx.labels, ...(opts.labels || {}) };
  const mode = component ? (component.mode ?? 'preview') : 'code';

  // 沉浸式外壳：无卡片表面/标题栏，仅 hover 出「更多」（源码/全屏/下载）
  if (component?.chrome === 'immersive') {
    return buildImmersiveCard(target, block, ctx, { icons, labels, opts });
  }

  target.classList.add('md-code-card');

  if (mode === 'codeAndPreview' && component) {
    return new CodeAndPreviewCard(target, block, ctx, { icons, labels, opts }).handle();
  }
  if (mode === 'preview' && component) {
    return buildPreviewOnly(target, block, ctx, { icons, labels, opts });
  }
  return buildCodeOnly(target, block, ctx, { icons, labels, opts });
}

interface CardChrome {
  icons: ReturnType<typeof resolveIcons>;
  labels: ReturnType<typeof resolveLabels>;
  opts: CodeCardOptions;
}

/** 纯代码卡片：header + 高亮代码 + 图标按钮 */
function buildCodeOnly(target: HTMLElement, block: CodeBlockInfo, ctx: RenderContext, chrome: CardChrome): ComponentHandle | void {
  const { icons, labels, opts } = chrome;
  const { code } = block;
  const { actions } = buildFenceHeader(target, code.lang, icons, opts.title);

  if (opts.wrapToggle !== false) {
    actions.appendChild(bindWrapButton(target, icons, labels));
  }
  if (opts.copyButton !== false) {
    const copyBtn = createIconButton(labels.copy, icons.copy, 'md-code-header-btn');
    bindCopyButton(copyBtn, () => code.text, copyText, labels);
    actions.appendChild(copyBtn);
  }
  if (opts.downloadButton !== false) {
    actions.appendChild(buildDownloadButton(block, chrome));
  }

  renderCode(target, code.text, code.lang, {
    highlightjs: ctx.renderer.highlighter,
    maxHeight: opts.maxHeight,
    languageAliases: ctx.renderer.options.languageAliases,
  });
}

/** 纯预览卡片：组件挂载，失败降级纯代码（含异步 mount 失败） */
function buildPreviewOnly(target: HTMLElement, block: CodeBlockInfo, ctx: RenderContext, chrome: CardChrome): ComponentHandle | void {
  target.classList.add('md-code-card--preview');
  const container = create('div', '', target);
  try {
    const result = block.component!.mount(container, block.code, ctx);
    if (result && typeof (result as Promise<ComponentHandle | void>).then === 'function') {
      // 异步 mount：失败时降级为纯代码
      (result as Promise<ComponentHandle | void>).catch(e => {
        ctx.renderer.options.onComponentError?.(e, block.code);
        container.remove();
        target.classList.remove('md-code-card--preview');
        buildCodeOnly(target, { ...block, component: null }, ctx, chrome);
      });
    }
    return result as ComponentHandle | void;
  } catch (e) {
    ctx.renderer.options.onComponentError?.(e, block.code);
    // 依赖缺失或渲染失败，降级为纯代码块（避免二次实例化再抛错）
    container.remove();
    target.classList.remove('md-code-card--preview');
    return buildCodeOnly(target, { ...block, component: null }, ctx, chrome);
  }
}

/**
 * 下载按钮。
 *
 * 预览态优先使用组件的导出能力（ECharts / Mermaid 导出 PNG、HTML 截图），
 * 只有拿不到组件句柄（纯代码视图、组件尚未挂载完成）时才回退下载源码文本。
 * 句柄通过 getHandle 实时读取：切到代码态会销毁组件、句柄失效，正好自动回退。
 */
function buildDownloadButton(
  block: CodeBlockInfo,
  chrome: CardChrome,
  getHandle?: () => ComponentHandle | void
): HTMLButtonElement {
  const { icons, labels, opts } = chrome;
  const { code } = block;
  const btn = createIconButton(labels.download, icons.download, 'md-code-header-btn');
  btn.addEventListener('click', () => {
    const handle = getHandle?.();
    if (handle?.download) {
      handle.download();
      return;
    }
    const name = opts.fileName
      ? opts.fileName(code)
      : withTimestamp(`${code.lang || 'txt'}.txt`);
    const content = opts.fileContent
      ? opts.fileContent(code)
      : { data: code.text, type: 'text/plain' };
    downloadFile(name, content.data, { type: content.type });
  });
  return btn;
}

/**
 * Code And Preview 卡片：分段控件切换预览/代码。
 * 切 tab 时销毁当前视图再构建目标视图（不并存），组件生命周期由 destroy 统一回收。
 */
class CodeAndPreviewCard {
  private _target: HTMLElement;
  private _block: CodeBlockInfo;
  private _ctx: RenderContext;
  private _chrome: CardChrome;
  private _componentHandle: ComponentHandle | void = undefined;
  /** 异步 mount 竞态防护：每次切换递增，过期的 mount 结果作废并回收 */
  private _mountEpoch = 0;
  private _currentTab: 'preview' | 'code' = 'preview';
  private _wrapBtn: HTMLButtonElement | null = null;
  private _copyBtn: HTMLButtonElement | null = null;
  private _fullscreenBtn: HTMLButtonElement | null = null;
  private _contentWrap: HTMLElement;
  private _previewBtn: HTMLButtonElement;
  private _codeBtn: HTMLButtonElement;

  constructor(target: HTMLElement, block: CodeBlockInfo, ctx: RenderContext, chrome: CardChrome) {
    this._target = target;
    this._block = block;
    this._ctx = ctx;
    this._chrome = chrome;

    const { icons, labels, opts } = chrome;
    const { actions } = buildFenceHeader(target, block.code.lang, icons, opts.title);

    // tab 组：分段控件（segmented control）——胶囊底 + 滑动指示块 + 双图标（预览=图像，代码=文字）
    const tabGroup = create('div', 'md-code-seg', null);
    tabGroup.setAttribute('role', 'tablist');
    create('span', 'md-code-seg-thumb', tabGroup);
    this._previewBtn = createIconButton(labels.preview, icons.preview, 'md-code-tab md-code-tab--active');
    this._previewBtn.setAttribute('role', 'tab');
    this._codeBtn = createIconButton(labels.code, icons.text, 'md-code-tab');
    this._codeBtn.setAttribute('role', 'tab');
    tabGroup.appendChild(this._previewBtn);
    tabGroup.appendChild(this._codeBtn);
    headerInsertTabs(actions, tabGroup);

    if (opts.wrapToggle !== false) {
      this._wrapBtn = bindWrapButton(target, icons, labels);
      actions.appendChild(this._wrapBtn);
    }
    if (opts.copyButton !== false) {
      this._copyBtn = createIconButton(labels.copy, icons.copy, 'md-code-header-btn');
      bindCopyButton(this._copyBtn, () => block.code.text, copyText, labels);
      actions.appendChild(this._copyBtn);
    }
    if (opts.downloadButton !== false) {
      // 实时读取当前组件句柄：预览态导出图片，代码态自动回退源码
      actions.appendChild(buildDownloadButton(block, chrome, () => this._componentHandle));
    }
    if (opts.fullscreenButton !== false && block.component) {
      this._fullscreenBtn = buildFullscreenButton(target, block, ctx, chrome);
      actions.appendChild(this._fullscreenBtn);
    }

    this._contentWrap = create('div', 'md-code-content-wrap is-preview', target);

    this._previewBtn.addEventListener('click', () => this._switchTo('preview'));
    this._codeBtn.addEventListener('click', () => this._switchTo('code'));

    // 初始即预览态：按钮显隐必须同步一次，否则要等第一次切 tab 才生效
    this._syncChrome('preview');
    this._showPreview();
  }

  handle(): ComponentHandle | void {
    return {
      resize: () => this._componentHandle?.resize?.(),
      destroy: () => {
        this._mountEpoch++;
        this._releaseComponent();
      },
      download: () => {
        const h = this._componentHandle;
        if (h?.download) h.download();
      },
    };
  }

  /**
   * 同步头部按钮可见性：
   * - 换行 / 复制作用于代码文本 → 仅代码态可见；
   * - 全屏作用于组件预览 → 仅预览态可见。
   */
  private _syncChrome(tab: 'preview' | 'code'): void {
    if (this._wrapBtn) this._wrapBtn.hidden = tab !== 'code';
    if (this._copyBtn) this._copyBtn.hidden = tab !== 'code';
    if (this._fullscreenBtn) this._fullscreenBtn.hidden = tab !== 'preview';
  }

  private _switchTo(tab: 'preview' | 'code'): void {
    if (this._currentTab === tab) return;
    this._currentTab = tab;
    this._mountEpoch++; // 使进行中的异步 mount 过期
    this._previewBtn.classList.toggle('md-code-tab--active', tab === 'preview');
    this._codeBtn.classList.toggle('md-code-tab--active', tab === 'code');
    this._contentWrap.classList.toggle('is-preview', tab === 'preview');
    const seg = this._previewBtn.closest('.md-code-seg');
    seg?.classList.toggle('is-code', tab === 'code');

    this._syncChrome(tab);

    if (tab === 'preview') this._showPreview();
    else this._showCode();
  }

  private _showPreview(): void {
    this._releaseComponent();
    const box = this._resetBox();
    const epoch = ++this._mountEpoch;
    const isStale = () => epoch !== this._mountEpoch;
    try {
      const result = this._block.component!.mount(box, this._block.code, this._ctx);
      if (result && typeof (result as Promise<ComponentHandle | void>).then === 'function') {
        (result as Promise<ComponentHandle | void>)
          .then(h => {
            if (isStale()) {
              // 已过期（切走/销毁）：立即回收，避免泄漏
              h?.destroy?.();
              return;
            }
            this._componentHandle = h || undefined;
          })
          .catch(e => {
            if (isStale()) return;
            this._ctx.renderer.options.onComponentError?.(e, this._block.code);
            this._degradeToCodeOnly();
          });
      } else {
        this._componentHandle = result as ComponentHandle | void;
      }
    } catch (e) {
      this._ctx.renderer.options.onComponentError?.(e, this._block.code);
      // 降级为纯代码视图
      this._degradeToCodeOnly();
    }
  }

  private _showCode(): void {
    this._releaseComponent();
    const box = this._resetBox();
    renderCode(box, this._block.code.text, this._block.code.lang, {
      highlightjs: this._ctx.renderer.highlighter,
      maxHeight: this._chrome.opts.maxHeight,
      languageAliases: this._ctx.renderer.options.languageAliases,
    });
  }

  private _resetBox(): HTMLElement {
    const box = this._contentWrap.querySelector(':scope > div') as HTMLElement || create('div', '', this._contentWrap);
    box.innerHTML = '';
    box.removeAttribute('class');
    box.removeAttribute('style');
    return box;
  }

  private _releaseComponent(): void {
    if (this._componentHandle) {
      try { this._componentHandle.destroy?.(); } catch (e) { /* ignore */ }
      this._componentHandle = undefined;
    }
  }

  /** 降级为纯代码块视图：清空已构建内容，重建为只含源码高亮的普通代码块 */
  private _degradeToCodeOnly(): void {
    this._mountEpoch++;
    this._releaseComponent();
    this._target.innerHTML = '';
    buildCodeOnly(this._target, { ...this._block, component: null }, this._ctx, this._chrome);
  }
}

function headerInsertTabs(actions: HTMLElement, tabGroup: HTMLElement): void {
  actions.parentElement?.insertBefore(tabGroup, actions);
}

/**
 * 沉浸式卡片：内容直接融入文档（默认零 UI）。
 *
 * - 默认只有内容本身（无卡片表面、无标题栏、无按钮）；
 * - 右上角 hover 时展开整个操作面板：从右向左横向铺开（宽度动效），
 *   面板内含 Tab（预览/源码切换）+ 全屏 + 下载，最右侧是「更多」作为锚点；
 * - 切换 Tab 时两个视图各自独立 DOM，高度随内容自然变化。
 */
function buildImmersiveCard(target: HTMLElement, block: CodeBlockInfo, ctx: RenderContext, chrome: CardChrome): ComponentHandle | void {
  const { icons, labels, opts } = chrome;
  const { code, component } = block;
  const mode = component?.mode ?? 'preview';

  target.classList.add('md-code-card', 'md-code-card--immersive');

  let destroyed = false;
  let popupHandle: ComponentHandle | void = undefined;
  let popupRo: ResizeObserver | null = null;

  // ==== 视图区：预览 / 源码各自独立 DOM，切换只切显隐（高度随内容变化） ====
  const viewWrap = create('div', 'md-immersive-view', target);
  const previewPane = create('div', 'md-immersive-pane', viewWrap);
  const codePane = create('div', 'md-immersive-pane', viewWrap);
  codePane.hidden = true;
  let codeRendered = false;
  let currentTab: 'preview' | 'code' = 'preview';

  const showTab = (tab: 'preview' | 'code') => {
    if (currentTab === tab) return;
    currentTab = tab;
    if (tab === 'code' && !codeRendered) {
      renderCode(codePane, code.text, code.lang, {
        highlightjs: ctx.renderer.highlighter,
        languageAliases: ctx.renderer.options.languageAliases,
      });
      codeRendered = true;
    }
    previewPane.hidden = tab !== 'preview';
    codePane.hidden = tab !== 'code';
    previewBtn?.classList.toggle('md-code-tab--active', tab === 'preview');
    codeBtn?.classList.toggle('md-code-tab--active', tab === 'code');
    // 分段控件指示块跟随切换
    segEl?.classList.toggle('is-code', tab === 'code');
    // 高度已变，通知外部重新测量
    ctx.renderer.emit('contentUpdate');
  };

  // ==== 悬浮操作条：单一胶囊整体，hover 从右向左铺开 ====
  const bar = create('div', 'md-immersive-bar', target);
  // tray 是唯一容器：背景/圆角/阴影都在它身上，展开与收起始终是一个整体
  const tray = create('div', 'md-immersive-tray', bar);

  let segEl: HTMLElement | null = null;
  let previewBtn: HTMLButtonElement | null = null;
  let codeBtn: HTMLButtonElement | null = null;

  if (mode === 'codeAndPreview') {
    const seg = create('div', 'md-code-seg', tray);
    segEl = seg;
    seg.setAttribute('role', 'tablist');
    create('span', 'md-code-seg-thumb', seg);
    previewBtn = createIconButton(labels.preview, icons.preview, 'md-code-tab md-code-tab--active');
    previewBtn.setAttribute('role', 'tab');
    codeBtn = createIconButton(labels.code, icons.text, 'md-code-tab');
    codeBtn.setAttribute('role', 'tab');
    seg.appendChild(previewBtn);
    seg.appendChild(codeBtn);

    previewBtn.addEventListener('click', () => showTab('preview'));
    codeBtn.addEventListener('click', () => showTab('code'));

    // 与操作按钮之间的分隔
    create('span', 'md-immersive-sep', tray);
  }

  const fullscreenBtn = createIconButton(labels.fullscreen, icons.fullscreen, 'md-immersive-btn');
  fullscreenBtn.addEventListener('click', () => openFullscreen());
  tray.appendChild(fullscreenBtn);

  const downloadBtn = createIconButton(labels.download, icons.download, 'md-immersive-btn');
  downloadBtn.addEventListener('click', () => {
    // 预览态优先走组件自身的导出（如 HTML 截图 PNG）；无该能力时回退源码
    if (handleRef.value?.download) {
      handleRef.value.download();
      return;
    }
    const name = opts.fileName ? opts.fileName(code) : withTimestamp(`${code.lang || 'txt'}.txt`);
    downloadFile(name, code.text, { type: 'text/plain' });
  });
  tray.appendChild(downloadBtn);

  // 锚点按钮：同一个胶囊内最右侧，hover 卡片即展开左侧内容
  const moreBtn = createIconButton(labels.more, icons.more, 'md-immersive-btn md-immersive-btn--more');
  moreBtn.tabIndex = 0;
  moreBtn.setAttribute('aria-expanded', 'false');
  tray.appendChild(moreBtn);

  const setOpen = (open: boolean) => {
    bar.classList.toggle('is-open', open);
    moreBtn.setAttribute('aria-expanded', String(open));
  };
  // 两级：卡片 hover 只让「更多」浮现（CSS 控制）；鼠标移到「更多」上才铺开面板
  moreBtn.addEventListener('mouseenter', () => setOpen(true));
  moreBtn.addEventListener('focus', () => setOpen(true));
  // 鼠标离开整个操作条才收起，保证能从锚点移入面板继续操作
  bar.addEventListener('mouseleave', () => setOpen(false));
  bar.addEventListener('focusout', (e) => {
    if (!bar.contains((e as FocusEvent).relatedTarget as Node | null)) setOpen(false);
  });

  // ==== 全屏渲染（大屏弹窗） ====
  function openFullscreen(): void {
    const { content } = openDialog({
      themeSource: ctx.renderer.domElement,
      size: 'large',
      icons: opts.icons,
      labels: opts.labels,
      onClose: () => {
        popupHandle?.destroy?.();
        popupHandle = undefined;
        popupRo?.disconnect();
        popupRo = null;
      },
    });

    const attach = (h: ComponentHandle | void) => {
      popupHandle = h || undefined;
      if (popupHandle) {
        popupRo = new ResizeObserver(() => popupHandle?.resize?.());
        popupRo.observe(content);
      }
    };

    try {
      const result = block.component!.mount(content, code, { ...ctx, fullscreen: true });
      if (result && typeof (result as Promise<ComponentHandle | void>).then === 'function') {
        (result as Promise<ComponentHandle | void>).then(attach).catch(e => {
          ctx.renderer.options.onComponentError?.(e, code);
        });
      } else {
        attach(result as ComponentHandle | void);
      }
    } catch (e) {
      ctx.renderer.options.onComponentError?.(e, code);
    }
  }

  // ==== 挂载预览组件 ====
  const handleRef: { value: ComponentHandle | void } = { value: undefined };
  try {
    const result = component!.mount(previewPane, code, ctx);
    if (result && typeof (result as Promise<ComponentHandle | void>).then === 'function') {
      (result as Promise<ComponentHandle | void>)
        .then(h => {
          if (destroyed) { h?.destroy?.(); return; }
          handleRef.value = h || undefined;
        })
        .catch(e => {
          if (destroyed) return;
          ctx.renderer.options.onComponentError?.(e, code);
        });
    } else {
      handleRef.value = result as ComponentHandle | void;
    }
  } catch (e) {
    ctx.renderer.options.onComponentError?.(e, code);
  }

  return {
    resize(): void {
      handleRef.value?.resize?.();
    },
    destroy(): void {
      destroyed = true;
      popupHandle?.destroy?.();
      popupHandle = undefined;
      popupRo?.disconnect();
      popupRo = null;
      handleRef.value?.destroy?.();
      handleRef.value = undefined;
    },
    download(): void {
      handleRef.value?.download?.();
    },
  };
}

/**
 * 全屏按钮：纯图标弹窗（large），组件以 fullscreen 上下文重新挂载；
 * 组件挂载失败时降级为纯代码视图。零固定文案（标题缺省不渲染）。
 */
function buildFullscreenButton(target: HTMLElement, block: CodeBlockInfo, ctx: RenderContext, chrome: CardChrome): HTMLButtonElement {
  const { icons, labels, opts } = chrome;
  const btn = createIconButton(labels.fullscreen, icons.fullscreen, 'md-code-header-btn');
  btn.addEventListener('click', () => {
    const fullscreenCtx: RenderContext = { ...ctx, fullscreen: true };

    const { content, actions } = openDialog({
      themeSource: ctx.renderer.domElement,
      size: 'large',
      icons: opts.icons,
      labels: opts.labels,
      onClose: () => {
        popupHandle?.destroy?.();
        popupHandle = undefined;
        ro?.disconnect();
        ro = null;
      },
    });

    let popupHandle: ComponentHandle | void = undefined;
    let ro: ResizeObserver | null = null;

    const attachResize = () => {
      if (popupHandle) {
        ro = new ResizeObserver(() => popupHandle?.resize?.());
        ro.observe(content);
      }
    };
    const degrade = (e: unknown) => {
      ctx.renderer.options.onComponentError?.(e, block.code);
      content.innerHTML = '';
      renderCode(content, block.code.text, block.code.lang, {
        highlightjs: ctx.renderer.highlighter,
        languageAliases: ctx.renderer.options.languageAliases,
      });
    };

    try {
      const result = block.component!.mount(content, block.code, fullscreenCtx);
      if (result && typeof (result as Promise<ComponentHandle | void>).then === 'function') {
        (result as Promise<ComponentHandle | void>)
          .then(h => {
            popupHandle = h || undefined;
            attachResize();
          })
          .catch(degrade);
      } else {
        popupHandle = result as ComponentHandle | void;
        attachResize();
      }
    } catch (e) {
      degrade(e);
    }

    // 弹窗操作区：下载按钮（组件 download 或代码文本）
    const dlBtn = createIconButton(labels.download, icons.download, 'md-dialog-btn');
    dlBtn.addEventListener('click', () => {
      if (popupHandle?.download) {
        popupHandle.download();
        return;
      }
      const name = opts.fileName ? opts.fileName(block.code) : `${block.code.lang || 'txt'}.txt`;
      downloadFile(name, block.code.text, { type: 'text/plain' });
    });
    actions.appendChild(dlBtn);
  });
  return btn;
}

/** 独立代码卡片选项（不依赖 Renderer 实例，供 CodeView 这类单块展示使用） */
export interface RenderCodeCardOptions {
  /** 卡片标题；缺省显示语言名 */
  title?: string;
  /** 代码区最大高度：数字按 px，字符串原样 */
  maxHeight?: number | string;
  /** highlight.js 实例；不传则纯转义 */
  highlightjs?: HLJSLike;
  labels?: Partial<ChromeLabels>;
  icons?: Partial<IconSet>;
  /** 下载文件名；缺省 `<lang>_<yyyyMMdd_HHmmss>.txt` */
  fileName?: string;
  /** 是否显示换行切换，缺省 true */
  wrapToggle?: boolean;
  /** 是否显示复制，缺省 true */
  copyButton?: boolean;
  /** 是否显示下载，缺省 true */
  downloadButton?: boolean;
}

/**
 * 把一段代码渲染成完整卡片（标题栏 + 图标按钮 + 高亮代码），不依赖 Renderer 实例。
 *
 * 用途：文件预览、工具输入展示等"单独一块代码"的场景。
 * 与 `renderCode` 的区别是后者只产出裸高亮内容，由调用方自己决定外壳。
 */
export function renderCodeCard(
  target: HTMLElement,
  code: string,
  language: string = 'text',
  options: RenderCodeCardOptions = {}
): void {
  const icons = resolveIcons(options.icons);
  const labels = resolveLabels(options.labels);
  const lang = language || 'text';

  // 独立卡片：无外边距、无内容高度上限（由外部容器决定滚动）
  target.classList.add('md-renderer', 'md-code-standalone', 'md-code-card');

  const { actions } = buildFenceHeader(target, lang, icons, options.title);

  if (options.wrapToggle !== false) {
    actions.appendChild(bindWrapButton(target, icons, labels));
  }
  if (options.copyButton !== false) {
    const copyBtn = createIconButton(labels.copy, icons.copy, 'md-code-header-btn');
    bindCopyButton(copyBtn, () => code, copyText, labels);
    actions.appendChild(copyBtn);
  }
  if (options.downloadButton !== false) {
    const dlBtn = createIconButton(labels.download, icons.download, 'md-code-header-btn');
    dlBtn.addEventListener('click', () => {
      const name = options.fileName || withTimestamp(`${lang}.txt`);
      downloadFile(name, code, { type: 'text/plain' });
    });
    actions.appendChild(dlBtn);
  }

  renderCode(target, code, lang, {
    highlightjs: options.highlightjs,
    maxHeight: options.maxHeight,
  });
}
