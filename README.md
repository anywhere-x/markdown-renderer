# @anywhere-x/markdown-renderer

English | [中文](README.zh.md)

A headless streaming Markdown renderer: **incremental rendering at the core, every component external, zero hard-coded copy**.

It solves **how Markdown stays steady while a model writes it token by token**: a code block that is not finished yet, a table that has only its first row — an ordinary renderer draws them, erases them and draws them again. This library splits appended content into a "committed" and a "pending" zone and keeps unfinished syntax out of the permanent DOM. It ships no visual style of its own and is for developers who render streaming Markdown inside their own product — the Anywhere conversation UI uses it.

- **Streaming is a first-class citizen**: appended content is split automatically into "committed / pending", and unclosed syntax never reaches the permanent DOM
- **Components are fully external**: the core ships no built-in component; register your own by fence language
- **One built-in capability**: `renderCode` (pure highlighting, no chrome)
- **An optional layer ready to use**: echarts / mermaid / csv / html / math extension / table enhancer — each enters the bundle only when imported explicitly
- **Zero copy**: the built-in UI has icons only; `aria-label` defaults to lowercase English identifiers and can be overridden wholesale through `labels`
- **Design tokens throughout**: colours, font sizes, dimensions and spacing are all CSS variables; override `:root` to re-skin or resize
- **Security baseline**: html tokens are always escaped, link schemes are allowlisted, and the component protocol ships `htmlEscape` / `safeUrl`

## Quick start

```sh
npm install @anywhere-x/markdown-renderer
```

Rendering Markdown needs no other dependency. For charts, formulas, HTML previews or CSV, install the matching peer library (`echarts`, `mermaid`, `katex`, `papaparse`) — what you neither install nor import never enters your bundle.

```ts
import { Renderer } from '@anywhere-x/markdown-renderer';

const renderer = new Renderer(document.getElementById('app')!, {
  components: {},   // 按语言注册组件（可空）
  labels: {},       // 覆盖 aria-label 文案
});

renderer.setContent('# 你好');
renderer.appendContent('\n\n增量内容');   // 流式追加
```

## Component protocol

A component is a "factory registered by fence language". Three orthogonal dimensions never explode into combinations:

```ts
interface ComponentFactory {
  mode?: 'code' | 'preview' | 'codeAndPreview';  // 内容组合，缺省 preview
  chrome?: 'card' | 'immersive';                 // 外壳形态，缺省 card
  awaitComplete?: boolean;                       // 流式中等围栏闭合，缺省 true
  mount(target: HTMLElement, code: CodeInfo, ctx: RenderContext): ComponentHandle | void;
}
```

- `mode: 'codeAndPreview'` → the card offers a "preview / source" switch
- `chrome: 'immersive'` → no card surface; content merges into the document, and the action capsule appears on hover
- `mount` returns `{ resize?, destroy?, download? }`, which the framework calls on size changes and on destroy / tab switch

```ts
renderer.registerComponent('mychart', {
  mode: 'codeAndPreview',
  awaitComplete: true,
  mount(target, code, ctx) {
    const el = document.createElement('div');
    el.textContent = code.text;      // ctx.htmlEscape / ctx.safeUrl 用于产出 HTML
    target.appendChild(el);
    return { destroy: () => el.remove() };
  },
});
```

## Optional component layer

Import explicitly and inject the peer library through the factory — **not imported, not bundled**:

```ts
import {
  createEChartsComponent,
  createMermaidComponent,
  createCsvComponent,
  createHtmlComponent,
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
    csv: createCsvComponent(Papa),
    html: createHtmlComponent(),
  },
  extensions: [createMathExtension(katex)],
  domMounters: [createTableEnhancer()],   // Markdown 表格挂悬浮工具条
});
```

| Component | mode | Notes |
| --- | --- | --- |
| `createEChartsComponent(echarts)` | codeAndPreview | The config is parsed only as JSON/JSON5 data; tooltips are forced to richText |
| `createMermaidComponent(mermaid)` | codeAndPreview | A global serial queue prevents cross-rendering; a same-width scratch container avoids whole-page jitter |
| `createCsvComponent(parser)` | preview | Inject papaparse or another parser |
| `createHtmlComponent()` | codeAndPreview + immersive | Renders in a sandboxed iframe, frameless and background-free, with height following the content |
| `createMathExtension(katex)` | extension | `$inline$` / `$$block$$` |
| `createTableEnhancer()` | domMounter | Table copy / download CSV / fullscreen |

## Copy and accessibility

The built-in UI has **zero visible copy**; every button is an icon. `aria-label` defaults to lowercase English identifiers and is overridden per locale:

```ts
new Renderer(el, {
  labels: {
    copy: '复制', download: '下载', fullscreen: '全屏',
    close: '关闭', preview: '预览', code: '代码',
    more: '更多', wrapOn: '自动换行', wrapOff: '取消换行', copied: '已复制',
  },
});
```

Language names (JavaScript / Python …) are content metadata; override their display names with `languageLabels`.

## Design tokens

Light and dark schemes are built in. Change only `--md-color-scheme` to switch; mounted charts, HTML previews, the dot matrix and the fullscreen dialog follow automatically, with no need to recreate the Renderer:

```css
:root { --md-color-scheme: light; } /* 浅色（缺省） */
:root { --md-color-scheme: dark; }  /* 深色 */
:root { --md-color-scheme: light dark; } /* 跟随系统 */
```

The variable can also be set on a renderer's outer container, so different themes coexist on one page. The fullscreen dialog inherits the theme of its source container. Override individual variables such as `--md-color-text`, `--md-color-bg-heavy`, `--md-color-border`, `--md-hljs-*`, `--md-chart-color-1` through `--md-chart-color-6` to customise colours; card and hover backgrounds are derived where they are used, so container-level base-colour overrides take effect as well.

ECharts, Mermaid and HTML follow the theme in their default colours; colours a content specifies explicitly win. HTML updates its theme through sandbox messages by default, preserving input and page state; with `allowScripts: false` the new theme is applied by reloading the sandbox document. Image export uses the current theme's surface colour by default, and an explicitly set export background wins.

HTML auto-height uses the layout bounds and the visible overflow scope, and respects the content's own clipping and internal scroll areas. A collapsed dropdown does not stretch the preview; expanding, collapsing, content changes and image/font loads trigger a re-measure. The library no longer sets `overflow: hidden` on `body`; it only hides the document viewport's scrollbars.

Theme presets use native CSS `light-dark()` and require Chrome 123+, Firefox 120+ or Safari 17.5+. Theme changes are notified through merged events, not by polling for animation frames.

All visual parameters live in `src/styles/theme.css` and can be overridden on `:root` or on a container, without `!important`. The dot-matrix colour uses `--md-pending-dot-color`, resolved automatically against the current component's `color-scheme`; legacy RGB dot colours do not override the dark-theme default:

```css
:root {
  /* 代码卡片 */
  --md-code-header-height: 40px;
  --md-icon-btn-size: 26px;
  --md-icon-btn-icon-size: 15px;
  --md-code-content-max-height: 400px;
  --md-code-content-padding: 8px 16px 16px;

  /* 预览/代码分段切换 */
  --md-seg-height: 22px;
  --md-seg-tab-size: 18px;
  --md-seg-icon-size: 10px;

  /* 表格 */
  --md-table-cell-padding: 6px 12px;
  --md-table-font-size: 12px;

  /* 沉浸式内容点阵底纹 */
  --md-dot-color: rgba(0, 0, 0, 0.13);
  --md-dot-size: 14px;

  /* 主题色 */
  --md-color-fence: #f4f4f5;
  --md-chrome-bg: rgba(255, 255, 255, 0.92);
}
```

The full list is in `src/styles/theme.css`.

## Streaming API

```ts
renderer.setContent(md);        // 全量（尾部未闭合也安全，留待 append 补齐）
renderer.appendContent(chunk);  // 增量追加
renderer.getContent();
renderer.clear();
renderer.destroy();

renderer.on('contentUpdate', () => {});
renderer.on('streamingChange', (isStreaming) => {});
```

An unclosed code block (component `awaitComplete` default true) shows the built-in relay dot matrix: the dots are fixed and only their opacity changes, fading at the edges while keeping the texture. The colour follows the theme; dot pitch, radius, opacity, relay period and edge factor are adjustable through the `--md-pending-*` variables. Pass `onPending` to take over the placeholder completely:

```ts
new Renderer(el, {
  onPending(target) {
    target.innerHTML = '<div class="my-spinner"></div>';
  },
  onComponentError(err, code) {
    console.warn(code.lang, err);
  },
});
```

## Security rules (non-reversible)

- Raw HTML in Markdown is always escaped; no renderer override is opened up
- Link `href` goes through a scheme allowlist (default `http/https/mailto/tel`), extendable with `allowedHrefSchemes`
- HTML produced by a component MUST use `ctx.htmlEscape`; links MUST use `ctx.safeUrl`
- The integrator owns the safety of `renderers` overrides
- The `html` component uses an opaque-origin iframe with `sandbox="allow-scripts"` and never includes `allow-same-origin`

## Commands

```bash
npm run dev        # 开发服务器（dev/ 演示页），端口 8890
npm run build      # 构建 dist/
npm run test       # vitest 安全门禁 + 流式回归
npm run typecheck  # tsc --noEmit
```

## Architecture

```
用户内容 → StreamingController → Parser(marked) → HTML + 占位符
                                   ↓
                            Mounter（占位符 → codeBlock 工厂 → 组件）
                                   ↓
                          Registry（lang → ComponentFactory）
```

| Module | Responsibility |
| --- | --- |
| `core/StreamingController` | Incremental orchestration: committed / pending zones; trailing unfinished structure is committed late |
| `streaming/tail.ts` | Pure functions: token splitting, fence detection, masking and temporary closing of unclosed syntax |
| `core/Parser` | marked wrapper: code → placeholder; html escaped; link allowlist |
| `core/Mounter` | Placeholder → card/component; permanent / tentative lifecycle |
| `core/Registry` | Language → component factory |
| `ui/code-card` | Default card: two chrome styles — card (segment switch) and immersive (hover capsule) |
| `builtin/render-code` | The only built-in rendering capability: pure highlighting |
| `optional/*` | Optional components and enhancers; not imported, not bundled |
