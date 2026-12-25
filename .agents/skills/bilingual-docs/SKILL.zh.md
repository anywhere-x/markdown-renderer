---
name: bilingual-docs
description: 双语文档配对：公开文档以 foo.md（英文）+ foo.zh.md（中文）+ foo.i18n.yaml（一致性记录）成对维护，改动任一侧都要同步另一侧并重新记录。用于新增、修改、翻译或删除公开文档，以及排查配对检查报错。
---

# bilingual-docs

[English](SKILL.md) | 中文

<a id="what-problem-it-solves"></a>

## 解决什么问题

公开仓库同时服务中英文读者。同一篇文档有两种语言，最容易出的错不是翻译得不好，而是**两侧悄悄变得不一样**：英文版改了一段、中文版没跟；一侧多了一个小节；链接指向了另一侧语言的文件。人眼很难持续盯住这种漂移。

本技能把“成对”变成一条可机检的规则：每篇范围内的文档是三个相邻文件，改动任一侧就必须同步另一侧并重新记录，门禁在合入前拦住不一致。

它**只管结构**：标题、代码块、表格、链接语言、锚点、切换行。译文是否忠实、语气是否得当，靠[翻译规则](references/translation-rules.zh.md)和评审人，门禁替不了。

<a id="the-pairing-contract"></a>

## 配对契约

一篇文档 = 三个文件：

| 文件 | 内容 |
|---|---|
| `foo.md` | 英文 |
| `foo.zh.md` | 中文 |
| `foo.i18n.yaml` | 一致性记录：按小节存两侧正文的哈希，由 `--write` 生成，不手写 |

两条写法约定：

1. **切换行**：H1 之后紧跟一行语言切换。中文侧写 `[English](foo.md) | 中文`，英文侧写 `English | [中文](foo.zh.md)`。
2. **锚点只写英文一次**：指向已配对文档的带锚点链接，两侧都用英文标题的 slug。中文侧由 `--write` 在标题上方插 `<a id="english-slug"></a>`，不手写。目标未配对时两侧原样保留。

完整规则见[配对契约](references/pairing-contract.zh.md)。

<a id="how-to-work"></a>

## 怎么做

1. **先读规则**：[翻译规则](references/translation-rules.zh.md)讲忠实、语气、结构保留、术语、排版；[术语表](references/terminology.md)是唯一译名来源，[语体样例](references/style-samples.md)给句式参照。
2. **现有中文文档 → 配对**：`git mv foo.md foo.zh.md`，新建英文 `foo.md`。
3. **写英文版时**：代码块只保证**数量和顺序**对应，内容用工具从中文侧复制，不要手敲：
   ```sh
   node .agents/skills/bilingual-docs/scripts/sync-code-blocks.mjs <path>
   ```
   围栏代码块（含注释、占位符）两侧必须字节一致。
4. **重新记录并验证**：
   ```sh
   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <path>
   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs <path>
   ```
5. **提交前跑整库**：`npm run check:i18n`，任何违规退出 1。

<a id="commands"></a>

## 命令

| 命令 | 作用 | 退出码 |
|---|---|---|
| `npm run check:i18n` | 检查范围内全部配对 | 有违规退出 1 |
| `npm run test:i18n` | 门禁自身的行为测试 | 有失败退出 1 |
| `node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs <配对…>` | 只查指定的配对（任一文件或词干） | 有违规退出 1 |
| `node .agents/skills/bilingual-docs/scripts/audit-translation.mjs <配对… \| --manifest [--strength]` | 门禁之外：edge 表逐字节一致（判定）；机器 token 在英文侧都在（供判断）；加 `--strength` 列出每条约束两侧的情态词，供人阅读 | 仅 edge 行有差异时退出 1 |
| 同上 `--list` | 列出缺失 / 未同步 / 一致 | **永远 0**，不能当通过依据 |
| 同上 `--write <配对…>` | 记录你已确认一致的配对 | 不带配对拒绝运行 |
| 同上 `--write --all` | 重新记录全部完整配对 | — |
| `node .agents/skills/bilingual-docs/scripts/sync-code-blocks.mjs <配对…>` | 把中文侧代码块复制到英文侧 | `--check` 只报告 |

<a id="limits"></a>

## 边界

- **门禁通过 ≠ 译文正确。** 它证明的是“这对文件在当前内容下被确认过一致”，确认本身是否靠谱要靠评审。
- **`--list` 不返回失败。** 判断是否通过只看 `npm run check:i18n` 或不带 `--list` 的检查的退出码。
- **`--write` 只重写哈希记录。** 切换行缺失、链接语言不对、锚点不存在这些它只报错、不修，要手改后再记录。
- **范围在清单里声明**：`scripts/translation-pairing.manifest.json` 的 `scope` 是仓库根相对路径。本技能自己的文档也在范围内，规则文档的配对同样受检。
- **不翻译的东西**：代码标识符、字段名、路径、约束编号、配置值。行内代码里的自然语言占位符（如 `<目录>`）是说明文字，英文侧用英文。

<a id="glossary"></a>

## 术语表

| 术语 | 含义 |
|---|---|
| 配对 | 同一篇文档的英文、中文和一致性记录三个文件 |
| 切换行 | H1 之后那一行语言切换链接 |
| 一致性记录 | `.i18n.yaml`，按小节存两侧正文的哈希 |
| 未同步 | 当前内容算出的记录与已存记录不一致 |
| 锚点 | 链接里 `#` 之后的部分；已配对文档只用英文 slug |
