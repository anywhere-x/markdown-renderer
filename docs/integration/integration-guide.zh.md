# 接入指引

[English](integration-guide.md) | 中文

本文说明在产品里接入 `@anywhere-x/markdown-renderer` 的做法：怎么注册组件、文件引用怎么接、独立渲染代码块用哪个入口、样式怎么对齐。API 的权威定义是包内 `src/types/` 的类型声明；本文与类型不一致时以类型为准。

<a id="1-creating-a-renderer"></a>

## 1. 创建 Renderer

```ts
import { Renderer } from '@anywhere-x/markdown-renderer';

const renderer = new Renderer(document.getElementById('app')!, {
  components: {},   // 按围栏语言注册组件（见 §2）
  labels: {},       // 覆盖 aria-label 文案
});
```

只渲染纯文本（例如思考内容）时传 `components: {}`，不加载任何富组件。

`RendererOptions` 的主要选项：

| 选项 | 说明 |
|---|---|
| `components` | 围栏语言 → 组件工厂 |
| `codeBlock` / `imageBlock` / `tableBlock` | 代码块、图片块、表格块的工厂；缺省分别产出代码卡片、裸 `<img>`、裸 `<table>` |
| `extensions` | marked 扩展，例如 `createMathExtension(katex)` |
| `domMounters` | 挂载后对 DOM 再加工的挂载器，例如 `createTableEnhancer()` |
| `renderers` | marked 渲染器覆盖，安全责任由接入方承担 |
| `allowedHrefSchemes` | 链接 scheme 白名单，缺省 `http` / `https` / `mailto` / `tel` |
| `labels` / `languageLabels` / `languageAliases` | 无障碍文案、语言显示名、语言别名 |
| `highlightjs` / `codeCard` | 自带高亮器；代码卡片的标题、最大高度、按钮开关 |

<a id="2-registering-components"></a>

## 2. 注册组件

组件按围栏语言注册。可选组件通过工厂函数接收 peer 库，不显式导入就不会进包：

```ts
import {
  createEChartsComponent,
  createMermaidComponent,
  createCsvComponent,
  createHtmlComponent,
  createFileRefComponent,
  createFilesComponent,
  createMathExtension,
  createTableEnhancer,
} from '@anywhere-x/markdown-renderer';
import * as echarts from 'echarts';
import mermaid from 'mermaid';
import Papa from 'papaparse';
import katex from 'katex';
import 'katex/dist/katex.min.css';   // peer 库样式由接入方引入

new Renderer(el, {
  components: {
    echarts: createEChartsComponent(echarts),
    mermaid: createMermaidComponent(mermaid),
    mmd: createMermaidComponent(mermaid),
    csv: createCsvComponent(Papa),
    html: createHtmlComponent(),
    ref: createFileRefComponent(fileCallbacks),
    show: createFileRefComponent(fileCallbacks),
    preview: createFileRefComponent(fileCallbacks),
    files: createFilesComponent(fileCallbacks),
  },
  extensions: [createMathExtension(katex)],
  domMounters: [createTableEnhancer()],
});
```

`createHtmlComponent()` 用 `sandbox="allow-scripts"`（不含 `allow-same-origin`）的 opaque origin iframe 渲染，不注册即降级为代码块。数学扩展处理 `$inline$` 与 `$$block$$`；表格增强器给 Markdown 表格加上复制、下载 CSV 和全屏。

<a id="3-file-references-createfilerefcomponent--createfilescomponent"></a>

## 3. 文件引用：`createFileRefComponent` / `createFilesComponent`

文件引用由产品侧提供回调，库只负责渲染：

```ts
const fileCallbacks = {
  getFileDescription: async (symbol: string) => { /* → { fileName, fileSize } */ },
  getFileContent:     async (symbol: string) => { /* → string */ },
  getResourceUrl:     (symbol: string)     => { /* → string */ },
  fileComponent:      (target: HTMLElement, symbol: string) => { /* 挂外部卡片，返回 { destroy } */ },
  maxRefFileSize:     MAX_REF_FILE_SIZE,
};
```

| 文件扩展名 | 渲染方式 |
|---|---|
| 无 / `.ref` / `.md` | 递归渲染 Markdown（`ctx.renderer.renderInto`） |
| 图片（png/jpg/svg…） | `<img src=getResourceUrl()>` |
| 文本（ts/py/json/yaml/sql…） | 包成 ```` ```<ext> ```` 围栏，交给对应语言组件 |
| `.echarts` / `.mermaid` / `.mmd` | 由图组件渲染成图 |
| 超过 `maxRefFileSize` | 直接交给 `fileComponent`，不读全文 |
| 其他二进制 | `fileRenderers[ext]` 或 `fileComponent` |

`createFilesComponent` 对应 `files` 块：每行一个文件符号，全部交给 `fileComponent`。

**文件符号规范化**：`normalizeFileLocator` 已导出；`[deviceId]::path` 中设备段非法时回退为纯路径。

<a id="4-rendering-code-on-its-own-rendercode-and-rendercodecard"></a>

## 4. 独立渲染代码：`renderCode` 与 `renderCodeCard`

两个入口都不需要构造 Renderer 实例：

- `renderCode(el, code, lang, { highlightjs, maxHeight, languageAliases })` 只做纯高亮，产出 `<div class="md-code-detail"><code class="md-code-content hljs">`，没有标题栏和按钮；外壳由调用方自绘时用它。
- `renderCodeCard(host, code, language, { title, maxHeight, highlightjs })` 自带标题栏和换行 / 复制 / 下载按钮，等价于 Renderer 里的代码卡片。

```ts
import { renderCodeCard, createDefaultHighlighter } from '@anywhere-x/markdown-renderer';

const highlighter = createDefaultHighlighter();   // 只建一次，语言注册在此完成

renderCodeCard(host, code, language, {
  title,
  maxHeight,
  highlightjs: highlighter,
});
```

<a id="5-security"></a>

## 5. 安全

- Markdown 里的原始 HTML 一律转义，`renderers.html` 不开放。
- 链接 `href` 走 scheme 白名单（`allowedHrefSchemes`）。
- 组件产出 HTML 必须用 `ctx.htmlEscape`，产出链接必须用 `ctx.safeUrl`。
- `renderers` 覆盖由接入方自担安全责任。
- 产品侧若需要库没有的语法（高亮围栏、自定义引用），用 `extensions` 自行实现，并自行转义属性。

<a id="6-styles"></a>

## 6. 样式

全部视觉参数是 CSS 变量，在 `:root` 或渲染器的外层容器上覆盖即可，不需要 `!important`。完整清单见 `src/styles/theme.css`。

用到的 `--md-*` 变量包括 `--md-color-loading-mask`、`--md-font-size-math` 和 `--md-shadow`（`--md-dialog-shadow` 是它的别名）。代码卡片配色由 `--md-hljs-*` 变量驱动，`.hljs-keyword` 等类名不变，可按前缀覆盖。

类名：

| 类名 | 产出方 |
|---|---|
| `.md-code-card` / `.md-code-content` / `.md-code-detail` / `.md-code-header` / `.md-fence-actions` | 库 |
| `.md-table-wrap` / `.md-table-scroll` | `createTableEnhancer()` |
| `.hljs-*` | 库 |
| `.md-pending` | 库；未闭合代码块的占位点阵 |
| `.md-files` / `.md-file-host` / `.md-file-item` | `createFilesComponent()` |

<a id="glossary"></a>

## 术语表

| 术语 | 含义 |
|---|---|
| 组件工厂 | 按围栏语言注册、把代码块挂成富内容的函数 |
| peer 库 | 由接入方提供、库不打包的依赖（echarts、mermaid、katex、papaparse） |
| 文件符号 | 文件引用块里的定位串，形如 `[deviceId]::path` |
| opaque origin | 没有同源权限的 iframe 来源，HTML 预览用它隔离脚本 |
