# Bilingual documentation

English | [中文](pairing-contract.zh.md)

@anywhere-x/markdown-renderer is read by contributors inside and outside the team, so every document in scope is maintained in English and Simplified Chinese. This page defines the pairing contract, the gate, the scope and the exclusions; [translation-rules.md](translation-rules.md) defines how to translate; [terminology.md](terminology.md) is the terminology source of truth.

## The pairing contract

- **Both languages carry equal authority.** A document may be authored in either language first, and the counterpart is translated from it. Neither file outranks the other; what binds them is that they must say the same thing.
- **A pair is three sibling files.** The English `foo.md`, the Chinese `foo.zh.md`, and a consistency record `foo.i18n.yaml`, all in the same directory. No locale directories, no separate translation repository, no interleaved bilingual files. Pairs merge whole: a change never lands one language without the other two files.
- **The consistency record.** `foo.i18n.yaml` holds one entry per heading section that still contains language-specific prose. The key is the section's English heading-slug path (`/` for the text before the first heading; a repeated path gets `~2`, `~3`, …), and the entry holds a hash of the English and of the Chinese prose of that section:

  ```yaml
  /foo:
    en: 41d772192075e133
    zh: dda91c6c670cfd9d
  /foo/usage:
    en: 86940bea4a3c7ed6
    zh: de78429597783c7f
  ```

  Section `i` of one side corresponds to section `i` of the other. Fenced code blocks are left out of the hash because the gate already requires them to be identical on both sides. A section with no remaining prose has no entry. Editing a code block on both sides leaves the record unchanged, and edits to different sections change separate record lines, so Git's default text merge composes them.
- **Language switcher.** The Chinese file links back immediately after its H1 with `[English](foo.md) | 中文`. The English file reciprocates there with `English | [中文](foo.zh.md)`.
- **Structure mirrors the counterpart.** Heading depths and order, list kinds, ordered-list starts, list item counts, table row and column counts, semantic link targets, and verbatim code blocks match one to one across the pair. When a link targets a paired document, the English side uses its `.md` path and the Chinese side its `.zh.md` path.

## The gate: verify-translation-pairing

```sh
npm run check:i18n                                              # every in-scope pair; exit 1 on any violation
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs <pair…>             # only the named pairs (any file of a pair, or its stem)
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --list              # missing / out-of-sync / ok for the whole corpus; never fails
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <pair…>     # record the named pairs you confirmed
node .agents/skills/bilingual-docs/scripts/audit-translation.mjs --manifest [--strength]    # edge tables byte-identical (verdict); machine tokens present (judge); modals listed for reading
npm run test:i18n                                               # the gate's own behaviour tests
```

The gate checks that every in-scope document has a complete pair, that each record equals the one computed from the current contents, that both switchers are present, that links use their side's locale, and that the two structural signatures match. Add `--lang en` for English diagnostics; the verdict never depends on the reporting language.

The practical rule this creates: **when a change edits either side of a paired document, the same change updates the counterpart and re-records the pair with `--write <pair>`.** `--write` refuses to run bare, so a re-record is always an explicit statement that you confirmed those pairs.

The gate's limit, stated plainly: **a green gate means the pair was confirmed consistent at these exact contents, not that the confirmation was sound.** It checks hashes and Markdown structure; it cannot judge whether the two sides say the same thing — that is the reviewer's half, per [translation-rules.md](translation-rules.md).

## Scope and exclusions

**Scope** is declared in [translation-pairing.manifest.json](../scripts/translation-pairing.manifest.json): the root `README.md`, `CONTRIBUTING.md`, and everything under `docs/`.

**Not in scope:**

- `AGENTS.md` — agent instructions, maintained in the repository language only.
- The i18n tables themselves — [terminology.md](terminology.md) is bilingual by construction; `translation-rules.md` is paired.

**Excluded** sources may have neither a `.zh.md` nor an `.i18n.yaml`:

- `.agents/skills/bilingual-docs/references/terminology.md` — bilingual by construction.

## Retired material

The public repository carries formal material for open-source contributors only. Process material — handoff notes, one-off performance reports, bench results, single-run verification records, migration audits, internal roadmaps, playgrounds, stage proposals, old initiative plans, CI and nightly-fix pipelines — is not translated and is not restored. The engine specification lives in the sibling `anywhere-harness` repository.

## Glossary

| Term | Meaning |
|---|---|
| pair | The English file, the Chinese file and the consistency record of one document. |
| counterpart | The other language's file of a pair. |
| consistency record | `foo.i18n.yaml`: per-section hashes stating "these two were confirmed to say the same thing". |
| language switcher | The line right after the H1 that links to the counterpart. |
| structural signature | The ordered frame the gate compares: headings, code blocks, tables, lists, links. |
| contract value | A value whose spelling a schema or machine contract fixes; never translated. |
| out of sync | A pair whose current contents no longer match its record. |
