# Integration guide

English | [中文](integration-guide.zh.md)

This page explains how to integrate `@anywhere-x/markdown-renderer` into a product: how to register components, how to wire file references, which entry point renders a code block on its own, and how to align styles. The authoritative definition of the API is the type declarations under the package's `src/types/`; where this page and the types disagree, the types win.

## 1. Creating a Renderer

```ts
import { Renderer } from '@anywhere-x/markdown-renderer';

const renderer = new Renderer(document.getElementById('app')!, {
  components: {},   // 按围栏语言注册组件（见 §2）
  labels: {},       // 覆盖 aria-label 文案
});
```

To render plain text only (thinking content, for example), pass `components: {}`; no rich component is loaded.

The main `RendererOptions`:

| Option | Meaning |
|---|---|
| `components` | Fence language → component factory |
| `codeBlock` / `imageBlock` / `tableBlock` | Factories for code, image and table blocks; the defaults produce a code card, a bare `<img>` and a bare `<table>` |
| `extensions` | marked extensions, such as `createMathExtension(katex)` |
| `domMounters` | Mounters that post-process the DOM after mounting, such as `createTableEnhancer()` |
| `renderers` | marked renderer overrides; the integrator owns their safety |
| `allowedHrefSchemes` | Link scheme allowlist, default `http` / `https` / `mailto` / `tel` |
| `labels` / `languageLabels` / `languageAliases` | Accessibility copy, language display names, language aliases |
| `highlightjs` / `codeCard` | Your own highlighter; the code card's title, maximum height and button switches |

## 2. Registering components

Components are registered by fence language. Optional components receive their peer library through a factory and are not bundled unless imported explicitly:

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

`createHtmlComponent()` renders in an opaque-origin iframe with `sandbox="allow-scripts"` (no `allow-same-origin`); without registering it the fence falls back to a code block. The math extension handles `$inline$` and `$$block$$`; the table enhancer adds copy, download-as-CSV and fullscreen to Markdown tables.

## 3. File references: `createFileRefComponent` / `createFilesComponent`

The product supplies the callbacks; the library only renders:

```ts
const fileCallbacks = {
  getFileDescription: async (symbol: string) => { /* → { fileName, fileSize } */ },
  getFileContent:     async (symbol: string) => { /* → string */ },
  getResourceUrl:     (symbol: string)     => { /* → string */ },
  fileComponent:      (target: HTMLElement, symbol: string) => { /* 挂外部卡片，返回 { destroy } */ },
  maxRefFileSize:     MAX_REF_FILE_SIZE,
};
```

| File extension | How it renders |
|---|---|
| none / `.ref` / `.md` | Rendered recursively as Markdown (`ctx.renderer.renderInto`) |
| Image (png/jpg/svg…) | `<img src=getResourceUrl()>` |
| Text (ts/py/json/yaml/sql…) | Wrapped in a ```` ```<ext> ```` fence and handed to the language's component |
| `.echarts` / `.mermaid` / `.mmd` | Rendered as a chart by the chart component |
| Larger than `maxRefFileSize` | Handed straight to `fileComponent` without reading the whole file |
| Other binary | `fileRenderers[ext]` or `fileComponent` |

`createFilesComponent` handles the `files` block: one file symbol per line, all handed to `fileComponent`.

**File-symbol normalisation**: `normalizeFileLocator` is exported; when the device segment of `[deviceId]::path` is invalid it falls back to the plain path.

## 4. Rendering code on its own: `renderCode` and `renderCodeCard`

Neither entry point needs a Renderer instance:

- `renderCode(el, code, lang, { highlightjs, maxHeight, languageAliases })` only highlights. It produces `<div class="md-code-detail"><code class="md-code-content hljs">` with no title bar and no buttons; use it when the caller draws its own chrome.
- `renderCodeCard(host, code, language, { title, maxHeight, highlightjs })` comes with a title bar and wrap / copy / download buttons, the same as the code card inside a Renderer.

```ts
import { renderCodeCard, createDefaultHighlighter } from '@anywhere-x/markdown-renderer';

const highlighter = createDefaultHighlighter();   // 只建一次，语言注册在此完成

renderCodeCard(host, code, language, {
  title,
  maxHeight,
  highlightjs: highlighter,
});
```

## 5. Security

- Raw HTML in Markdown is always escaped; `renderers.html` is not opened up.
- Link `href` goes through the scheme allowlist (`allowedHrefSchemes`).
- HTML produced by a component MUST use `ctx.htmlEscape`, and links MUST use `ctx.safeUrl`.
- The integrator owns the safety of `renderers` overrides.
- If the product needs syntax the library does not have (a highlight fence, a custom reference), implement it with `extensions` and escape attributes yourself.

## 6. Styles

Every visual parameter is a CSS variable; override them on `:root` or on the renderer's outer container, without `!important`. The full list is in `src/styles/theme.css`.

The `--md-*` variables in use include `--md-color-loading-mask`, `--md-font-size-math` and `--md-shadow` (`--md-dialog-shadow` is its alias). Code-card colours are driven by the `--md-hljs-*` variables; class names such as `.hljs-keyword` are unchanged and can be overridden by prefix.

Class names:

| Class | Produced by |
|---|---|
| `.md-code-card` / `.md-code-content` / `.md-code-detail` / `.md-code-header` / `.md-fence-actions` | The library |
| `.md-table-wrap` / `.md-table-scroll` | `createTableEnhancer()` |
| `.hljs-*` | The library |
| `.md-pending` | The library; the dot-matrix placeholder of an unclosed code block |
| `.md-files` / `.md-file-host` / `.md-file-item` | `createFilesComponent()` |

## Glossary

| Term | Meaning |
|---|---|
| component factory | A function registered by fence language that mounts a code block as rich content |
| peer library | A dependency the integrator supplies and the library does not bundle (echarts, mermaid, katex, papaparse) |
| file symbol | The locator string in a file-reference block, of the form `[deviceId]::path` |
| opaque origin | An iframe origin without same-origin privileges; the HTML preview uses it to isolate scripts |
