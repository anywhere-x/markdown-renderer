/* Audit English/Chinese pairs for what the pairing gate cannot see: that a translation keeps the machine contract
 * values, and — listed for reading, not judged — the modal vocabulary of every constraint.
 *
 *   node .agents/skills/bilingual-docs/scripts/audit-translation.mjs <english .md> [...]
 *   node .agents/skills/bilingual-docs/scripts/audit-translation.mjs --manifest [--strength]
 *
 * edge table   Rows under `## 异常和边界场景` are machine contract values that scenario `edge:` fields cite by name.
 *              They MUST be byte-identical on both sides. A difference is always an error, and the only finding
 *              that fails the run.
 * coverage     Every machine token of the Chinese side (code spans, constraint ids, numbers with units, quoted
 *              literals, snake_case / CamelCase identifiers) is looked up on the English side. A whole sentence left
 *              out takes its tokens with it. A reported token may be a legitimate rewording — a Chinese placeholder
 *              rendered in English — so each is listed for judgement and does not fail the run.
 * strength     With --strength: every constraint carrying a modal on either side is printed with both sides' modal
 *              vocabulary and any lower-case must/should, for a person to read. Deliberately not a verdict. Strength
 *              is where a translation goes most quietly wrong — 不得 X → MUST X turns a ban into an obligation — and no
 *              pattern can tell a prohibition from a capability (不能), an obligation from a description, or one
 *              clause's modal from its neighbour's. An automated flag on a correct translation is worse than none:
 *              fixing it to silence the tool is how reversals get introduced. Read the clauses, in both languages.
 *
 * Exit 0 when no edge row differs, 1 when one does, 2 on a usage error.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { scopePredicate } from "./pairing.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..", "..");   // scripts -> bilingual-docs -> skills -> .agents -> repo root
const EDGE_HEADING = "## 异常和边界场景";
const SWITCHER = /^[ \t]*\[English\]\([^)]+\) \| 中文[ \t]*$/;
const ANCHOR = /^[ \t]*<a id="[^"]+"><\/a>[ \t]*$/;

/* Modal vocabulary, the same width on both sides so that a correct translation is never listed merely because one
 * language recognises more spellings than the other. Listing only; these never produce a verdict. */
const MODALS = {
  prohibit: { zh: /(?<![能])不得|禁止|不许|不可|不准|不能|不应|不该/g, en: /\bMUST NOT\b|\bSHALL NOT\b|\bmay not\b|\bcannot\b|\bnever\b|\bnot allowed\b|\bforbidden\b|\bprohibited\b|\bdenied\b|\brejected\b|\bdoes not\b|\bdo not\b|\bis not\b|\bare not\b|\bno\b/gi },
  oblige: { zh: /必须|务必|(?<![必相])须(?![为是])|只能|应当|应该|(?<![响相对相适对])应(?![为用])/g, en: /\bMUST\b|\bSHALL\b|\bREQUIRED TO\b|\bhas to\b|\bhave to\b|\bneeds? to\b|\bonly\b/gi },
  allow: { zh: /可以|允许/g, en: /\bMAY\b|\bmay\b|\bcan\b|\bcould\b|\bpermitted\b|\ballows?\b|\ballowed\b/g },
};
/* Lower-case modals inside a constraint body: worth a reader's eye, never an error by themselves. */
const LOWER = /(?<!['"`])\b(must|shall|should not|should)\b(?!['"`])/g;

const clean = (line) => { const s = line.trim(); return !s || SWITCHER.test(s) || ANCHOR.test(s) ? null : s; };
const count = (text, re) => (text.match(re) || []).length;

function edgeRows(text) {
  const out = [];
  let inEdge = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("## ")) { inEdge = line.trim() === EDGE_HEADING; continue; }
    if (inEdge && line.startsWith("|")) out.push(line);
  }
  return out;
}

/* Machine tokens of the Chinese side with the reason each counts as one. The edge table and fenced code are compared
 * byte for byte elsewhere, so they are left out here. */
function machineTokens(text) {
  const tokens = new Map();
  const add = (tok, why) => { if (tok && tok.length >= 2 && !tokens.has(tok)) tokens.set(tok, why); };
  let inEdge = false, inFence = false;
  const body = text.replace(/\r\n/g, "\n").split("\n").filter((l) => {
    if (l.startsWith("```")) inFence = !inFence;
    if (l.startsWith("## ")) inEdge = l.trim() === EDGE_HEADING;
    return !inFence && !inEdge && !ANCHOR.test(l.trim()) && !SWITCHER.test(l.trim());
  }).join("\n");
  for (const c of body.matchAll(/`([^`\n]+)`/g)) {
    for (const t of (c[1] || "").match(/[A-Za-z_][A-Za-z0-9_.:*{}\/<>-]{1,}|[A-Z]{1,3}-\d{2}/g) || []) add(t, "code: " + c[1].slice(0, 40));
  }
  for (const c of body.matchAll(/\b[A-Z]{1,3}-\d{2}\b/g)) add(c[0], "constraint id");
  for (const c of body.matchAll(/(?<![\w.,])\d[\d,]*(?:\s?\d+)?\s?(?:MiB|KiB|ms|秒|字符|字节|行|条|个|次|张|天|分钟|小时|毫秒)(?![\w])/g)) add(c[0], "number + unit");
  for (const c of body.matchAll(/"[a-z][a-z0-9_.:-]{3,}"/g)) add(c[0], "quoted literal");
  for (const c of body.matchAll(/\b[a-z]+(?:_[a-z0-9]+)+\b/g)) add(c[0], "snake_case");
  for (const c of body.matchAll(/\b[A-Z][a-z]+[A-Z][A-Za-z]+\b/g)) add(c[0], "CamelCase");
  return tokens;
}
const UNIT = { "秒": "s|sec(?:onds?)?|ms|minutes?|hours?", "毫秒": "ms|milliseconds?", "分钟": "minutes?|min", "小时": "hours?|h", "天": "days?|d", "字符": "chars?|characters?", "字节": "bytes?|B|bits?", "行": "lines?|rows?|entries?", "条": "entries?|rows?|lines?|records?|items?", "个": "", "次": "times?|attempts?|retries?", "张": "" };
/* "32 字节" may be written "32 bytes", "32-byte" or "32Byte"; the digits and some spelling of the unit must be there. */
function numberPresent(number, unit, english) {
  const alt = UNIT[unit];
  const re = new RegExp("(?<![\\w.,])" + number.replace(/,/g, ",?") + (alt ? "(?:-|\\s)?(?:" + alt + ")" : "(?![\\w])"), "i");
  return re.test(english);
}
const NUMBER_UNIT = /^(\d[\d,]*(?:\s?\d+)?)\s?(MiB|KiB|ms|秒|字符|字节|行|条|个|次|张|天|分钟|小时|毫秒)$/;

/* Constraint blocks: `- **XX-NN** text` plus its indented continuation lines. */
function constraintBlocks(text) {
  const raw = text.replace(/\r\n/g, "\n").split("\n");
  const start = /^ {0,3}- \*\*([A-Z]{1,3}-\d{2})\*\* (.*)$/;
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const m = raw[i].match(start);
    if (!m) continue;
    const body = [m[2]];
    let k = i + 1;
    while (k < raw.length && /^\s{2,}/.test(raw[k]) && !start.test(raw[k])) { const s = clean(raw[k]); if (s) body.push(s); k += 1; }
    out.push({ id: m[1], text: body.join(" "), line: i + 1 });
    i = k - 1;
  }
  return out;
}

/* Every Markdown file under a directory, recursively. */
function allMarkdown(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? allMarkdown(path) : name.endsWith(".md") ? [path] : [];
  });
}

function audit(en, zh, findings, strength) {
  const E = readFileSync(en, "utf8"), Z = readFileSync(zh, "utf8");
  const name = relative(ROOT, en);
  // edge table: the one finding that is a verdict
  const zr = edgeRows(Z), er = edgeRows(E);
  if (zr.length || er.length) {
    if (zr.length !== er.length) findings.push({ kind: "EDGE", text: `${name}: the edge table has ${zr.length} rows in Chinese and ${er.length} in English` });
    else zr.forEach((row, i) => { if (row !== er[i]) findings.push({ kind: "EDGE", text: `${name}: edge row ${i + 1} differs\n         zh: ${row.slice(0, 110)}\n         en: ${er[i].slice(0, 110)}` }); });
  }
  // coverage: tokens to judge
  const flat = E.replace(/\s+/g, " "), squashed = flat.replace(/\s+/g, "");
  for (const [tok, why] of machineTokens(Z)) {
    if (flat.includes(tok)) continue;
    const m = tok.match(NUMBER_UNIT);
    if (m && numberPresent(m[1].replace(/\s/g, ""), m[2], flat)) continue;
    const latin = tok.replace(/[\u4e00-\u9fff]+/g, "");
    if (latin.length >= 2 && squashed.includes(latin)) continue;
    findings.push({ kind: "TOKEN", text: `${name}: "${tok}" is on the Chinese side and absent from the English (${why})` });
  }
  // strength: listed for reading
  const zb = new Map(constraintBlocks(Z).map((c) => [c.id, c]));
  for (const c of constraintBlocks(E)) {
    const z = zb.get(c.id);
    if (!z) continue;
    const side = (text, lang) => Object.fromEntries(Object.entries(MODALS).map(([k, v]) => [k, count(text, v[lang])]).filter(([, n]) => n));
    const zhSide = side(z.text, "zh"), enSide = side(c.text, "en"), lower = [...c.text.matchAll(LOWER)].map((m) => m[1]);
    if (!Object.keys(zhSide).length && !Object.keys(enSide).length && !lower.length) continue;
    strength.push(`${name}:${c.line} ${c.id}\n         zh ${JSON.stringify(zhSide)}  ${z.text.slice(0, 140)}\n         en ${JSON.stringify(enSide)}${lower.length ? ` + lower-case ${lower.join(", ")}` : ""}  ${c.text.slice(0, 140)}`);
  }
}

/* ---- command line ---- */
const args = process.argv.slice(2);
const wantStrength = args.includes("--strength");
const positional = args.filter((a) => !a.startsWith("--"));
let files;
if (args.includes("--manifest")) {
  // One definition of "in scope": the verifier's own predicate, so this tool can never disagree with it about what is paired.
  const manifest = JSON.parse(readFileSync(join(HERE, "translation-pairing.manifest.json"), "utf8"));
  const inScope = scopePredicate(manifest);
  files = allMarkdown(ROOT).map((f) => relative(ROOT, f).split(sep).join("/")).filter(inScope).sort().map((f) => join(ROOT, f));
} else files = positional.map((a) => resolve(a));
if (!files.length) { console.error("usage: audit-translation.mjs <english .md>... | --manifest [--strength]"); process.exit(2); }

const findings = [], strength = [];
for (const en of files) {
  const zh = en.replace(/\.md$/, ".zh.md");
  if (!existsSync(en)) { findings.push({ kind: "MISSING", text: `${relative(ROOT, en)}: no such file` }); continue; }
  if (!existsSync(zh)) { findings.push({ kind: "MISSING", text: `${relative(ROOT, en)}: no Chinese side` }); continue; }
  audit(en, zh, findings, strength);
}
for (const f of findings) console.log(`${f.kind.padEnd(7)} ${f.text}`);
if (wantStrength && strength.length) {
  console.log(`\n# strength — each constraint with the modal vocabulary of both sides. Nothing here is a verdict; read the clauses.\n`);
  for (const s of strength) console.log(s);
}
const edge = findings.filter((f) => f.kind === "EDGE").length, token = findings.filter((f) => f.kind === "TOKEN").length, missing = findings.filter((f) => f.kind === "MISSING").length;
const summary = [];
if (edge) summary.push(`${edge} edge row${edge > 1 ? "s" : ""} differ${edge === 1 ? "s" : ""} (error)`);
if (token) summary.push(`${token} token${token > 1 ? "s" : ""} to judge`);
if (missing) summary.push(`${missing} unpaired`);
console.log(`\n${files.length} pair(s) audited${summary.length ? ": " + summary.join(", ") : ""}${strength.length ? `; ${strength.length} constraints carry a modal${wantStrength ? "" : " (add --strength to list them)"}` : ""}`);
process.exit(edge ? 1 : 0);
