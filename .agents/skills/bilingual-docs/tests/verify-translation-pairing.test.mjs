/* Behaviour tests for the bilingual pairing gate: the structure reader, the record, and every class of drift the
 * gate must reject. Each case builds a throwaway repository so nothing here reads or writes the real corpus. */
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
