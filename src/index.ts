export { default as Renderer } from './core/Renderer';
export { default as Parser } from './core/Parser';
export { default as StreamingController } from './core/StreamingController';
export { default as Registry } from './core/Registry';
export { default as Mounter } from './core/Mounter';
export { default as Emitter } from './core/Emitter';

// 唯一内置渲染能力
export { renderCode, resolveHighlightLanguage } from './builtin/render-code';
export type { RenderCodeOptions } from './builtin/render-code';
export { createDefaultHighlighter } from './builtin/highlighter';
export { renderImageBlock, renderTableBlock, buildTableHtml, tableToCsv } from './builtin/render-block';

// 主题：组件（图表/画布类）读取 CSS 令牌与跟随主题切换
export { readTheme, observeTheme, colorToHex } from './ui/theme';
export type { ThemeSnapshot } from './ui/theme';

// 下载文件名工具（接入方自定义 fileName 时可复用时间戳去重）
export { timestampSuffix, withTimestamp } from './utils/file';

// 缺省 chrome（图标化，零文案）
export { createCodeBlockCard, renderCodeCard } from './ui/code-card';
export type { RenderCodeCardOptions } from './ui/code-card';
export { openDialog } from './ui/dialog';
export type { DialogHandle, DialogOptions, DialogSize } from './ui/dialog';
export { DEFAULT_ICONS } from './ui/icons';
export {
  DEFAULT_LABELS,
  createIconButton,
  setButtonIcon,
  flashCopied,
  bindCopyButton,
  bindWrapButton,
  buildFenceHeader,
  fenceLanguageLabel,
} from './ui/chrome';

// 安全工具（组件拼 HTML / 产链接时使用）
export { htmlEscape } from './security/escape';
export { safeUrl, createSafeUrl } from './security/url';

// 流式尾部纯函数（高级用法）
export {
  splitTokens,
  isFenceClosed,
  isFenceOpen,
  isTailPending,
  maskUnclosedInlineLink,
  maskUnclosedRefLink,
  maskUnclosedCustomReference,
  prepareInlineTail,
  resolveTentativeTokens,
} from './streaming/tail';

// 协议类型
export type {
  ComponentMode,
  ComponentChrome,
  CodeInfo,
  RenderContext,
  ComponentHandle,
  ComponentFactory,
  CodeBlockInfo,
  CodeBlockFactory,
  ImageBlockInfo,
  ImageBlockFactory,
  TableBlockInfo,
  TableBlockFactory,
  DomMounter,
  ImageData,
  TableCell,
  TableData,
} from './types/component';
export type {
  RendererOptions,
  RendererOverrides,
  MarkedExtensionConfig,
  IconSet,
  ChromeLabels,
  CodeCardOptions,
  HLJSLike,
} from './types/options';
export type { RendererEventMap } from './types/events';
export type { PendingResource } from './types/resources';

// 可选组件层（显式导入 + 工厂注入 peer 库，不导入不进包）
export { createEChartsComponent } from './optional/echarts';
export type { EChartsLibrary, EChartsInstance, EChartsComponentOptions } from './optional/echarts';
export { createMermaidComponent } from './optional/mermaid';
export type { MermaidLibrary, MermaidComponentOptions } from './optional/mermaid';
export { createCsvComponent } from './optional/csv';
export type { CsvParser, CsvComponentOptions } from './optional/csv';
export { createMathExtension } from './optional/math';
export type { KaTeXLibrary } from './optional/math';
export { createTableEnhancer } from './optional/table';
export type { TableEnhancerOptions } from './optional/table';
export { createHtmlComponent } from './optional/html';
export type { HtmlComponentOptions } from './optional/html';
export { createFileRefComponent, createFilesComponent, normalizeFileLocator } from './optional/file-ref';
export type { FileRefCallbacks, FileRefOptions, FileRefLabels } from './optional/file-ref';
export { parseFileHref, createFileLinkRenderer, createFileLinkMounter } from './optional/link';
export type { FileLinkTarget, FileLinkRenderOptions, FileLinkMounterOptions } from './optional/link';
