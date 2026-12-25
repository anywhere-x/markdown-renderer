# 参与开发 markdown-renderer

[English](CONTRIBUTING.md) | 中文

这份指南告诉你拿到 `@anywhere-x/markdown-renderer` 的源码之后怎么开始开发：环境怎么搭、目录怎么组织、有哪些开发命令、安全规则是什么、发版前要做什么。这个包很小，指南也短。

**如果你是 agent：** 本仓库没有 `AGENTS.md`，规则都在这份指南和 [README](README.zh.md) 里。

<a id="setting-up"></a>

## 搭环境

需要 Node.js 和 npm。克隆仓库后安装依赖：

```sh
npm install
npm run dev        # 开发服务器（dev/ 演示页），端口 8890
```

`dev/` 是一个以接入方视角使用渲染器的演示页，顶部导航切换 `dev/tests/*.md` 里的夹具，另有流式渲染和 `renderCode` 独立渲染的专项演示。`dev/pending.html` 是未闭合代码块占位动效的样稿页。改样式或组件时先在这里看效果。

<a id="where-things-live"></a>

## 目录怎么组织

| 目录 | 职责 |
|---|---|
| `src/core/` | 增量编排、解析、挂载、注册：`StreamingController`、`Parser`、`Mounter`、`Registry`、`Renderer`、`Emitter` |
| `src/streaming/` | 流式尾部的纯函数：token 切分、围栏判定、未闭合语法的脱敏与临时闭合 |
| `src/security/` | `htmlEscape` 与 `safeUrl`——组件拼 HTML、产链接时用的安全工具 |
| `src/builtin/` | 唯一内置渲染能力 `renderCode`，以及图片块、表格块的缺省渲染 |
| `src/ui/` | 缺省外壳：代码卡片、对话框、图标、点阵占位、主题跟随 |
| `src/optional/` | 可选组件与增强器（echarts、mermaid、csv、html、math、table、文件引用、文件链接）；不导入不进包 |
| `src/styles/` | 全部视觉参数，集中在 `theme.css` 的 CSS 变量 |
| `src/types/` | 公开的协议类型；API 的权威定义 |
| `src/index.ts` | 包的唯一入口，决定哪些东西被导出 |
| `test/` | Vitest 回归，`npm run test` 自动发现 `test/**/*.test.ts` |
| `dev/` | 开发演示页与夹具，不进包 |

<a id="development-commands"></a>

## 开发命令

```sh
npm run dev        # 开发服务器（dev/ 演示页），端口 8890
npm run build      # 构建 dist/
npm run test       # vitest 安全门禁 + 流式回归
npm run typecheck  # tsc --noEmit
```

没有 lint 脚本；`npm run typecheck` 是唯一的静态检查，提交前要过。

<a id="security-rules"></a>

## 安全规则

README 的[安全约定](README.zh.md#security-rules-non-reversible)是不可回退的，对贡献同样生效：

- Markdown 里的原始 HTML 一律转义，不开放渲染器覆盖。
- link `href` 走 scheme 白名单，缺省 `http` / `https` / `mailto` / `tel`。
- 组件产出 HTML 必须用 `ctx.htmlEscape`，产出链接必须用 `ctx.safeUrl`。
- `html` 组件使用 `sandbox="allow-scripts"` 的 opaque origin iframe，绝不含 `allow-same-origin`。

`test/security.test.ts` 是这些规则的安全门禁：它用恶意 Markdown 渲染后断言产出的 HTML 字符串不含可执行标签、事件属性或危险 scheme。改动 `Parser`、`security/` 或任何产出 HTML 的路径时，这个文件要跟着加用例，不得为了让新功能通过而放宽它。

<a id="changing-documentation"></a>

## 改文档

公开文档中英成对维护：`foo.md` 是英文，`foo.zh.md` 是中文，`foo.i18n.yaml` 是一致性记录。改一侧就要同步另一侧，然后重新记录：

```sh
node .agents/skills/bilingual-docs/scripts/sync-code-blocks.mjs <文件>
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <文件>
npm run check:i18n
```

范围是根目录 `README.md`、`CONTRIBUTING.md` 和 `docs/` 下的全部内容。规则见 [bilingual-docs](.agents/skills/bilingual-docs/SKILL.zh.md)，术语以[术语表](.agents/skills/bilingual-docs/references/terminology.md)为准。

<a id="before-publishing"></a>

## 发版前

`package.json` 的 `prepublishOnly` 是 `npm run build`，所以 `npm publish` 会先重新构建。`files` 只含 `dist`，发布包里只有构建产物。发版前自己跑一遍：

```sh
npm run typecheck
npm run test
npm run check:i18n
npm run build
```

构建产出 `dist/markdown-renderer.es.js` 和 `dist/types/`。`sideEffects` 是 `false`，接入方的打包器可以做 tree-shaking——新增模块时不要引入导入即执行的副作用。版本号在 `package.json` 里手动维护，发版由维护者执行；不要代替维护者 `npm publish`。

<a id="a-few-rules-to-know"></a>

## 几条要知道的规矩

- **零文案。** 内置 UI 只有图标；`aria-label` 缺省为英文小写标识，经 `labels` 覆盖。不在组件里硬编码可见文案。
- **组件全部外置。** 核心不新增内置组件；富内容按围栏语言经 `components` 注册。
- **peer 库不打包。** echarts、mermaid、katex、papaparse 由接入方提供，只在 `optional/` 的工厂里接收。
- **工作树里已有的改动不是你的。** 不要 `stash`、`reset`、`clean` 别人的工作。

<a id="glossary"></a>

## 术语表

| 术语 | 含义 |
|---|---|
| 已提交 / 暂存 | 流式内容的两个区：已成形的，和尾部可能还没写完的。 |
| 围栏代码块 | Markdown 的 ``` 围栏；两侧字节一致，不翻译。 |
| 围栏语言 | 围栏信息串，决定代码块交给哪个组件。 |
| 组件工厂 | 按围栏语言注册、把代码块挂成富内容的函数。 |
| peer 库 | 由接入方提供、库不打包的依赖。 |
| 接入方 | 在产品里使用本库的一方。 |
| 设计令牌 | 命名一个视觉参数的 CSS 变量。 |
| opaque origin | 没有同源权限的 iframe 来源，HTML 预览用它隔离脚本。 |
| 配对 | 一篇文档的英文版、中文版和一致性记录三件套。 |
