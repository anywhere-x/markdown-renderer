import type { Token } from 'marked';
import type {
  ComponentFactory,
  CodeBlockFactory,
  DomMounter,
  CodeInfo,
  ImageBlockFactory,
  TableBlockFactory,
} from './component';

/** marked 渲染器覆盖：返回 HTML 字符串。html token 固定走内置转义，不开放覆盖（安全约束） */
export interface RendererOverrides {
  code?(code: { text: string; lang?: string; raw: string }): string;
  image?(token: { href: string; text: string }): string;
  table?(token: any): string;
  codespan?(token: { text: string }): string;
  link?(token: { href: string; title?: string | null; text: string }): string;
  [key: string]: ((...args: any[]) => string) | undefined;
}

/** marked 扩展插件配置（与 marked MarkedExtension 对齐的子集） */
export interface MarkedExtensionConfig {
  name: string;
  level: 'inline' | 'block';
  start?(src: string): number;
  tokenizer(src: string): Token | undefined;
  renderer(token: any): string;
}

/** 图标集：内置线性 SVG，产品侧可整体或逐个替换 */
export interface IconSet {
  code: string;
  copy: string;
  check: string;
  wrap: string;
  noWrap: string;
  download: string;
  fullscreen: string;
  close: string;
  /** 预览 tab 图标（Code And Preview 切换） */
  preview: string;
  /** 代码 tab 图标（Code And Preview 切换） */
  text: string;
  /** 沉浸式卡片的"更多操作"入口 */
  more: string;
}

/**
 * 无文案约束下的可访问性标签。键为语义标识，值为 aria-label 文案。
 * 缺省全部为英文小写标识（copy/download/…），产品侧按 locale 覆盖。
 */
export interface ChromeLabels {
  copy: string;
  copied: string;
  download: string;
  wrapOn: string;
  wrapOff: string;
  fullscreen: string;
  close: string;
  preview: string;
  code: string;
  /** 沉浸式卡片"更多"按钮 */
  more: string;
  /** 菜单项：查看源码 */
  viewSource: string;
}

/** 代码卡片 chrome 配置 */
export interface CodeCardOptions {
  /** 图标集；缺省内置线性图标 */
  icons?: Partial<IconSet>;
  /** aria-label 文案；缺省英文小写标识 */
  labels?: Partial<ChromeLabels>;
  /** 卡片标题；缺省显示语言名（如 ECharts / JavaScript） */
  title?: string;
  /** 代码区最大高度：数字按 px，字符串原样（如 "48vh"） */
  maxHeight?: number | string;
  /** 是否显示换行切换按钮，缺省 true */
  wrapToggle?: boolean;
  /** 是否显示复制按钮，缺省 true */
  copyButton?: boolean;
  /** 是否显示下载按钮，缺省 true */
  downloadButton?: boolean;
  /** 下载文件名工厂；缺省 `${lang || 'txt'}.txt` */
  fileName?: (code: { lang: string; text: string }) => string;
  /** 下载内容工厂；缺省代码原文 text/plain */
  fileContent?: (code: { lang: string; text: string }) => { data: string; type?: string };
  /** 是否显示全屏按钮，缺省 true（仅 codeAndPreview 模式） */
  fullscreenButton?: boolean;
}

export interface RendererOptions {
  /** 按语言注册的自定义组件 */
  components?: Record<string, ComponentFactory>;
  /** 代码块卡片工厂；缺省 createCodeBlockCard()（图标化 chrome） */
  codeBlock?: CodeBlockFactory;
  /** 图片块工厂；缺省只产出裸 <img>（与 codeBlock 对称的扩展点） */
  imageBlock?: ImageBlockFactory;
  /** 表格块工厂；缺省只产出裸 <table>（与 codeBlock 对称的扩展点） */
  tableBlock?: TableBlockFactory;
  /** marked 扩展插件 */
  extensions?: MarkedExtensionConfig[];
  /** marked 渲染器覆盖（自担安全责任） */
  renderers?: RendererOverrides;
  /** 自定义占位符挂载器：每次 DOM 提交/重绘后回调 */
  domMounters?: DomMounter[];
  /** 透传给组件的 RenderContext.props */
  props?: Record<string, unknown>;
  /** link href scheme 白名单；缺省 http/https/mailto/tel */
  allowedHrefSchemes?: string[];
  /** highlight.js 实例；缺省内置（已注册常用语言） */
  highlightjs?: HLJSLike;
  /** 代码卡片 chrome 配置（作用于缺省 createCodeBlockCard） */
  codeCard?: CodeCardOptions;
  /**
   * 全局文案（aria-label 等），下发到所有内置 chrome 与可选组件。
   * 框架零硬编码文案：缺省为英文小写标识，接入方按 locale 覆盖。
   */
  labels?: Partial<ChromeLabels>;
  /**
   * 语言展示名映射（内容元数据，非 UI 文案）。
   * 缺省内置常见语言（JavaScript/Python/…），未命中则原样显示围栏标识。
   */
  languageLabels?: Record<string, string>;
  /**
   * 高亮语言别名：围栏语言 → 实际用于 hljs 高亮的语言。
   * 缺省内置 echarts/json5 → json、mmd → mermaid；可在此追加或覆盖。
   */
  languageAliases?: Record<string, string>;
  /** 流式未闭合代码块的占位插槽；不传使用内置点阵，传入时完全接管 */
  onPending?(target: HTMLElement, code: CodeInfo): { destroy?(): void } | void;
  /** 组件 mount 抛错时的回调；缺省降级为纯代码渲染 */
  onComponentError?(err: unknown, code: CodeInfo): void;
}

/** highlight.js 最小接口（避免硬依赖类型包） */
export interface HLJSLike {
  highlight(code: string, options: { language: string }): { value: string };
  getLanguage(name: string): unknown | undefined;
  registerLanguage(name: string, language: unknown): void;
}
