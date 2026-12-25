# 术语表 / Terminology

本表约定 `@anywhere-x/markdown-renderer` 公开文档的中英术语统一译法。翻译任一文档前先读本表；表里有的词必须按表走，表里没有的词不得当场自创译法（见[翻译规则](translation-rules.zh.md)）。引擎与产品侧术语以同级的 `anywhere-harness`、`anywhere-code` 仓库词表为准。

**通用规则 / General rules**

- “中文”列是中文译文的正文默认用词；该列若写的是英文，则中文正文保留英文不翻译。
- 代码值、字段名、选项名、CSS 变量、类名、包名一律不翻译，原样写在代码体里。

## 渲染与流式 / Rendering and streaming

| English | 中文 | 说明 / Notes |
|---|---|---|
| fenced code block | 围栏代码块 | Markdown 的 ``` 围栏；两侧字节一致，不翻译。 |
| fence language | 围栏语言 | 围栏信息串，决定代码块交给哪个组件。 |
| committed / pending | 已提交 / 暂存 | 流式内容的两个区：已成形的，和尾部可能还没写完的。源码注释用“暂存”。 |
| streaming | 流式 | — |
| dot matrix | 点阵 | 未闭合代码块的占位动画；样式变量为 `--md-pending-*`。 |
| streaming relay | 接力 | 点阵的接力明暗动画；不译作 relay transmission。 |

## 组件 / Components

| English | 中文 | 说明 / Notes |
|---|---|---|
| component factory | 组件工厂 | 按围栏语言注册、把代码块挂成富内容的函数。 |
| peer library | peer 库 | 由接入方提供、库不打包的依赖（echarts、mermaid、katex、papaparse）。中文保留英文 peer。 |
| file symbol | 文件符号 | 文件引用块里的定位串，形如 `[deviceId]::path`。 |
| opaque origin | opaque origin | 没有同源权限的 iframe 来源，HTML 预览用它隔离脚本。中文保留英文。 |
| chrome | 外壳 | 卡片的标题栏与按钮等外围部分；`chrome: 'card' \| 'immersive'`。 |
| immersive | 沉浸式 | 不渲染卡片表面、内容融入文档的外壳形态。 |
| design token | 设计令牌 | 命名一个视觉参数的 CSS 变量。 |
| integrator | 接入方 | 在产品里使用本库的一方。 |
