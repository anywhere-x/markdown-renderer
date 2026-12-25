# 双语文档

[English](pairing-contract.md) | 中文

@anywhere-x/markdown-renderer 的读者包括团队内外的贡献者，所以范围内的每篇文档都同时维护英文和简体中文。本页定义配对约定、配对检查、范围和排除项；怎么翻译见[翻译规则](translation-rules.zh.md)；术语以[术语表](terminology.md)为准。

<a id="the-pairing-contract"></a>

## 配对约定

- **两种语言地位相同。** 一篇文档可以先用任一种语言写成，再翻译出对侧。两个文件没有主次之分；约束它们的是两者必须表达同一件事。
- **一组配对是同目录下的三个文件。** 英文 `foo.md`、中文 `foo.zh.md` 和一致性记录 `foo.i18n.yaml`。不设语言子目录，不另建翻译仓库，不写中英混排的双语文件。配对整体合入：一次改动不会只落地一种语言而缺少另外两个文件。
- **一致性记录。** `foo.i18n.yaml` 为每个仍含语言相关正文的标题分节保留一条记录。键是该分节的英文标题 slug 路径（首个标题之前的正文用 `/`；重复路径依次加 `~2`、`~3`……），值是该分节英文正文和中文正文的哈希：

  ```yaml
  /foo:
    en: 41d772192075e133
    zh: dda91c6c670cfd9d
  /foo/usage:
    en: 86940bea4a3c7ed6
    zh: de78429597783c7f
  ```

  一侧的第 `i` 个分节对应另一侧的第 `i` 个。围栏代码块不参与哈希，因为配对检查已经要求两侧字节级一致。没有剩余正文的分节没有记录。两侧同时改一个代码块不改变记录；改不同分节只改各自的记录行，所以 Git 默认的文本合并可以自动合成。
- **语言切换行。** 中文文件在 H1 之后立即写 `[English](foo.md) | 中文`；英文文件在同一位置写 `English | [中文](foo.zh.md)`。
- **结构互为镜像。** 标题层级与顺序、列表种类、有序列表起始编号、列表项数量、表格行列数、链接的语义目标、代码块原文，两侧一一对应。链接指向已配对文档时，英文侧用 `.md` 路径，中文侧用 `.zh.md` 路径。

<a id="the-gate-verify-translation-pairing"></a>

## 配对检查：verify-translation-pairing

```sh
npm run check:i18n                                              # every in-scope pair; exit 1 on any violation
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs <pair…>             # only the named pairs (any file of a pair, or its stem)
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --list              # missing / out-of-sync / ok for the whole corpus; never fails
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <pair…>     # record the named pairs you confirmed
node .agents/skills/bilingual-docs/scripts/audit-translation.mjs --manifest [--strength]    # edge tables byte-identical (verdict); machine tokens present (judge); modals listed for reading
npm run test:i18n                                               # the gate's own behaviour tests
```

配对检查核对：范围内每篇文档都有完整配对；每条记录等于按当前内容算出的记录；两侧切换行都在；链接使用本侧语言；两侧结构签名一致。加 `--lang en` 使用英文诊断；判定结果不随报告语言改变。

由此产生的实操规则：**改动配对文档的任一侧时，同一改动必须更新对侧，并用 `--write <配对>` 重新记录。** `--write` 不带参数时拒绝运行，所以每次重新记录都是一次明确的“我确认过这些配对”的声明。

配对检查的边界，直说：**检查通过只说明这组配对在当前内容下被确认过一致，不代表那次确认本身可靠。** 它核对哈希和 Markdown 结构；它无法判断两侧是否真的表达了同一件事——那是评审人的一半，见[翻译规则](translation-rules.zh.md)。

<a id="scope-and-exclusions"></a>

## 范围与排除

**范围**在 [translation-pairing.manifest.json](../scripts/translation-pairing.manifest.json) 里声明：根目录 `README.md`、`CONTRIBUTING.md`，以及 `docs/` 下的全部内容。

**不在范围内：**

- `AGENTS.md`——给智能体的指令，只用仓库语言维护。
- i18n 表自身——[术语表](terminology.md)本身即双语；`translation-rules.md` 已配对。

**排除**的源文件不得有 `.zh.md`，也不得有 `.i18n.yaml`：

- `.agents/skills/bilingual-docs/references/terminology.md`——本身即双语。

<a id="retired-material"></a>

## 已退役的材料

公开仓库只承载面向开源贡献者的正式材料。过程材料——交接文档、一次性性能报告、bench 结果、单轮验证记录、迁移审计、内部 roadmap、内部 playground、阶段性 proposal、旧专项计划、CI 和夜间修复流程——不翻译，也不恢复。引擎规范位于同级的 `anywhere-harness` 仓库。

<a id="glossary"></a>

## 术语表

| 术语 | 含义 |
|---|---|
| 配对 | 一篇文档的英文文件、中文文件和一致性记录。 |
| 对侧文件 | 同一配对里另一种语言的文件。 |
| 一致性记录 | `foo.i18n.yaml`：按分节记录的哈希，声明“这两份被确认表达同一件事”。 |
| 语言切换行 | H1 之后立即指向对侧文件的那一行。 |
| 结构签名 | 配对检查比较的有序框架：标题、代码块、表格、列表、链接。 |
| 契约值 | 由 schema 或机器契约固定拼写的值；永不翻译。 |
| 未同步 | 当前内容已与记录不符的配对。 |
