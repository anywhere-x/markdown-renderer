#!/usr/bin/env node
/* Bilingual-document pairing gate for this repository. See .agents/skills/bilingual-docs/SKILL.md for the owning contract.
 *
 *   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs                   check every in-scope pair; exit 1 on any violation
 *   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs <pair…>          check only the named pairs (any file of a pair, or its stem)
 *   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --list           report missing / out-of-sync / ok for the whole corpus; never fails
 *   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write <pair…>  record the section hashes of the named pairs you confirmed
 *   add --lang en for English diagnostics (default follows the repository language, zh-CN)
 *
 * A pair is three sibling files: foo.md (English), foo.zh.md (Simplified Chinese) and foo.i18n.yaml (the consistency
 * record). The gate checks pair completeness, the record against the current contents, both language switchers,
 * link locale, and that the two structural signatures match. It cannot judge whether the two sides say the same
 * thing — that is the reviewer's half. The pure logic lives in pairing.mjs beside this file. */
import { readdirSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { resolveLang, withoutLangFlag } from "./lang.mjs";
import { isDocumentLink, signature, slug } from "./structure.mjs";
import { anchorIds, anchorOf, computeRecord, ensureSwitcher, metaOf, parseRecord, readAt, renderRecord, scopePredicate, semanticTarget, stripSwitcher, syncAnchors, zhOf } from "./pairing.mjs";

// scripts/ -> bilingual-docs/ -> skills/ -> .agents/ -> repository root
const root = resolve(import.meta.dirname, "..", "..", "..", "..");
const argv = process.argv.slice(2);
const t = pairingMessages(resolveLang(argv));
const args = withoutLangFlag(argv);
const flags = args.filter((a) => a.startsWith("--"));
const unknown = flags.filter((f) => !["--list", "--write", "--all"].includes(f));
if (unknown.length) fail(t.unknownFlag.replace("{flags}", unknown.join(", ")));
const listMode = flags.includes("--list");
const writeMode = flags.includes("--write");
const allMode = flags.includes("--all");
const anchors = [...new Set(args.filter((a) => !a.startsWith("--")).map(anchorOf))].sort();
if (listMode && (writeMode || anchors.length)) fail(t.listTakesNothing);
if (allMode && !writeMode) fail(t.allOnlyWithWrite);
if (writeMode && !anchors.length && !allMode) fail(t.writeNeedsPairs);

const manifest = JSON.parse(readFileSync(join(root, ".agents/skills/bilingual-docs/scripts/translation-pairing.manifest.json"), "utf8"));
const inScope = scopePredicate(manifest);
const excluded = new Set(manifest.excluded);
const noSourceSwitcher = new Set(manifest.noSourceSwitcher ?? []);
const read = (p) => readAt(root, p);

/** Every Markdown and record file under one in-scope directory. */
function discover(dir, out = [], top = true) {
  if (top && !existsSync(join(root, dir))) return out;   // a scope directory a repository does not have contributes nothing
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = `${dir}${name}`;
    if (statSync(join(root, p)).isDirectory()) discover(`${p}/`, out, false);
    else if (p.endsWith(".md") || p.endsWith(".i18n.yaml")) out.push(p);
  }
  return out;
}
const scopeDirs = manifest.scope.filter((p) => p.endsWith("/"));
const scopeFiles = manifest.scope.filter((p) => !p.endsWith("/"));
const files = anchors.length
  ? anchors.flatMap((a) => [a, zhOf(a), metaOf(a)]).filter((p) => read(p) !== undefined)
  : [...scopeDirs.flatMap((d) => discover(d)), ...scopeFiles].filter((f) => read(f) !== undefined).sort();
const sources = [...new Set(files.filter((f) => f.endsWith(".md") && !f.endsWith(".zh.md")))].sort();
const pairAnchors = new Set([...sources, ...files.filter((f) => f.endsWith(".zh.md")).map((f) => f.replace(/\.zh\.md$/, ".md")), ...files.filter((f) => f.endsWith(".i18n.yaml")).map((f) => f.replace(/\.i18n\.yaml$/, ".md"))]);

for (const a of anchors) {
  if (!inScope(a)) fail(t.notInScope.replace("{file}", a));
  if (![a, zhOf(a), metaOf(a)].some((p) => read(p) !== undefined)) fail(t.namesNoPair.replace("{file}", a));
}
const describe = { headingCountMismatch: (en, zh) => t.headingCountMismatch.replace("{en}", en).replace("{zh}", zh) };

/* ---------- write mode: record the named pairs; never bless a pair you did not name ---------- */
if (writeMode) {
  let written = 0;
  for (const a of sources) {
    if (!inScope(a)) continue;
    const en = read(a);
    const zh = read(zhOf(a));
    if (en === undefined || zh === undefined) {
      if (anchors.length) fail(t.cannotRecord.replace("{file}", a).replace("{missing}", en === undefined ? a : zhOf(a)));
      continue;
    }
    // The language switcher is written on both sides: its text follows from the file name, so it is not left to be
    // typed by hand. It goes after the leading H1, or after the front matter in a document without an H1.
    const en2 = ensureSwitcher(en, zhOf(a), "en");
    const zh2 = ensureSwitcher(zh, a, "zh");
    const synced = syncAnchors(en2, zh2);
    let record;
    try { record = renderRecord(a, computeRecord(en2, synced, describe)); }
    catch (e) { fail(t.cannotRecord.replace("{file}", a).replace("{missing}", e.message)); }
    if (en2 !== en) { writeFileSync(join(root, a), en2); console.log(t.switcherSynced.replace("{file}", a)); }
    if (zh2 !== zh) { writeFileSync(join(root, zhOf(a)), zh2); }
    if (synced !== zh) { writeFileSync(join(root, zhOf(a)), synced); console.log(t.anchorsSynced.replace("{file}", zhOf(a))); }
    if (read(metaOf(a)) !== record) { writeFileSync(join(root, metaOf(a)), record); console.log(t.recorded.replace("{file}", metaOf(a))); written++; }
  }
  console.log(t.recordsWritten.replace("{n}", written));
  process.exit(0);
}

/* ---------- check / list ---------- */
const errors = [];
const state = new Map();
for (const a of sources) if (inScope(a) && read(zhOf(a)) === undefined) { errors.push(t.mustMergeBilingual.replace("{file}", a)); state.set(a, "missing"); }

for (const a of [...pairAnchors].sort()) {
  const enText = read(a);
  const zhText = read(zhOf(a));
  const metaText = read(metaOf(a));
  if (excluded.has(a)) {
    if (zhText !== undefined) errors.push(t.excludedHasTranslation.replace("{file}", zhOf(a)));
    if (metaText !== undefined) errors.push(t.excludedHasRecord.replace("{file}", metaOf(a)));
    continue;
  }
  const missing = [[a, enText], [zhOf(a), zhText], [metaOf(a), metaText]].filter(([, v]) => v === undefined).map(([p]) => p);
  if (missing.length) { errors.push(t.incompletePair.replace("{file}", a).replace("{missing}", missing.join(", "))); state.set(a, "missing"); continue; }

  const record = parseRecord(metaText);
  if (!record) { errors.push(t.malformedRecord.replace("{file}", metaOf(a))); state.set(a, "out-of-sync"); continue; }
  let current;
  try { current = computeRecord(enText, zhText, describe); }
  catch (e) { errors.push(`${a} ↔ ${zhOf(a)}: ${e.message}`); state.set(a, "out-of-sync"); continue; }
  // Record drift is reported, but it must never hide a structural mismatch: a pair whose two sides no longer mirror
  // each other is the worse defect, so the structure checks below always run as well.
  const drift = [];
  for (const [key, h] of current) {
    const prior = record.get(key);
    if (!prior) drift.push(t.sectionUnconfirmed.replace("{key}", key));
    else if (prior.en !== h.en || prior.zh !== h.zh) drift.push(t.sectionChanged.replace("{key}", key).replace("{sides}", ["en", "zh"].filter((s) => prior[s] !== h[s]).join(", ")));
  }
  for (const key of record.keys()) if (!current.has(key)) drift.push(t.sectionGone.replace("{key}", key));
  if (!drift.length && renderRecord(a, current) !== metaText) drift.push(t.notCanonical.replace("{file}", metaOf(a)));
  if (drift.length) { errors.push(...drift.map((d) => `${metaOf(a)}: ${t.outOfSync} — ${d}`)); state.set(a, "out-of-sync"); }

  // Language switchers. The switcher link is the one explicit cross-locale exception, so it is removed from the
  // documents before the link-locale and structure checks.
  const enS = stripSwitcher(enText, zhOf(a));
  const zhS = stripSwitcher(zhText, a);
  if (!zhS.ok) { errors.push(t.zhMissingSwitcher.replace("{file}", zhOf(a)).replace("{target}", a.split("/").pop())); state.set(a, "out-of-sync"); }
  if (!noSourceSwitcher.has(a) && !enS.ok) { errors.push(t.enMissingSwitcher.replace("{file}", a).replace("{target}", zhOf(a).split("/").pop())); state.set(a, "out-of-sync"); }

  const s1 = signature(enS.body);
  const s2 = signature(zhS.body);
  const fields = [["heading", s1.headings, s2.headings], ["code block", s1.code, s2.code], ["table", s1.tables, s2.tables], ["list", s1.lists, s2.lists]];
  for (const [name, l, r] of fields) {
    const i = l.findIndex((v, k) => v !== r[k]);
    if (i !== -1 || l.length !== r.length) {
      const k = i === -1 ? Math.min(l.length, r.length) : i;
      errors.push(t.diverges.replace("{file}", a).replace("{field}", name).replace("{n}", k + 1).replace("{en}", show(l[k])).replace("{zh}", show(r[k])));
      state.set(a, "out-of-sync");
    }
  }
  // Front matter: `title` and `description` are translated; every other field is a contract value and MUST be identical.
  // A scenario's `proves` is what its binding digest is computed from, so a difference here silently re-points evidence.
  const fi = s1.frontMatter.findIndex((v, k) => v !== s2.frontMatter[k]);
  if (fi !== -1 || s1.frontMatter.length !== s2.frontMatter.length) {
    const k = fi === -1 ? Math.min(s1.frontMatter.length, s2.frontMatter.length) : fi;
    errors.push(t.diverges.replace("{file}", a).replace("{field}", t.frontMatterField).replace("{n}", k + 1).replace("{en}", show(s1.frontMatter[k])).replace("{zh}", show(s2.frontMatter[k])));
    state.set(a, "out-of-sync");
  }
  // Links: compare the semantic target so each side may point at its own locale of the same paired document.
  const l1 = s1.links.map(semanticTarget);
  const l2 = s2.links.map(semanticTarget);
  const li = l1.findIndex((v, k) => v !== l2[k]);
  if (li !== -1 || l1.length !== l2.length) {
    const k = li === -1 ? Math.min(l1.length, l2.length) : li;
    errors.push(t.diverges.replace("{file}", a).replace("{field}", t.linkTarget).replace("{n}", k + 1).replace("{en}", show(s1.links[k])).replace("{zh}", show(s2.links[k])));
    state.set(a, "out-of-sync");
  }
  // Locale discipline: a link to an in-scope paired document must use this side's locale.
  s1.links.forEach((target) => { if (isDocumentLink(target) && /\.zh\.md(?=[#?]|$)/.test(target)) { errors.push(t.wrongLocale.replace("{file}", a).replace("{target}", target)); state.set(a, "out-of-sync"); } });
  s2.links.forEach((target) => {
    if (!isDocumentLink(target) || /\.zh\.md(?=[#?]|$)/.test(target) || /^[a-z][a-z0-9+.-]*:/i.test(target)) return;
    const rel = relative(root, resolve(root, dirname(a), target.split(/[?#]/)[0])).split(sep).join("/");
    if (inScope(rel) && read(zhOf(rel)) !== undefined) { errors.push(t.wrongLocale.replace("{file}", zhOf(a)).replace("{target}", target)); state.set(a, "out-of-sync"); }
  });
  // Fragments: a link into a paired document must name an id that document really exposes on the side it points at.
  // The English side's ids are implicit; the Chinese side carries the same ids as explicit anchors (written by --write).
  for (const [side, links] of [[a, s1.links], [zhOf(a), s2.links]]) {
    const isZh = side.endsWith(".zh.md");
    for (const target of links) {
      if (!isDocumentLink(target) || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const [path, fragment] = target.split(/#(.*)/s);
      if (!fragment) continue;
      const rel = relative(root, resolve(root, dirname(side), path.split(/[?#]/)[0])).split(sep).join("/");
      // Validate against the side in the link's own language: a Chinese page that links a paired document must
      // be able to resolve the fragment in that document's Chinese page, an English page in its English page.
      const anchor = isZh ? rel.replace(/\.zh\.md$|\.md$/, ".zh.md") : rel;
      const targetText = read(anchor);
      if (targetText === undefined) continue; // not a paired document (or not yet); out of scope here
      if (!anchorIds(targetText).has(decodeURIComponent(fragment))) {
        errors.push(t.danglingFragment.replace("{file}", side).replace("{target}", target));
        state.set(a, "out-of-sync");
      }
    }
  }
  // The Chinese side must expose every id the English side exposes below the H1; a stale or missing anchor breaks links.
  const enIds = [...anchorIds(enText)].filter((id) => !slugOfH1(enText).includes(id));
  const missingIds = enIds.filter((id) => !anchorIds(zhText).has(id));
  if (missingIds.length) { errors.push(t.missingAnchors.replace("{file}", zhOf(a)).replace("{ids}", missingIds.slice(0, 5).join(", ") + (missingIds.length > 5 ? "…" : ""))); state.set(a, "out-of-sync"); }
  if (!state.has(a)) state.set(a, "ok");
}

/** The implicit id of the document's own H1, which is never linked from inside the corpus and gets no anchor. */
function slugOfH1(text) {
  const h1 = /^# (.+)$/m.exec(text.replace(/\r\n/g, "\n"));
  return h1 ? [slug(h1[1].trim())] : [];
}

if (listMode) {
  const order = { "out-of-sync": 0, missing: 1, ok: 2 };
  for (const [file, status] of [...state.entries()].sort((x, y) => order[x[1]] - order[y[1]] || x[0].localeCompare(y[0]))) console.log(`${status.padEnd(11)} ${file}`);
  const count = (s) => [...state.values()].filter((v) => v === s).length;
  console.log(t.listSummary.replace("{ok}", count("ok")).replace("{sync}", count("out-of-sync")).replace("{missing}", count("missing")).replace("{total}", state.size));
  process.exit(0);
}
if (!errors.length) { console.log(anchors.length ? t.namedPairsOk.replace("{n}", anchors.length) : t.allPairsOk.replace("{n}", state.size)); process.exit(0); }
console.error(t.violated);
for (const e of errors) console.error(`  ${e}`);
process.exit(1);

function show(v) { if (v === undefined) return "nothing"; const s = JSON.stringify(v); return s.length > 60 ? s.slice(0, 60) + "…" : s; }
function fail(msg) { console.error(`${t.prefix} ${msg}`); process.exit(2); }

/* Diagnostics are prose; the gate's verdict never depends on which language reports it. */
function pairingMessages(lang) {
  const zh = {
    prefix: "verify-translation-pairing:",
    unknownFlag: "未知参数：{flags}",
    listTakesNothing: "--list 报告整个语料库，不接受其他参数或路径",
    allOnlyWithWrite: "--all 只能与 --write 一起用",
    writeNeedsPairs: "--write 需要指明确认过的配对（任一文件或词干），或用 --all 重新记录全部完整配对",
    notInScope: "{file} 不在配对范围内（已排除或不在文档语料库内，见 .agents/skills/bilingual-docs/SKILL.md）",
    namesNoPair: "{file} 在磁盘上没有对应配对（三个文件都不存在）",
    cannotRecord: "无法记录 {file}：{missing}",
    recorded: "已记录 {file}",
    recordsWritten: "写入了 {n} 条记录；运行检查以验证这些配对。",
    mustMergeBilingual: "{file}：范围内的文档必须中英同时合入（见 .agents/skills/bilingual-docs/SKILL.md）；请补上对侧文件并记录配对",
    excludedHasTranslation: "{file}：该源文件已排除在配对之外，不得存在译文",
    excludedHasRecord: "{file}：该源文件已排除在配对之外，不得存在一致性记录",
    incompletePair: "{file}：配对不完整——缺 {missing}（配对须整体合入：两种语言加 .i18n.yaml 记录）",
    malformedRecord: "{file}：一致性记录格式错误（应为 `/<分节路径>:` 后跟 `  en: <16 位十六进制>` 与 `  zh: <16 位十六进制>`）",
    sectionUnconfirmed: "分节 {key} 有未经确认的翻译内容",
    sectionChanged: "分节 {key} 自确认后已变更（{sides}）",
    sectionGone: "分节 {key} 已记录，但不再有翻译内容",
    notCanonical: "{file}：不是规范形式（用 --write 重新记录）",
    outOfSync: "未同步",
    zhMissingSwitcher: "{file}：缺少语言切换行——没有指向 {target} 的链接",
    enMissingSwitcher: "{file}：缺少语言切换行——没有指回 {target} 的链接",
    diverges: "{file} ↔ 中文版：第 {n} 个{field}两侧不一致：{en} 对 {zh}",
    linkTarget: "链接目标",
    frontMatterField: "front matter 契约字段",
    wrongLocale: "{file}：链接 {target} 的语言不对；指向范围内配对文档时，英文侧用 .md，中文侧用 .zh.md",
    listSummary: "verify-translation-pairing：{ok} 个一致，{sync} 个未同步，{missing} 个缺失（范围内共 {total} 个）",
    namedPairsOk: "verify-translation-pairing：{n} 个指定配对一致；整库检查仍应在提交前运行。",
    allPairsOk: "verify-translation-pairing：范围内 {n} 个配对全部检查完毕，均一致。",
    anchorsSynced: "已同步锚点 {file}",
    switcherSynced: "已写入语言切换行 {file}",
    danglingFragment: "{file}：链接 {target} 的锚点在目标文档的对应语言版本里不存在",
    missingAnchors: "{file}：缺少英文侧标题对应的锚点：{ids}（运行 --write 自动同步）",
    headingCountMismatch: "英文版有 {en} 个标题，中文版有 {zh} 个",
    violated: "verify-translation-pairing：双语配对规则被违反（见 .agents/skills/bilingual-docs/SKILL.md）：",
  };
  const en = {
    prefix: "verify-translation-pairing:",
    unknownFlag: "unknown flag(s): {flags}",
    listTakesNothing: "--list reports the whole corpus and takes no other flags or paths",
    allOnlyWithWrite: "--all only applies to --write",
    writeNeedsPairs: "--write requires the pair(s) you confirmed (any file of a pair), or --all to re-record every complete pair",
    notInScope: "{file} is not an in-scope pair (excluded or outside the documentation corpus; see .agents/skills/bilingual-docs/SKILL.md)",
    namesNoPair: "{file} names no pair on disk (none of its three files exist)",
    cannotRecord: "cannot record {file}: {missing}",
    recorded: "recorded {file}",
    recordsWritten: "{n} record(s) written; run the check to validate the pairs.",
    mustMergeBilingual: "{file}: in-scope documentation must merge bilingual (.agents/skills/bilingual-docs/SKILL.md); add the counterpart and record the pair",
    excludedHasTranslation: "{file}: its source is excluded from pairing; this translation must not exist",
    excludedHasRecord: "{file}: its source is excluded from pairing; this consistency record must not exist",
    incompletePair: "{file}: incomplete pair — missing {missing} (pairs merge whole: both languages plus the .i18n.yaml record)",
    malformedRecord: "{file}: malformed consistency record (expected `/<section path>:` entries, each followed by `  en: <16-hex>` and `  zh: <16-hex>`)",
    sectionUnconfirmed: "section {key} has unconfirmed translated content",
    sectionChanged: "section {key} changed since confirmation ({sides})",
    sectionGone: "section {key} is recorded but no longer has translated content",
    notCanonical: "{file}: not in canonical form (re-record with --write)",
    outOfSync: "out of sync",
    zhMissingSwitcher: "{file}: missing language switcher — no link to {target}",
    enMissingSwitcher: "{file}: missing language switcher — no link back to {target}",
    diverges: "{file} ↔ Chinese: {field} #{n} diverges between the pair: {en} vs {zh}",
    linkTarget: "link target",
    frontMatterField: "front matter contract field",
    wrongLocale: "{file}: link {target} uses the wrong locale; English uses .md and Chinese uses .zh.md for in-scope paired documents",
    listSummary: "verify-translation-pairing: {ok} ok, {sync} out-of-sync, {missing} missing (of {total} in scope)",
    namedPairsOk: "verify-translation-pairing: {n} named pair(s) consistent; the corpus-wide check still runs before a push.",
    allPairsOk: "verify-translation-pairing: {n} pair(s) checked across all in-scope documentation, all consistent.",
    anchorsSynced: "anchors synced {file}",
    switcherSynced: "wrote the language switcher of {file}",
    danglingFragment: "{file}: link {target} uses a fragment the target document does not expose in that language",
    missingAnchors: "{file}: missing anchors for English headings: {ids} (run --write to sync)",
    headingCountMismatch: "{en} heading(s) in the English side but {zh} in the Chinese side",
    violated: "verify-translation-pairing: bilingual pairing rules violated (see .agents/skills/bilingual-docs/SKILL.md):",
  };
  return lang === "en" ? en : zh;
}
