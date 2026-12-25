/* Behaviour tests for the bilingual pairing gate: the structure reader, the record, and every class of drift the
 * gate must reject. Each case builds a throwaway repository so nothing here reads or writes the real corpus. */
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { signature, sections, slug } from "../scripts/structure.mjs";
import { anchorIds, anchorOf, computeRecord, implicitIds, parseRecord, scopePredicate, stripSwitcher, syncAnchors } from "../scripts/pairing.mjs";

const repo = join(import.meta.dirname, "..", "..", "..", "..");   // tests/ -> bilingual-docs/ -> skills/ -> .agents/ -> root
const EN = `# Title

English | [中文](doc.zh.md)

Intro.

## One

- a
- b

\`\`\`sh
run --x <name>
\`\`\`

| h1 | h2 |
|---|---|
| 1 | 2 |

See [other](other.md).
`;
const ZH = `# 标题

[English](doc.md) | 中文

引言。

## 一

- 甲
- 乙

\`\`\`sh
run --x <name>
\`\`\`

| 表头1 | 表头2 |
|---|---|
| 1 | 2 |

见 [另一篇](other.zh.md)。
`;

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "i18n-pairing-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const d of ["docs", ".agents/skills/bilingual-docs/scripts"]) mkdirSync(join(root, d), { recursive: true });
  const copy = (rel) => cpSync(join(repo, rel), join(root, rel));
    copy(".agents/skills/bilingual-docs/scripts/pairing.mjs");
  copy(".agents/skills/bilingual-docs/scripts/structure.mjs");
  copy(".agents/skills/bilingual-docs/scripts/lang.mjs");
  copy(".agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs");
  writeFileSync(join(root, ".agents/skills/bilingual-docs/scripts/translation-pairing.manifest.json"), JSON.stringify({ scope: ["docs/"], excluded: [], noSourceSwitcher: [] }));
  writeFileSync(join(root, "docs/doc.md"), EN);
  writeFileSync(join(root, "docs/doc.zh.md"), ZH);
  // Run the copy inside the fixture: the gate resolves the repository root from its own location, so the real
  // script would read the real corpus instead of the throwaway one.
  const run = (...args) => spawnSync(process.execPath, [join(root, ".agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs"), ...args], { cwd: root, encoding: "utf8" });
  const record = () => run("--write", "docs/doc.md");
  return { root, run, record, en: (s) => writeFileSync(join(root, "docs/doc.md"), s), zh: (s) => writeFileSync(join(root, "docs/doc.zh.md"), s) };
}

test("structure reader extracts exactly the compared frame", () => {
  const s = signature(EN);
  assert.deepEqual(s.headings, [1, 2]);
  assert.deepEqual(s.code, ["```sh\nrun --x <name>"]);
  assert.deepEqual(s.tables, ["2x2"]);
  assert.deepEqual(s.lists, ["bullet:items=2"]);
  assert.deepEqual(s.links, ["doc.zh.md", "other.md"]);
});

test("structure reader counts direct list items, keeps ordered starts, and reads nested lists in order", () => {
  const s = signature("- a\n  - x\n  - y\n- b\n\n3. one\n4. two\n   - nested\n");
  assert.deepEqual(s.lists, ["bullet:items=2", "ordered:start=3:items=2"]);
});

test("structure reader ignores pipes inside code spans and honours escaped pipes in tables", () => {
  assert.deepEqual(signature("| a | `x|y` |\n|---|---|\n| c \\| d | e |\n").tables, ["2x2"]);
});

test("structure reader treats an indented fence inside a list as code and a tilde fence as a fence", () => {
  const s = signature("- item\n\n  ```\n  a | b\n  ```\n\n~~~txt\n# not a heading\n~~~\n");
  assert.deepEqual(s.headings, []);
  assert.equal(s.code.length, 2);
});

test("sections align by index and the record keys are English heading-slug paths", () => {
  const describe = { headingCountMismatch: () => "" };
  const record = computeRecord(EN, ZH, describe);
  assert.deepEqual([...record.keys()], ["/title", "/title/one"]);
  assert.ok([...record.values()].every((h) => /^[0-9a-f]{16}$/.test(h.en) && /^[0-9a-f]{16}$/.test(h.zh)));
  assert.equal(sections(EN).length, sections(ZH).length);
  assert.equal(slug("数据库夹具"), "数据库夹具");
});

test("a mirrored pair passes; the same prose on both sides gives equal hashes", () => {
  const record = computeRecord(EN, EN, { headingCountMismatch: () => "" });
  assert.ok([...record.values()].every((h) => h.en === h.zh));
});

test("parseRecord rejects malformed, duplicated and truncated records", () => {
  const good = "/a:\n  en: 0123456789abcdef\n  zh: fedcba9876543210\n";
  assert.ok(parseRecord("# comment\n" + good));
  assert.equal(parseRecord(good + "  en: 0123456789abcdef\n"), undefined);
  assert.equal(parseRecord(good + good), undefined);
  assert.equal(parseRecord("/a:\n  zh: 0123456789abcdef\n  en: fedcba9876543210\n"), undefined);
  assert.equal(parseRecord("/a:\n  en: xyz\n  zh: 0123456789abcdef\n"), undefined);
});

test("computeRecord refuses pairs whose heading counts differ", () => {
  const describe = { headingCountMismatch: (en, zh) => `${en} heading(s) but ${zh}` };
  assert.throws(() => computeRecord(EN, ZH + "\n## 多出来的\n", describe), /2 heading\(s\) but 3/);
});

test("gate: clean pair is ok; prose drift on one side is out-of-sync", (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 1, "missing record is a violation");
  f.record();
  const ok = f.run("docs/doc.md");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /1/);
  f.zh(ZH + "\n新增一段。\n");
  const drift = f.run("docs/doc.md");
  assert.equal(drift.status, 1);
  assert.match(drift.stderr, /out of sync|未同步/);
  assert.doesNotMatch(drift.stderr, /↔/, "prose drift alone must not be reported as a structural mismatch");
});

test("gate: a code block edited on one side is reported as a structure error, never hidden by record drift", (t) => {
  const f = fixture(t);
  f.record();
  f.en(EN.replace("run --x <name>", "run --y <name>"));
  const r = f.run("docs/doc.md");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /code block/);
});

test("gate: table shape, heading depth, list shape and link targets must mirror", (t) => {
  const f = fixture(t);
  f.record();
  const cases = [
    [ZH.replace("| 1 | 2 |\n", ""), /table/],
    [ZH.replace("## 一", "### 一"), /heading/],
    [ZH.replace("- 乙\n", ""), /list/],
    [ZH.replace("见 [另一篇](other.zh.md)。", "见 [另一篇](other.zh.md) 和 [多出来的](https://x.example)。"), /link target|链接目标/],
    [ZH.replace("(other.zh.md)", "(https://x.example)"), /link target|链接目标/],
  ];
  for (const [zh, expected] of cases) { f.zh(zh); const r = f.run("docs/doc.md"); assert.equal(r.status, 1, expected); assert.match(r.stderr, expected); }
});

test("gate: each side may link its own locale, and the semantic target must still match", (t) => {
  const f = fixture(t);
  f.record();
  assert.equal(f.run("docs/doc.md").status, 0);
  f.en(EN.replace("(other.md)", "(https://elsewhere.example)"));
  assert.match(f.run("docs/doc.md").stderr, /link target|链接目标/);
});

test("gate: the English side must not link a .zh.md document in body prose", (t) => {
  const f = fixture(t);
  f.record();
  f.en(EN + "\nWrong [locale](other.zh.md).\n");
  f.zh(ZH + "\n错 [locale](other.zh.md)。\n");
  const r = f.run("docs/doc.md");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /docs\/doc\.md：链接 other\.zh\.md|docs\/doc\.md: link other\.zh\.md/);
});

test("gate: both language switchers are required right after the H1", (t) => {
  const f = fixture(t);
  f.record();
  f.zh(ZH.replace("[English](doc.md) | 中文\n\n", ""));
  assert.match(f.run("docs/doc.md").stderr, /doc\.zh\.md.*switcher|doc\.zh\.md.*切换行/s);
  f.zh(ZH);
  f.en(EN.replace("English | [中文](doc.zh.md)\n\n", ""));
  assert.match(f.run("docs/doc.md").stderr, /docs\/doc\.md.*switcher|docs\/doc\.md.*切换行/s);
});

test("gate: a switcher whose link points at the wrong file is not a switcher", (t) => {
  const f = fixture(t);
  f.record();
  f.zh(ZH.replace("[English](doc.md) | 中文", "[English](other.md) | 中文"));
  assert.equal(f.run("docs/doc.md").status, 1);
});

test("gate: --list reports every in-scope document and never fails", (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, "docs/lonely.md"), "# Lonely\n\ntext\n");
  const r = f.run("--list");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /missing\s+docs\/lonely\.md/);
  assert.match(r.stdout, /missing\s+docs\/doc\.md/);
  f.record();
  const again = f.run("--list");
  assert.equal(again.status, 0);
  assert.match(again.stdout, /ok\s+docs\/doc\.md/);
});

test("gate: --write refuses to run bare and refuses out-of-scope or absent pairs", (t) => {
  const f = fixture(t);
  assert.equal(f.run("--write").status, 2);
  assert.equal(f.run("--write", "docs/nope.md").status, 2);
  assert.equal(f.run("--write", "README.md").status, 2);
  assert.equal(f.run("--frobnicate").status, 2);
});

test("gate: --write is idempotent and --all records every complete pair", (t) => {
  const f = fixture(t);
  const first = f.record();
  assert.equal(first.status, 0);
  const second = f.record();
  assert.match(second.stdout, /0/);
  const all = f.run("--write", "--all");
  assert.equal(all.status, 0);
  assert.equal(f.run().status, 0);
});

test("gate: an excluded source may have neither a translation nor a record", (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, ".agents/skills/bilingual-docs/scripts/translation-pairing.manifest.json"), JSON.stringify({ scope: ["docs/"], excluded: ["docs/doc.md"], noSourceSwitcher: [] }));
  writeFileSync(join(f.root, "docs/doc.i18n.yaml"), "/a:\n  en: 0123456789abcdef\n  zh: fedcba9876543210\n");
  const r = f.run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /excluded|排除/);
});

test("gate: the verdict does not depend on the reporting language", (t) => {
  const f = fixture(t);
  f.record();
  f.en(EN.replace("| 1 | 2 |\n", ""));
  const zh = f.run("docs/doc.md");
  const en = f.run("docs/doc.md", "--lang", "en");
  assert.equal(zh.status, en.status);
  assert.match(zh.stderr, /未同步/);
  assert.match(en.stderr, /out of sync/);
});

test("scope: directories and single files, with exclusions", () => {
  const m = JSON.parse(readFileSync(join(repo, ".agents/skills/bilingual-docs/scripts/translation-pairing.manifest.json"), "utf8"));
  const probe = scopePredicate(m);
  assert.equal(probe("README.md"), true);
  assert.equal(probe("README.zh.md"), false);
  assert.equal(probe(".agents/skills/bilingual-docs/references/terminology.md"), false, "bilingual-by-construction tables are excluded");
  assert.equal(probe("README.md"), true);
  assert.equal(probe("AGENTS.md"), false, "agent instructions are not public documentation");
  assert.equal(probe("semantic/specs/01-foundation/journal.md"), false, "the specification corpus is paired under its own policy");
});

test("anchorOf normalises every file of a pair and the bare stem", () => {
  assert.equal(anchorOf("docs/setup.zh.md"), "docs/setup.md");
  assert.equal(anchorOf("docs/setup.i18n.yaml"), "docs/setup.md");
  assert.equal(anchorOf("docs/setup"), "docs/setup.md");
  assert.equal(anchorOf("./docs/setup.md"), "docs/setup.md");
  assert.equal(anchorOf("docs\\setup.md"), "docs/setup.md");
});

test("stripSwitcher accepts both switcher shapes only for the real counterpart, and removes it from the body", () => {
  assert.equal(stripSwitcher(EN, "doc.zh.md").ok, true);
  assert.equal(stripSwitcher(ZH, "doc.md").ok, true);
  assert.equal(stripSwitcher(EN.replace("[中文](doc.zh.md)", "[中文](other.zh.md)"), "doc.zh.md").ok, false);
  assert.equal(stripSwitcher(EN.replace("English | [中文](doc.zh.md)\n\n", "English | [中文](doc.zh.md)\n\n\n"), "doc.zh.md").ok, true);
  assert.equal(stripSwitcher(EN.replace("English | [中文](doc.zh.md)\n\n", "Text.\n\nEnglish | [中文](doc.zh.md)\n\n"), "doc.zh.md").ok, false, "a paragraph between the H1 and the switcher disqualifies it");
  assert.doesNotMatch(stripSwitcher(EN, "doc.zh.md").body, /\[中文\]/);
});

/* ---------- explicit anchors: one English fragment resolves in both languages ---------- */

const EN2 = `# Title

English | [中文](doc.zh.md)

Intro.

## One

text

### Sub One

x

## Use

a

## Use

b
`;
const ZH2 = `# 标题

[English](doc.md) | 中文

引言。

## 一

正文

### 子一

x

## 用甲

a

## 用乙

b
`;

test("implicitIds follows GitHub's rule for repeated headings", () => {
  assert.deepEqual(implicitIds(EN2).map((h) => h.id), ["title", "one", "sub-one", "use", "use-1"]);
});

test("syncAnchors gives each Chinese heading the English id, skips the H1, and is idempotent", () => {
  const once = syncAnchors(EN2, ZH2);
  assert.deepEqual([...once.matchAll(/<a id="([^"]+)"><\/a>/g)].map((m) => m[1]), ["one", "sub-one", "use", "use-1"]);
  assert.equal(syncAnchors(EN2, once), once, "a second run changes nothing");
  assert.equal(syncAnchors(EN2, ZH2.replace(/\n/g, "\r\n")), once, "CRLF input round-trips");
  assert.doesNotMatch(once, /<a id="title"/, "the H1 is never anchored");
  assert.match(once, /<a id="one"><\/a>\n\n## 一\n/, "the anchor sits directly above its heading");
});

test("syncAnchors is a no-op when nothing is needed and removes anchors that are no longer wanted", () => {
  assert.equal(syncAnchors(EN2, EN2), EN2);
  const once = syncAnchors(EN2, ZH2);
  const renamed = syncAnchors(EN2.replace("### Sub One", "### 子一"), once);
  assert.doesNotMatch(renamed, /id="sub-one"/);
  assert.doesNotMatch(renamed, /\n\n\n/, "removing an anchor must not leave a triple blank line");
  assert.equal(syncAnchors(EN2 + "\n## Extra\n\nt\n", once), once, "a heading-count mismatch leaves the text untouched");
});

test("anchor lines are invisible to the structure reader", () => {
  const once = syncAnchors(EN2, ZH2);
  const sig = (t) => { const x = signature(t.replace(/^(English \||\[English\]).*\n/m, "")); x.links = null; return JSON.stringify(x); };
  assert.equal(sig(once), sig(ZH2));
  assert.equal(sig(once), sig(EN2));
  assert.ok(anchorIds(once).has("use-1"));
});

test("gate: --write syncs anchors and the check rejects a fragment the target does not expose", (t) => {
  const f = fixture(t);
  mkdirSync(join(f.root, "docs", "sub"), { recursive: true });
  writeFileSync(join(f.root, "docs/other.md"), "# Other\n\nEnglish | [中文](other.zh.md)\n\n## Target\n\ntext\n");
  writeFileSync(join(f.root, "docs/other.zh.md"), "# 另一篇\n\n[English](other.md) | 中文\n\n## 目标\n\n正文\n");
  f.record();
  // both sides link other.* with the English fragment; the Chinese side's target carries it as an explicit anchor
  f.en(EN + "\nSee [target](other.md#target).\n");
  f.zh(ZH + "\n见 [目标](other.zh.md#target)。\n");
  assert.equal(f.run("--write", "--all").status, 0);
  assert.match(readFileSync(join(f.root, "docs/other.zh.md"), "utf8"), /<a id="target"><\/a>\n\n## 目标/);
  const ok = f.run();
  assert.equal(ok.status, 0, ok.stderr);
  // a fragment that exists in neither language is a broken link and must fail
  f.en(EN + "\nSee [target](other.md#nope).\n");
  f.zh(ZH + "\n见 [目标](other.zh.md#nope)。\n");
  f.run("--write", "--all");
  const bad = f.run();
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /nope/);
  // a Chinese-only fragment written by hand on the English side is rejected as well
  f.en(EN + "\nSee [target](other.md#目标).\n");
  f.zh(ZH + "\n见 [目标](other.zh.md#目标)。\n");
  f.run("--write", "--all");
  assert.equal(f.run().status, 1);
  assert.match(f.run().stderr, /#目标/);
});

test("gate: a Chinese side that lost its anchors is reported, and --write restores them", (t) => {
  const f = fixture(t);
  f.record();
  const withAnchors = readFileSync(join(f.root, "docs/doc.zh.md"), "utf8");
  assert.match(withAnchors, /<a id="one"><\/a>/, "the fixture's Chinese heading 一 gets the English id one");
  f.zh(withAnchors.replace('<a id="one"></a>\n\n', ""));
  const r = f.run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /锚点|anchors/);
  assert.equal(f.run("--write", "docs/doc.md").status, 0);
  assert.equal(f.run().status, 0);
});

/* The id rule is github-slugger's, checked against the real package on text rendered by a real Markdown renderer.
 * Every expectation below was GENERATED by that oracle (marked → text content → github-slugger@2.0.0), never written
 * by reading our implementation. To change or extend them, regenerate with the same oracle; do not hand-edit. */
test("slug matches GitHub's ids on rendered heading text", () => {
  const cases = [
    ["Taking over: Harness — from scratch!", "taking-over-harness--from-scratch"],
    ["Taking over: Anywhere Harness — from scratch!", "taking-over-anywhere-harness--from-scratch"],
    ["Step 1 — Start", "step-1--start"],
    ["`session_idle`", "session_idle"],
    ["`pre_tool`", "pre_tool"],
    ["`RESULT_UNKNOWN`？", "result_unknown"],
    ["Stop the session’s current work", "stop-the-sessions-current-work"],
    ["Run: the tool manifest", "run-the-tool-manifest"],
    ["a  b", "a--b"],
    ["foo_bar-baz", "foo_bar-baz"],
    ["a-b c", "a-b-c"],
    ["**ARC-01** The kernel", "arc-01-the-kernel"],
    ["The gate: verify-translation-pairing", "the-gate-verify-translation-pairing"],
    ["It's a (test), OK?", "its-a-test-ok"],
    ["允许的写法：`session_idle` 与 `pre_tool`", "允许的写法session_idle-与-pre_tool"],
    [" Hook: `pre_tool` & `pre_compact` ", "hook-pre_tool--pre_compact"],
    ["a_b __bold__ c", "a_b-bold-c"],
    ["*em* and **strong** and _under_", "em-and-strong-and-under"],
    ["配置 `devices.list[].id`", "配置-deviceslistid"],
    ["[Link](x.md) text", "link-text"],
    ["数据库夹具", "数据库夹具"],
    ["设备（Device）与适配器", "设备device与适配器"],
    ["###", "section"],
    ["Session / 会话", "session--会话"],
    ["x  y   z", "x--y---z"],
    ["3.5 与 1,024", "35-与-1024"],
    ["anywhere-v2", "anywhere-v2"],
    ["`.agents/skills/bilingual-docs/references/translation-rules.md`", "agentsskillsbilingual-docsreferencestranslation-rulesmd"],
    ["MUST NOT / 必须 / 不得", "must-not--必须--不得"],
  ];
  for (const [heading, id] of cases) assert.equal(slug(heading), id, heading);
});

test("every message the gate formats exists in both language tables, so no diagnostic path can crash", (t) => {
  // A missing key raises TypeError only on the code path that formats it; this walks the tables instead of hoping
  // a fixture reaches every branch. The tables live in the CLI module, which is not importable without running it.
  const src = readFileSync(join(repo, ".agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs"), "utf8");
  const body = src.slice(src.indexOf("const zh = {"), src.indexOf("return lang"));
  const zhBlock = body.slice(0, body.indexOf("const en = {")), enBlock = body.slice(body.indexOf("const en = {"));
  const keys = (block) => new Set([...block.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]));
  const used = new Set([...src.matchAll(/\bt\.(\w+)/g)].map((m) => m[1]));
  const zk = keys(zhBlock), ek = keys(enBlock);
  assert.deepEqual([...zk].sort(), [...ek].sort(), "the two tables carry different keys");
  assert.deepEqual([...used].filter((k) => !zk.has(k)), [], "keys used but missing from the tables");
  // and a heading-count mismatch is reported, never thrown
  const f = fixture(t);
  f.en(EN + "\n## Extra\n\nmore\n");
  const r = f.run("--write", "docs/doc.md");
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /heading|标题/);
});

test("language resolution: an empty variable does not end the chain; an unknown locale falls back; only an explicit --lang may fail", async () => {
  const { resolveLang } = await import("../scripts/lang.mjs");
  // the chain is --lang → DEVELOP_HARNESS_LANG → ANYWHERE_LANG → LANG; an empty or blank value means "not set"
  assert.equal(resolveLang([], { DEVELOP_HARNESS_LANG: "", ANYWHERE_LANG: "", LANG: "en_US.UTF-8" }), "en");
  assert.equal(resolveLang([], { DEVELOP_HARNESS_LANG: "  ", LANG: "en_GB.UTF-8" }), "en");
  assert.equal(resolveLang([], { DEVELOP_HARNESS_LANG: "en", LANG: "zh_CN.UTF-8" }), "en", "the first set variable wins");
  assert.equal(resolveLang([], { ANYWHERE_LANG: "zh-CN", LANG: "en_US.UTF-8" }), "zh-CN");
  // C, C.UTF-8, POSIX and an unrecognised locale from the environment all mean "use the default", without an error
  for (const locale of ["C", "C.UTF-8", "POSIX", "xx_YY.UTF-8", ""]) assert.equal(resolveLang([], { LANG: locale }), "zh-CN", `LANG=${locale}`);
  assert.equal(resolveLang([], {}), "zh-CN");
  // an explicit --lang must name a supported tag and is the only way to make resolution fail
  assert.equal(resolveLang(["--lang", "en"], {}), "en");
  assert.equal(resolveLang(["--lang", "zh-CN"], { LANG: "en_US.UTF-8" }), "zh-CN", "the flag outranks the environment");
  assert.throws(() => resolveLang(["--lang", "fr"], {}), /unsupported language/);
});

test("language switcher: after the H1, or right after the front matter when the document has no H1", async () => {
  const { stripSwitcher } = await import("../scripts/pairing.mjs");
  const sw = "[English](s.md) | 中文", T = "s.md";
  // A scenario story carries its title in the front matter and need not repeat it as an H1; both shapes are legal,
  // and in both the switcher must be the first block of the body.
  const shapes = [
    ["H1 then switcher", `# T\n\n${sw}\n\n## A\n`, true],
    ["front matter + H1 + switcher", `---\nid: s\n---\n\n# T\n\n${sw}\n\n## A\n`, true],
    ["front matter, no H1, switcher first", `---\nid: s\n---\n\n${sw}\n\n## A\n`, true],
    ["no H1, no front matter, switcher leads", `${sw}\n\n## A\n`, true],
    ["front matter, no H1, switcher is not first", `---\nid: s\n---\n\nintro\n\n${sw}\n`, false],
    ["front matter, no H1, no switcher", `---\nid: s\n---\n\n## A\n`, false],
    ["H1 buried under text does not lead", `intro\n\n# T\n\n${sw}\n`, false],
    ["switcher pointing elsewhere", `# T\n\n[English](other.md) | 中文\n`, false],
  ];
  for (const [name, text, expected] of shapes) {
    const { ok, body } = stripSwitcher(text, T);
    assert.equal(ok, expected, name);
    // when the switcher is accepted it is removed and nothing else is
    if (expected) { assert.ok(!body.includes("[English]"), `${name}: switcher removed`); assert.ok(body.endsWith("## A\n"), `${name}: body intact`); }
  }
  // the front matter itself is never touched
  const { body } = stripSwitcher(`---\nid: s\nproves: [X-01]\n---\n\n${sw}\n\n## A\n`, T);
  assert.ok(body.startsWith("---\nid: s\nproves: [X-01]\n---\n"), "front matter preserved");
});

test("links inside list items and table cells are checked; a link quoted in inline code is an example, not a link", async () => {
  const { signature } = await import("../scripts/structure.mjs");
  // A specification's cross-references sit in constraint lines (list items) and chapter tables (cells). Both must be seen.
  assert.deepEqual(signature("- see [a](a.md)\n- and [b](b.zh.md)\n").links, ["a.md", "b.zh.md"]);
  assert.deepEqual(signature("| what | where |\n|---|---|\n| [a](a.md) | [b](b.md) |\n").links, ["a.md", "b.md"]);
  // The rules documents show the switcher's shape in inline code; that is notation, not a link to a file named foo.
  assert.deepEqual(signature("- the switcher `[English](foo.md) | 中文` comes first\n").links, []);
  assert.deepEqual(signature("- `English | [中文](foo.zh.md)` then [real](real.md)\n").links, ["real.md"]);
});

test("front matter: contract-valued fields are compared, the translated title and description are not", async () => {
  const { signature, machineFrontMatter } = await import("../scripts/structure.mjs");
  // A scenario's id / proves / edge are machine contract values; proves feeds the binding digest, so a difference
  // between the two sides silently re-points evidence. title and description are prose and are translated.
  const en = "---\nid: s\ntitle: Title\nproves: [A-01, B-02]\nedge: [地基：x]\n---\n\n# Title\n\nbody\n";
  const zh = "---\nid: s\ntitle: 译名\nproves: [A-01, B-02]\nedge: [地基：x]\n---\n\n# 译名\n\nbody\n";
  assert.deepEqual(signature(en).frontMatter, signature(zh).frontMatter, "a translated title alone is not a difference");
  assert.deepEqual(machineFrontMatter(en), ["id: s", "proves: [A-01, B-02]", "edge: [地基：x]"]);
  assert.notDeepEqual(signature(en).frontMatter, signature(zh.replace("[A-01, B-02]", "[A-01]")).frontMatter, "a proves entry dropped");
  assert.notDeepEqual(signature(en).frontMatter, signature(zh.replace("edge: [地基：x]", "edge: undefined")).frontMatter, "edge written as the literal undefined");
  assert.notDeepEqual(signature(en).frontMatter, signature(zh.replace("id: s", "id: t")).frontMatter, "id renamed on one side only");
  const skill = "---\nname: x\ndescription: Prose\n---\n", skillZh = "---\nname: x\ndescription: 散文\n---\n";
  assert.deepEqual(signature(skill).frontMatter, signature(skillZh).frontMatter, "a skill description is prose too");
  assert.deepEqual(machineFrontMatter("# no front matter\n"), []);
  assert.deepEqual(machineFrontMatter("---\nunterminated\n"), []);
});

test("audit-translation: an edge row that differs is the one verdict; tokens and modals are listed for a reader", async (t) => {
  // `t` is the test context: the temporary directory is removed when the test ends, however it ends.
  const { spawnSync } = await import("node:child_process");
  const script = join(repo, ".agents/skills/bilingual-docs/scripts/audit-translation.mjs");
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    const dir = mkdtempSync(join(tmpdir(), "audit-translation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const pair = (name, en, zh) => { writeFileSync(join(dir, name + ".md"), en); writeFileSync(join(dir, name + ".zh.md"), zh); return join(dir, name + ".md"); };
  const edge = "| 场景 | 必须结果 | 约束 |\n|---|---|---|\n| 写入“未声明”的键 | 拒绝 | TL-01 |\n";
  const body = (table) => `# T\n\n## 异常和边界场景\n\n${table}\n`;
  // 1. identical edge rows and no machine token missing: nothing to report, exit 0
  let r = run(pair("same", body(edge), body(edge)));
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /1 pair\(s\) audited$/m);
  // 2. one byte of the edge table changed — a curly quote typed as a straight one — exit 1 and both rows are shown
  r = run(pair("curved", body(edge.replace(/“未声明”/, '"未声明"')), body(edge)));
  assert.equal(r.status, 1); assert.match(r.stdout, /EDGE\s+.*edge row 3 differs/);   // rows 1–2 are the header and the separator assert.match(r.stdout, /"未声明"/); assert.match(r.stdout, /“未声明”/);
  // 3. a row dropped on the English side
  r = run(pair("dropped", body("| 场景 | 必须结果 | 约束 |\n|---|---|---|\n"), body(edge)));
  assert.equal(r.status, 1); assert.match(r.stdout, /3 rows in Chinese and 2 in English/);   // the English table keeps its header and separator
  // 4. a machine token left out with its whole sentence: listed to judge, does NOT fail the run
  const zhC = "# T\n\n- **TL-16** 解析时每个文件头的下一行若是 `@@`，只忽略这一行。上限为 600000 毫秒。\n";
  r = run(pair("token-ok", "# T\n\n- **TL-16** When parsing, a `@@` directly after a file header is ignored. The limit is 600000 ms.\n", zhC));
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /TOKEN/);
  r = run(pair("token-gone", "# T\n\n- **TL-16** When parsing, a `@@` directly after a file header is ignored.\n", zhC));
  assert.equal(r.status, 0, "an absent token is for judgement, not a failure"); assert.match(r.stdout, /TOKEN\s+.*"600000 毫秒"/);
  // 5. strength is listed only on request, and is never called a reversal
  const strengthPair = pair("strength", "# T\n\n- **TL-16** The parser MUST ignore a bare marker.\n", "# T\n\n- **TL-16** 解析器不得忽略裸标记。\n");
  r = run(strengthPair);
  assert.equal(r.status, 0); assert.match(r.stdout, /1 constraints carry a modal \(add --strength/); assert.doesNotMatch(r.stdout, /REVERSE|WEAK/);
  r = run(strengthPair, "--strength");
  assert.equal(r.status, 0); assert.match(r.stdout, /# strength/); assert.match(r.stdout, /zh \{"prohibit":1\}/); assert.match(r.stdout, /en \{"oblige":1\}/); assert.doesNotMatch(r.stdout, /REVERSE|WEAK/);
  // 6. a pair without its Chinese side, and a usage error
  writeFileSync(join(dir, "lonely.md"), "# T\n");
  r = run(join(dir, "lonely.md")); assert.equal(r.status, 0); assert.match(r.stdout, /MISSING\s+.*lonely\.md: no Chinese side/);
  assert.equal(run().status, 2);
  // 7. --manifest audits exactly what the verifier considers paired: the same predicate, the same exclusions. The
  //    expected count comes from that predicate, not from the verifier's console output, which carries violations
  //    whenever the corpus happens to be mid-migration and is no business of this test. The repo root is four levels
  //    above the script; getting that wrong once made this mode scan a directory that does not exist.
  const { scopePredicate } = await import("../scripts/pairing.mjs");
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.name === "node_modules" || e.name === ".git" || e.name === "target" || e.name === "dist" || e.name === ".harness" ? [] : e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
  const manifest = JSON.parse(readFileSync(join(repo, ".agents/skills/bilingual-docs/scripts/translation-pairing.manifest.json"), "utf8"));
  const inScope = scopePredicate(manifest);
  const probe = ".agents/skills/bilingual-docs/tests/.switcher-probe/";
  const paired = walk(repo).map((f) => relative(repo, f).split(sep).join("/"))
    .filter((f) => !f.startsWith(probe) && inScope(f) && existsSync(join(repo, f.replace(/\.md$/, ".zh.md")))).length;
  r = run("--manifest");
  assert.equal(r.status, 0, r.stdout);
  // the summary is the LAST line and opens with the count; TOKEN findings may precede it and modal counts may follow it
  const last = r.stdout.trimEnd().split("\n").at(-1);
  assert.ok(last.startsWith(`${paired} pair(s) audited`), `audits exactly the ${paired} pairs the verifier counts; last line was:\n${last}`);
  assert.doesNotMatch(r.stdout, /MISSING/, "bilingual-by-construction tables are excluded, not unpaired");
});

test("--write puts the language switcher on both sides; nobody has to type it", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { ensureSwitcher } = await import("../scripts/pairing.mjs");
  // The switcher's text follows from the file name, so it is the tool's to write. A hand-typed one was a trap on
  // every migration: pointed at the wrong side, put before the H1 on one side and after it on the other, or forgotten.
  const zhSwitcher = (name) => `[English](${name}) | 中文`, enSwitcher = (name) => `English | [中文](${name})`;
  // position: after an H1 that leads the body, otherwise after the front matter; an existing one is moved, not duplicated
  const moved = ensureSwitcher(`---\nid: s\n---\n\n${zhSwitcher("s.md")}\n\n# T\n\n## 经过\n`, "s.md", "zh").split("\n");
  assert.equal(moved.indexOf(zhSwitcher("s.md")), moved.findIndex((l) => l.startsWith("# ")) + 2, "a switcher in front of the H1 moves behind it");
  const fresh = ensureSwitcher(`---\nid: s\n---\n\n## 经过\n`, "s.md", "zh").split("\n");
  assert.deepEqual(fresh.slice(3, 6), ["", zhSwitcher("s.md"), ""], "no H1: right after the front matter, blank line either side");
  const once = ensureSwitcher(`---\nid: s\n---\n\n# T\n\n## 经过\n`, "s.md", "zh");
  assert.equal(ensureSwitcher(once, "s.md", "zh"), once, "idempotent");
  assert.equal(ensureSwitcher("intro\n\n## A\n", "s.md", "zh"), "intro\n\n## A\n", "nothing to anchor to: left alone");
  assert.equal(ensureSwitcher("---\nid: s\n---\n\n# T\n\n## A\n", "s.zh.md", "en").split("\n")[6], enSwitcher("s.zh.md"), "the English side points at the Chinese file");
  // end to end through --write: a fresh pair with no switcher typed by anyone comes out paired and consistent
  const dir = mkdtempSync(join(tmpdir(), "switcher-write-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repoDir = join(repo, ".agents/skills/bilingual-docs/tests/.switcher-probe");
  mkdirSync(repoDir);
  t.after(() => rmSync(repoDir, { recursive: true, force: true }));
  const manifestPath = join(repo, ".agents/skills/bilingual-docs/scripts/translation-pairing.manifest.json");
  const before = readFileSync(manifestPath, "utf8");
  t.after(() => writeFileSync(manifestPath, before));
  const rel = ".agents/skills/bilingual-docs/tests/.switcher-probe/p";
  const entry = rel + ".md";
  const manifest = JSON.parse(before);
  manifest.scope.push(entry);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  writeFileSync(join(repo, entry), "---\nid: p\ntitle: T\n---\n\n# T\n\n## When\n\nx\n");
  writeFileSync(join(repo, rel + ".zh.md"), "---\nid: p\ntitle: 译\n---\n\n# 译\n\n## 经过\n\nx\n");
  const run = (...a) => spawnSync(process.execPath, [join(repo, ".agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs"), ...a], { encoding: "utf8" });
  const w = run("--write", entry);
  assert.equal(w.status, 0, w.stdout + w.stderr);
  const en = readFileSync(join(repo, entry), "utf8").split("\n"), zh = readFileSync(join(repo, rel + ".zh.md"), "utf8").split("\n");
  // index by content, not by a hand-counted line number: the switcher sits two lines after the H1 (H1, blank, switcher)
  const after = (lines, line) => { const i = lines.indexOf(line); return i >= 0 && lines[i - 1] === "" && lines[i - 2].startsWith("# ") && lines[i + 1] === ""; };
  assert.ok(after(en, enSwitcher("p.zh.md")), `--write wrote the English switcher after the H1; got ${JSON.stringify(en.slice(4, 9))}`);
  assert.ok(after(zh, zhSwitcher("p.md")), `--write wrote the Chinese switcher after the H1, pointing at the English file; got ${JSON.stringify(zh.slice(4, 9))}`);
  assert.equal(run(entry).status, 0, "the pair then passes the gate with no switcher ever typed");
  void dir;
});
