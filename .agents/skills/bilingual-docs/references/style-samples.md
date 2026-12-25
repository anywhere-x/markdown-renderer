# 翻译语体样例 / Style samples

本文件是翻译语体的校准锚点：每组样例是一段英文原文与一段定稿的中文译文，覆盖本仓库公开文档的主要文体。**译文的语体以这些样例为准**——样例的效力高于对语气的文字描述，但术语表、忠实性和结构规则仍然优先。本文件中英对照、自成双语，不参与配对。

This file calibrates register: each sample is an English passage and its approved Chinese counterpart, one per document genre in this repository. **The counterpart MUST match the target-language side of the nearest sample** — the sample outranks any prose description of voice, while terminology, faithfulness and structure still come first. This file is bilingual by construction and is not paired.

维护方式：人工评审校准出新的样例后追加到对应文体；发现语义、结构或术语错误时直接修正。

## ① 架构叙述 / Architecture

> The engine has only three layers — interface, orchestration, facts — plus the kernel and ports; dependencies point downward only, with the dependency-direction gate catching reverse references.

引擎只有三层——接口层、编排层、事实层——外加内核和端口；依赖只能向下，依赖方向门禁负责抓住反向引用。

> Every fact that happens to an agent is recorded once, in its journal; everything else is computed from the journal.

代理身上发生过的每件事只记一次，记在它的流水里；其余一切都从流水算出来。

## ② 约束 / Constraints

> **ARC-01** The dependency direction MUST be exactly one: upper layers → Runtime → kernel. The kernel MUST NOT reference Runtime, any upper layer or any storage.

- **ARC-01** 依赖方向必须只有一条：上层 → Runtime → 内核。内核不得引用 Runtime、上层或任何存储。

> A subagent may reference a preset but can never widen the parent's permissions.

子代理可以引用预设，但绝不能放宽父代理的权限。

## ③ 机制描述 / Mechanism

> Blob hashes, not commit hashes, so the record is computable for files edited in the same change and consistency is a pure content comparison.

记录的是文件内容哈希而不是提交哈希，这样同一改动里编辑过的文件也能直接算出记录，一致性比较只看内容。

## ④ 操作步骤 / Procedure

> Run the entry points from the repository root. They run inside `packages/engine`, add `--locked --offline` automatically, and do not write whole-run acceptance results.

从仓库根目录运行这些入口。它们在 `packages/engine` 内执行，自动加 `--locked --offline`，不写整轮验收结果。

> The first `setup` installs the locked Node dependencies and builds the admin console. Running it again reuses artifacts that are already complete.

首次 `setup` 安装锁定的 Node 依赖并构建管理台。再次执行会复用齐备的产物。

## ⑤ 政策声明 / Policy

> The gate's limit, stated plainly: a green gate means the pair was confirmed consistent at these exact contents, not that the confirmation was sound.

配对检查的边界，直说：检查通过只说明这组配对在当前内容下被确认过一致，不代表那次确认本身可靠。

## 从样例提炼的要点 / What the samples establish

- 语体是规范制度文：完整主谓、确定语气；不口语化，也不学术腔。/ Institutional technical prose: full clauses, definite mood; neither colloquial nor academic.
- 给句子补显式执行主体。/ Give sentences an explicit actor.
- 用中文工程惯用语替换直译。/ Prefer Chinese engineering idiom over calques.
- 代码体标识符在译文中保留 code span 原文。/ Code-formatted identifiers stay verbatim in code spans.

## 术语表 / Glossary

- **语体 / register**：某类文档的正式程度和语言风格。/ The level of formality and voice a document type is written in.
- **样例 / sample**：人工定稿的一组原文与译文。/ An approved source passage and its counterpart.
