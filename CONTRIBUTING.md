# Contributing to markdown-renderer

English | [中文](CONTRIBUTING.zh.md)

This guide tells you how to start developing once you have the `@anywhere-x/markdown-renderer` source: how to set up, how the code is organised, which development commands exist, what the security rules are, and what to do before a release. The package is small, and so is the guide.

**If you are an agent:** this repository has no `AGENTS.md`; the rules are all in this guide and the [README](README.md).

## Setting up

You need Node.js and npm. After cloning, install the dependencies:

```sh
npm install
npm run dev        # 开发服务器（dev/ 演示页），端口 8890
```

`dev/` is a demo page that uses the renderer the way an integrator does: the navigation at the top switches between the fixtures in `dev/tests/*.md`, and there are dedicated demos for streaming and for rendering code on its own with `renderCode`. `dev/pending.html` is a study page for the placeholder animation of an unclosed code block. When you change a style or a component, look at the result here first.

## Where things live

| Directory | Responsibility |
|---|---|
| `src/core/` | Incremental orchestration, parsing, mounting, registration: `StreamingController`, `Parser`, `Mounter`, `Registry`, `Renderer`, `Emitter` |
| `src/streaming/` | Pure functions for the streaming tail: token splitting, fence detection, masking and temporary closing of unclosed syntax |
| `src/security/` | `htmlEscape` and `safeUrl` — the safety tools a component uses when it produces HTML or links |
| `src/builtin/` | The only built-in rendering capability, `renderCode`, plus the default rendering of image and table blocks |
| `src/ui/` | The default chrome: code card, dialog, icons, dot-matrix placeholder, theme following |
| `src/optional/` | Optional components and enhancers (echarts, mermaid, csv, html, math, table, file references, file links); not imported, not bundled |
| `src/styles/` | Every visual parameter, as CSS variables concentrated in `theme.css` |
| `src/types/` | The public protocol types; the authoritative definition of the API |
| `src/index.ts` | The package's single entry point; it decides what is exported |
| `test/` | Vitest regressions; `npm run test` discovers `test/**/*.test.ts` |
| `dev/` | Development demo page and fixtures; not published |

## Development commands

```sh
npm run dev        # 开发服务器（dev/ 演示页），端口 8890
npm run build      # 构建 dist/
npm run test       # vitest 安全门禁 + 流式回归
npm run typecheck  # tsc --noEmit
```

There is no lint script; `npm run typecheck` is the only static check, and it has to pass before you commit.

## Security rules

The [security rules](README.md#security-rules-non-reversible) in the README are non-reversible, and they apply to contributions just the same:

- Raw HTML in Markdown is always escaped; no renderer override is opened up.
- Link `href` goes through a scheme allowlist, defaulting to `http` / `https` / `mailto` / `tel`.
- HTML produced by a component MUST use `ctx.htmlEscape`; links MUST use `ctx.safeUrl`.
- The `html` component uses an opaque-origin iframe with `sandbox="allow-scripts"` and never includes `allow-same-origin`.

`test/security.test.ts` is the security gate for these rules: it renders malicious Markdown and asserts that the resulting HTML string contains no executable tag, event attribute or dangerous scheme. When you change `Parser`, `security/` or any path that produces HTML, add cases to this file; never loosen it to let a new feature through.

## Changing documentation

Public documentation is maintained in English–Chinese pairs: `foo.md` is English, `foo.zh.md` is Chinese and `foo.i18n.yaml` is the consistency record. A change to either side updates the other, then re-records:

```sh
node .agents/skills/bilingual-docs/scripts/sync-code-blocks.mjs <文件>
node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <文件>
npm run check:i18n
```

The scope is the root `README.md`, `CONTRIBUTING.md` and everything under `docs/`. The rules are in [bilingual-docs](.agents/skills/bilingual-docs/SKILL.md); the [terminology table](.agents/skills/bilingual-docs/references/terminology.md) is the source of translations.

## Before publishing

`prepublishOnly` in `package.json` is `npm run build`, so `npm publish` rebuilds first. `files` contains only `dist`, so the published package holds build output only. Run these yourself before a release:

```sh
npm run typecheck
npm run test
npm run check:i18n
npm run build
```

The build produces `dist/markdown-renderer.es.js` and `dist/types/`. `sideEffects` is `false`, so an integrator's bundler can tree-shake — when you add a module, do not introduce side effects that run on import. The version number is maintained by hand in `package.json`, and releasing is done by a maintainer; do not run `npm publish` on a maintainer's behalf.

## A few rules to know

- **Zero copy.** The built-in UI has icons only; `aria-label` defaults to lowercase English identifiers and is overridden through `labels`. Do not hard-code visible copy in a component.
- **Every component is external.** The core adds no built-in component; rich content is registered by fence language through `components`.
- **peer libraries are not bundled.** echarts, mermaid, katex and papaparse are provided by the integrator and are received only in the factories under `optional/`.
- **Changes already in the working tree are not yours.** Do not `stash`, `reset` or `clean` someone else's work.

## Glossary

| Term | Meaning |
|---|---|
| committed / pending | The two zones of streaming content: what has taken shape, and the tail that may not be finished. |
| fenced code block | The ``` fence of Markdown; byte-identical on both sides, never translated. |
| fence language | The fence info string; it decides which component a code block goes to. |
| component factory | A function registered by fence language that mounts a code block as rich content. |
| peer library | A dependency the integrator provides and the library does not bundle. |
| integrator | The party that uses this library inside a product. |
| design token | A CSS variable that names one visual parameter. |
| opaque origin | An iframe origin without same-origin privileges; the HTML preview uses it to isolate scripts. |
| pair | The English, Chinese and consistency-record files of one document. |
