import type Renderer from '../core/Renderer';
import type { ChromeLabels, IconSet } from './options';

/** 组件可用的展示模式：纯代码 / 纯预览 / 代码+预览（Code And Preview） */
export type ComponentMode = 'code' | 'preview' | 'codeAndPreview';

/** 代码块的全部输入 */
export interface CodeInfo {
  /** 围栏语言标识（如 echarts / mermaid / js） */
  lang: string;
  /** 代码内容 */
  text: string;
  /** 原始围栏文本 */
  raw: string;
  /** 流式渲染中围栏是否已闭合（未闭合时内容还在增长） */
  complete: boolean;
}

/** 框架提供给组件的渲染环境 */
export interface RenderContext {
  /** 当前渲染器实例 */
  renderer: Renderer;
  /** options.props 透传，产品侧自定义组件的配置入口 */
  props: Record<string, unknown>;
  /** 组件拼 HTML 时必须使用（安全约定） */
  htmlEscape(s: string): string;
  /** 组件产出链接 href 时必须使用；危险 scheme 返回 null */
  safeUrl(u: string | null | undefined): string | null;
  /**
   * 渲染一段内联 Markdown（粗体 / 行内代码 / 链接…），返回安全 HTML 字符串。
   * 组件内需要富文本时用它，不要直接摸 renderer.parser。
   */
  parseInline(markdown: string): string;
  /** 已解析的全局文案（options.labels 与缺省合并），组件优先使用它 */
  labels: ChromeLabels;
  /** 已解析的全局图标集（options.codeCard.icons 与缺省合并） */
  icons: IconSet;
  /** 是否处于全屏弹窗中（产品侧可据此调整尺寸策略） */
  fullscreen: boolean;
}

/** 组件实例句柄：可选生命周期，框架在 resize/destroy 时回调 */
export interface ComponentHandle {
  resize?(): void;
  destroy?(): void;
  /** 下载/导出（由产品侧 chrome 的下载按钮触发） */
  download?(): void;
}

/**
 * 组件工厂：产品侧实现，按围栏语言注册。
 * mode 决定卡片布局；awaitComplete 决定流式中是否等围栏闭合再 mount。
 * mount 可同步返回句柄，或返回 Promise（异步解析/渲染，如 echarts 配置解析）。
 */
/** 外壳形态：card = 代码卡片（标题栏+工具栏）；immersive = 融入文档（无卡片表面） */
export type ComponentChrome = 'card' | 'immersive';

/**
 * 组件工厂：产品侧实现，按围栏语言注册。
 *
 * 三个正交维度，互不组合爆炸：
 * - mode    内容组合：代码 / 预览 / 两者可切换
 * - chrome  外壳形态：卡片 / 沉浸
 * - awaitComplete  流式时机
 */
export interface ComponentFactory {
  /** 缺省 'preview' */
  mode?: ComponentMode;
  /**
   * 缺省 'card'。immersive：不渲染卡片表面与标题栏，内容直接融入文档，
   * 仅 hover 时在右上角浮现「更多」按钮（源码 / 全屏 / 下载）。适合 HTML 这类"像正文一样"的内容。
   */
  chrome?: ComponentChrome;
  /** 缺省 true：流式渲染中等待围栏闭合后再挂载（闭合前由 onPending 插槽接管） */
  awaitComplete?: boolean;
  mount(target: HTMLElement, code: CodeInfo, ctx: RenderContext): ComponentHandle | void | Promise<ComponentHandle | void>;
}

/** 代码块卡片工厂的输入 */
export interface CodeBlockInfo {
  code: CodeInfo;
  /** 按语言解析到的组件工厂；null 表示普通代码块 */
  component: ComponentFactory | null;
}

/**
 * 代码块卡片工厂：框架对每个代码块占位符调用。
 * 负责整体布局（含 Code And Preview 的 tab 切换），预览区调 component.mount()，
 * 代码区可直接复用导出的 renderCode()。
 * 缺省实现 = builtin 的 createCodeBlockCard（图标化 chrome，零文案）。
 */
export type CodeBlockFactory = (
  target: HTMLElement,
  block: CodeBlockInfo,
  ctx: RenderContext
) => ComponentHandle | void;

/** 行内/块级自定义占位符的挂载器（配合 renderers 覆盖产出占位 div 使用） */
export interface DomMounter {
  (root: HTMLElement, info: { tentative: boolean }): { destroy?(): void } | void;
}

/** 图片块工厂的输入 */
export interface ImageBlockInfo {
  src: string;
  alt: string;
}

/**
 * 图片块工厂：与 codeBlock 对称的扩展点。
 * 缺省实现只产出裸 <img>；需要放大预览 / 加载态 / 下载等能力时在此接管。
 */
export type ImageBlockFactory = (
  target: HTMLElement,
  block: ImageBlockInfo,
  ctx: RenderContext
) => ComponentHandle | void;

/** 表格块工厂的输入（单元格已含内联 HTML） */
export interface TableBlockInfo {
  header: TableCell[];
  rows: TableCell[][];
}

/**
 * 表格块工厂：与 codeBlock 对称的扩展点。
 * 缺省实现只产出裸 <table>；需要工具栏 / 排序 / 全屏等能力时在此接管。
 */
export type TableBlockFactory = (
  target: HTMLElement,
  block: TableBlockInfo,
  ctx: RenderContext
) => ComponentHandle | void;

/** 图片数据（image 占位符） */
export interface ImageData {
  src: string;
  alt: string;
}

/** 表格数据（table 占位符） */
export interface TableCell {
  text: string;
  align: string;
}

export interface TableData {
  header: TableCell[];
  rows: TableCell[][];
}
