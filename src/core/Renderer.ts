import Emitter from './Emitter';
import Parser from './Parser';
import StreamingController from './StreamingController';
import Registry from './Registry';
import Mounter from './Mounter';
import { create, convert } from '../utils/dom';
import { htmlEscape } from '../security/escape';
import { createSafeUrl } from '../security/url';
import { createCodeBlockCard } from '../ui/code-card';
import { resolveIcons, resolveLabels } from '../ui/chrome';
import { createDefaultHighlighter } from '../builtin/highlighter';
import type { RendererOptions, HLJSLike, ChromeLabels, IconSet } from '../types/options';
import type { ComponentFactory, CodeBlockInfo, RenderContext } from '../types/component';
import '../styles/index.css';

/**
 * Headless 流式 Markdown 渲染器。
 *
 * 框架零内置组件、零固定文案：所有组件由产品侧注册，所有 UI 由 codeBlock 工厂
 * （缺省 createCodeBlockCard，图标化 chrome）或产品侧完全自定义。
 */
export default class Renderer extends Emitter {
  options: RendererOptions;
  content: string;
  el: HTMLElement;
  registry: Registry;
  mounter: Mounter;
  parser: Parser;
  streaming: StreamingController;
  domElement: HTMLDivElement;
  completeDom: HTMLDivElement;
  tentativeDom: HTMLParagraphElement;
  /**
   * 未闭合代码块的常驻占位容器（在暂存区之后）。
   * 它不参与 tentativDom 的每帧 innerHTML 替换，因此 pending 卡片的节点与 CSS 动画
   * 可以跨帧存活 —— 流式追加时动画连续、不会每加一个字就重置。
   */
  pendingDom: HTMLDivElement;
  private _resizeObserver: ResizeObserver;
  /** link href 安全校验（按 options.allowedHrefSchemes 构建） */
  readonly safeUrl: (raw: string | null | undefined) => string | null;
  readonly htmlEscape = htmlEscape;
  /** 代码高亮器（options.highlightjs 或内置） */
  readonly highlighter: HLJSLike;
  /** 已解析的全局文案（options.labels + 缺省），下发给组件与内置 chrome */
  readonly labels: ChromeLabels;
  /** 已解析的全局图标集（options.codeCard.icons + 缺省） */
  readonly icons: IconSet;

  constructor(container: string | HTMLElement, options: RendererOptions = {}) {
    super();
    this.options = options;
    this.content = '';

    this.el = convert(container);

    this.safeUrl = createSafeUrl(options.allowedHrefSchemes);
    this.highlighter = options.highlightjs || createDefaultHighlighter();
    this.labels = resolveLabels(options.labels);
    this.icons = resolveIcons(options.codeCard?.icons);

    // 初始化子系统
    this.registry = new Registry();
    this.mounter = new Mounter(this);
    this.parser = new Parser({ renderers: options.renderers, extensions: options.extensions });
    this.streaming = new StreamingController(this, this.parser, this.mounter);

    // 注册产品侧组件
    if (options.components) {
      this.registry.registerMany(options.components);
    }

    // 创建 DOM 结构
    this.domElement = create('div', 'md-renderer', this.el) as HTMLDivElement;
    this.completeDom = create('div', '', this.domElement) as HTMLDivElement;
    this.tentativeDom = create('p', '', this.domElement) as HTMLParagraphElement;
    this.tentativeDom.style.marginTop = '0px';
    this.pendingDom = create('div', 'md-pending-host', this.domElement) as HTMLDivElement;

    // 尺寸监听
    this._resizeObserver = new ResizeObserver(() => {
      this.mounter.resizeAll();
    });
    this._resizeObserver.observe(this.domElement);

    this.emit('mount');
  }

  // ===== 内容 API =====

  setContent(content: string): void {
    this.content = content;
    this.mounter.destroyAll();
    this.completeDom.innerHTML = '';
    this.streaming.setContent(content, this.completeDom, this.tentativeDom);
    this.emit('contentUpdate');
  }

  appendContent(chunk: string): void {
    this.content += chunk;
    this.streaming.append(chunk, this.completeDom, this.tentativeDom);
    this.emit('contentUpdate');
  }

  getContent(): string {
    return this.content;
  }

  clear(): void {
    this.content = '';
    this.mounter.destroyAll();
    this.streaming.reset();
    this.completeDom.innerHTML = '';
    this.tentativeDom.innerHTML = '';
    this.pendingDom.innerHTML = '';
    this.emit('contentUpdate');
  }

  // ===== 组件注册 =====

  registerComponent(name: string, factory: ComponentFactory): void {
    this.registry.register(name, factory);
  }

  registerComponents(map: Record<string, ComponentFactory>): void {
    this.registry.registerMany(map);
  }

  // ===== 内部 =====

  /** 缺省代码卡片（options.codeBlock 未提供时使用） */
  defaultCodeBlock(target: HTMLElement, block: CodeBlockInfo, ctx: RenderContext) {
    return createCodeBlockCard(target, block, ctx, this.options.codeCard);
  }

  /**
   * 把一段 Markdown 渲染到指定容器（不干扰主文档的流式状态）。
   *
   * 供组件做"嵌套渲染"：文件引用组件把 .md 内容渲染成富文本、
   * 把文本文件包成围栏代码块再交给对应组件。
   * 资源沿用当前的 tentative/permanent 桶归属，父级在暂存区时嵌套资源随帧回收。
   */
  renderInto(target: HTMLElement, markdown: string): void {
    if (!markdown) return;
    const tokens = this.parser.tokenize(markdown);
    const html = this.parser.parse(tokens);

    const holder = document.createElement('div');
    holder.innerHTML = html;
    target.append(...Array.from(holder.childNodes));

    // parse 已重置 pendingResources，这里立即消费。
    // 嵌套调用不会污染外层：外层持有的是自己的数组引用。
    this.mounter.processResources(this.parser.pendingResources, target);
  }

  destroy(): void {
    this.emit('beforeDestroy');
    this._resizeObserver.disconnect();
    this.mounter.destroyAll();
    this.domElement.remove();
    this.removeAllListeners();
    this.emit('destroy');
  }
}
