# Translation rules

English | [中文](translation-rules.zh.md)

How to translate between the two sides of a documentation pair in this repo ([README.md](pairing-contract.md)). Both languages carry equal authority: a change is authored in either language, and that side is the source for that update. These rules bind humans and agents equally. Rule levels follow RFC 2119 usage: **MUST** / **MUST NOT** are gate- or review-blocking; **SHOULD** needs a stated reason to deviate; **MAY** is discretionary.

## Faithfulness

- The counterpart *MUST* say what the authored side says — no added behavior, prerequisites, warnings, version claims or examples, and no dropped ones. If the pair disagrees on substance, neither language wins by default: fix the side that is wrong, then bring the other along in the same change.
- The counterpart *SHOULD* read as natural technical writing in its own language, not word-by-word gloss. Translate meaning, restructure sentences where the target grammar wants it, and keep the author's register — terse stays terse.
- Constraint strength is part of the meaning. `必须` ↔ **MUST**, `须` on its own (as in 须为正数) ↔ **MUST**, `不得` ↔ **MUST NOT**, `只能` ↔ **only / MUST … only**, `至少` ↔ **at least**, `结果未知` ↔ *result unknown* keep their force in both directions. A weakened or strengthened modal changes what the spec promises.
- `不能` has two senses; tell them apart before translating. A **prohibition** — a different implementation could do it and the spec forbids it — is **MUST NOT**. A **capability or default behaviour** — no implementation can, or it describes what the system simply does not do — is *cannot*. Test: ask whether another implementation could take that step. A `须` in the same sentence or a `不得` in the same paragraph usually marks the prohibitive sense.
- `不应` / `不该` ↔ **should not**: expectation or disapproval, neither raised to MUST NOT nor flattened into plain statement. `该不该` (whether it should) is a question phrase, not a strength word.
- **MUST** / **MUST NOT** / **SHOULD** in a constraint are always capitalised. Lower-case *must* is an ordinary English verb and carries no normative force; rendering `必须` as *requires*, *is not* or *is expected to* is a weakening too. Match case-sensitively when checking.
- Capital letters belong in the constraint text itself. A document title, a scenario title (the front matter `title` and the H1), a section heading or a lead-in sentence **summarises** a constraint: use lower-case *must* / *should not*, or no modal. A capitalised modal in a title reads as a second constraint. The normative force lives in the constraint being summarised.
- An undecided proposal stays undecided. Where the source describes something not yet settled, the counterpart MUST NOT present it as a current commitment; it keeps the source's status or names it explicitly as pending decision.

## Voice

- The register follows [style-samples.md](style-samples.md) — human-approved pairs, one per document genre. The counterpart MUST match the target-language side of the nearest sample. Chinese targets use institutional technical Chinese; English targets use concise professional developer prose.
- Write as a native technical author restating the content, not as a translator transposing sentences, while preserving every source clause: nothing added, nothing dropped — fluency never justifies losing a clause.
- Give sentences an explicit actor when the target language would otherwise obscure it; for Chinese, replace vague passives with the actual actor (系统、门禁、评审人).
- Prefer established target-language engineering idiom over calques, and unpack noun chains where the target language requires it.
- Split long paragraphs by semantic unit. Paragraph boundaries MAY differ from the source; the structural signature does not count paragraphs.

## Structure preservation

The pairing gate checks heading depths, fenced code blocks, table row and column counts, list kinds, ordered-list starts, list item counts and link targets. The paired files MUST match one to one in:

- heading hierarchy (same levels, same order — heading TEXT is translated),
- list shape and numbering,
- tables (same columns, same row order; header cells translated per terminology),
- fenced code blocks — **byte-identical, including comments and placeholders** such as `<name>`,
- inline code spans (commands, flags, config keys, file paths, event names, API names, version numbers) — verbatim, never translated or reformatted. The one exception is a **natural-language placeholder or example value inside inline code**, such as `<目录>` in `--out <目录>` or a sample comment in a syntax example: it is prose the reader replaces with their own text, so the English side renders it in English (`<directory>`) while the Chinese side keeps it. A real identifier, keyword or literal value is never touched.
- links: every relative document link keeps the same semantic target and exact query/fragment suffix. When the target is paired, the English side uses its `.md` path and the Chinese side its `.zh.md` path, and the fragment is written **once, in English**: it is the target's English heading slug. The Chinese side exposes that same id as an explicit `<a id="…"></a>` line above the heading, which `--write` inserts and maintains automatically — never write these lines by hand. External URLs and pure in-page fragments stay unchanged; the language switcher is the one cross-locale exception. Link TEXT is translated.

## Terminology

- [terminology.md](terminology.md) is the source of truth in both directions. Before translating, load it; every listed term MUST follow its row. Existing spec wording in [`semantic/wording.md`](../../../../semantic/wording.md) outranks it.
- For a Chinese target, an unlisted technical term MAY use an established rendering from a major Chinese-language OSS or vendor source. Without such precedent it MUST stay in English and be listed as a pending term with a suggested rendering.
- For an English target, use the established English technical term. If the source term has no unambiguous equivalent, preserve it with a short explanatory gloss and list it as pending. Neither direction may invent a rendering inline; a decided term enters terminology.md in the same change or a follow-up.
- Retired product names never appear. Where the source leans on one, the counterpart uses the generic term from the retired-names table in terminology.md.

## Typography

These rules govern the Chinese side; the English side follows ordinary Markdown conventions.

- MUST put one half-width space between Chinese text and Latin words, and between Chinese text and numerals: `每个 plugin 注册 3 个 tool`. No space between full-width punctuation and anything.
- MUST use full-width punctuation in Chinese prose: `，。：；？！（）「」`. Half-width punctuation stays inside code spans, inside complete English sentences quoted as-is, and in numbers (`3.5`, `1,024`).
- Enumeration commas: a Chinese list of parallel items uses 顿号（、）, not commas.
- MUST NOT use full-width digits or full-width Latin letters.
- Proper nouns keep their canonical casing: GitHub, TypeScript, Anywhere.
- Emphasis markers stay on the same spans as the source.

## Quality bar

- A pair is done when a bilingual engineer reading either file alone gets everything a reader of the other gets — same facts, same caveats, same tone — and nothing extra.
- Run `node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <pair>` after confirming a pair, then the check. Human review owns list and table order, inline code, emphasis, meaning, terminology and tone.

## Glossary

| Term | Meaning |
|---|---|
| counterpart | The other language's file of a pair. |
| structural signature | The ordered frame the gate compares between the two sides. |
| contract value | A value whose spelling a schema or machine contract fixes; never translated. |
| pending term | A term without a decided rendering, recorded with a suggestion until it enters the terminology table. |
| register | The level of formality and voice a document type is written in. |
