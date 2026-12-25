# @anywhere-x/markdown-renderer

[English](README.md) | 中文

Headless 流式 Markdown 渲染器：**增量渲染为核心，组件全部外置，零硬编码文案**。

它解决的是**模型逐字输出时 Markdown 怎么不闪烁、不重复**：一段代码块还没写完、一张表格才起了个头，普通渲染器会把它画出来再擦掉重画。这个库把追加的内容切成“已提交”和“暂存”两区，没写完的语法不进永久 DOM。它不带任何界面风格，给需要在自己的产品里渲染流式 Markdown 的开发者用——Anywhere 的对话界面就用它。

- **流式一等公民**：追加内容自动切分「已提交 / 暂存」，未闭合语法不写进永久 DOM
- **组件完全外置**：核心零内置组件，按围栏语言注册自己的组件
- **唯一内置能力**：`renderCode`（纯高亮，无 chrome）
- **开箱即用的可选层**：echarts / mermaid / csv / html / 数学扩展 / 表格增强，显式导入才进包
- **零文案**：内置 UI 只有图标，`aria-label` 缺省英文小写标识，可通过 `labels` 全覆盖
- **全量设计令牌**：颜色、字号、尺寸、间距都是 CSS 变量，接入方覆盖 `:root` 即可换肤/调尺寸
- **安全基线**：html token 固定转义、link scheme 白名单、组件协议内置 `htmlEscape` / `safeUrl`

<a id="quick-start"></a>

## 快速开始

```sh
npm install @anywhere-x/markdown-renderer
```

只渲染 Markdown 不需要别的依赖。要用图表、公式、HTML 预览或 CSV 时，再装对应的 peer 库（`echarts`、`mermaid`、`katex`、`papaparse`）——不装、不导入，它们就不进你的包。

```ts
import { Renderer } from '@anywhere-x/markdown-renderer';

const renderer = new Renderer(document.getElementById('app')!, {
  components: {},   // 按语言注册组件（可空）
  labels: {},       // 覆盖 aria-label 文案
});

renderer.setContent('# 你好');
renderer.appendContent('\n\n增量内容');   // 流式追加
```

<a id="component-protocol"></a>

## 组件协议

组件是「按围栏语言注册的工厂」，三个正交维度互不组合爆炸：

```ts
interface ComponentFactory {
  mode?: 'code' | 'preview' | 'codeAndPreview';  // 内容组合，缺省 preview
  chrome?: 'card' | 'immersive';                 // 外壳形态，缺省 card
  awaitComplete?: boolean;                       // 流式中等围栏闭合，缺省 true
  mount(target: HTMLElement, code: CodeInfo, ctx: RenderContext): ComponentHandle | void;
}
```

- `mode: 'codeAndPreview'` → 卡片内提供「预览 / 源码」切换
- `chrome: 'immersive'` → 不画卡片表面，内容直接融入文档；操作胶囊 hover 才出现
- `mount` 返回 `{ resize?, destroy?, download? }`，框架在尺寸变化与销毁/tab 切换时调用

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

<a id="optional-component-layer"></a>

## 可选组件层

显式导入 + 工厂注入 peer 库，**不导入就不进包**：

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

| 组件 | mode | 说明 |
| --- | --- | --- |
| `createEChartsComponent(echarts)` | codeAndPreview | 配置只经 JSON/JSON5 数据解析，tooltip 强制 richText |
| `createMermaidComponent(mermaid)` | codeAndPreview | 全局串行队列防串渲染；同宽 scratch 容器避免整页抖动 |
| `createCsvComponent(parser)` | preview | 注入 papaparse 等解析器 |
| `createHtmlComponent()` | codeAndPreview + immersive | sandbox iframe 渲染，无框无背景融入文档，高度随内容自适应 |
| `createMathExtension(katex)` | 扩展 | `$inline$` / `$$block$$` |
| `createTableEnhancer()` | domMounter | 表格复制 / 下载 CSV / 全屏 |

<a id="copy-and-accessibility"></a>

## 文案与可访问性

内置 UI **零可见文案**，按钮全部为图标；`aria-label` 缺省英文小写标识，按 locale 覆盖：

```ts
new Renderer(el, {
  labels: {
    copy: '复制', download: '下载', fullscreen: '全屏',
    close: '关闭', preview: '预览', code: '代码',
    more: '更多', wrapOn: '自动换行', wrapOff: '取消换行', copied: '已复制',
  },
});
```

语言名（JavaScript / Python …）属于内容元数据，可用 `languageLabels` 覆盖展示名。

<a id="design-tokens"></a>

## 设计令牌

内置浅色和深色配色。只修改 `--md-color-scheme` 即可切换，已挂载的图表、HTML 预览、点阵和全屏弹窗自动同步，无需重新创建 Renderer：

```css
:root { --md-color-scheme: light; } /* 浅色（缺省） */
:root { --md-color-scheme: dark; }  /* 深色 */
:root { --md-color-scheme: light dark; } /* 跟随系统 */
```

也可在某个渲染器的外层容器设置变量，在同一页面并存不同主题。全屏弹窗继承来源容器的主题。逐项覆盖 `--md-color-text`、`--md-color-bg-heavy`、`--md-color-border`、`--md-hljs-*`、`--md-chart-color-1` 至 `--md-chart-color-6` 等变量可定制配色；卡片和悬停背景在使用处派生，因此容器级基础色覆盖也会生效。

ECharts、Mermaid 和 HTML 的默认配色跟随主题，内容显式指定的颜色优先。HTML 默认通过沙箱消息更新主题，保留输入和页面状态；`allowScripts: false` 时通过重新加载沙箱文档应用新主题。图片导出默认使用当前主题的表面色，显式设置的导出背景色优先。

HTML 自动高度使用布局边界和可见溢出范围，遵守内容自己的裁剪及内部滚动区。收起的下拉面板不会撑高预览；展开、收起、内容增减及图片/字体加载会重新测量。库不再为 `body` 设置 `overflow: hidden`，仅隐藏文档视口的滚动条。

主题预设使用原生 CSS `light-dark()`，需要 Chrome 123+、Firefox 120+ 或 Safari 17.5+。主题变化采用合并后的事件通知，不通过动画帧轮询主题。

所有视觉参数集中在 `src/styles/theme.css`，可在 `:root` 或容器上覆盖，无需 `!important`。点阵颜色使用 `--md-pending-dot-color`，会自动随当前组件的 `color-scheme` 解析；旧的 RGB 点色不会覆盖深色主题默认值：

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

完整清单见 `src/styles/theme.css`。

<a id="streaming-api"></a>

## 流式 API

```ts
renderer.setContent(md);        // 全量（尾部未闭合也安全，留待 append 补齐）
renderer.appendContent(chunk);  // 增量追加
renderer.getContent();
renderer.clear();
renderer.destroy();

renderer.on('contentUpdate', () => {});
renderer.on('streamingChange', (isStreaming) => {});
```

未闭合代码块（组件 `awaitComplete` 默认 true）默认显示内置接力点阵：圆点固定，只改变透明度，边缘渐淡且保留底纹。颜色跟随主题；点距、半径、透明度、接力周期和边缘因子可用 `--md-pending-*` 变量调整。传入 `onPending` 可完全接管占位：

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

<a id="security-rules-non-reversible"></a>

## 安全约定（不可回退）

- Markdown 里的原始 HTML 一律转义，不开放渲染器覆盖
- link href 走 scheme 白名单（缺省 `http/https/mailto/tel`），可用 `allowedHrefSchemes` 扩展
- 组件产出 HTML 必须用 `ctx.htmlEscape`，产出链接必须用 `ctx.safeUrl`
- `renderers` 覆盖由接入方自担安全责任
- `html` 组件使用 `sandbox="allow-scripts"` 的 opaque origin iframe，绝不含 `allow-same-origin`

<a id="commands"></a>

## 命令

```bash
npm run dev        # 开发服务器（dev/ 演示页），端口 8890
npm run build      # 构建 dist/
npm run test       # vitest 安全门禁 + 流式回归
npm run typecheck  # tsc --noEmit
```

<a id="architecture"></a>

## 架构

```
用户内容 → StreamingController → Parser(marked) → HTML + 占位符
                                   ↓
                            Mounter（占位符 → codeBlock 工厂 → 组件）
                                   ↓
                          Registry（lang → ComponentFactory）
```

| 模块 | 职责 |
| --- | --- |
| `core/StreamingController` | 增量编排：已提交 / 暂存双区，尾部未完成结构延迟提交 |
| `streaming/tail.ts` | 纯函数：token 切分、围栏判定、未闭合语法脱敏与临时闭合 |
| `core/Parser` | marked 封装：code → 占位符；html 转义；link 白名单 |
| `core/Mounter` | 占位符 → 卡片/组件；permanent / tentative 双桶生命周期 |
| `core/Registry` | 语言 → 组件工厂 |
| `ui/code-card` | 缺省卡片：card（分段切换）与 immersive（悬浮胶囊）两种外壳 |
| `builtin/render-code` | 唯一内置渲染能力：纯高亮 |
| `optional/*` | 可选组件与增强器，不导入不进包 |
