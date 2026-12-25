/* Pure pairing logic for the bilingual-document gate: scope, paths, and the consistency record.
 * Kept apart from the CLI so the behaviour tests can import it without running a check, and so there is exactly
 * one implementation of the record format. See .agents/skills/bilingual-docs/SKILL.md for the owning contract. */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ANCHOR, blocks, hash, sections, slug } from "./structure.mjs";

export const zhOf = (a) => a.replace(/\.md$/, ".zh.md");
export const metaOf = (a) => a.replace(/\.md$/, ".i18n.yaml");

/** Normalise one CLI pair argument to its English anchor path: any of the three files or the bare stem. */
export function anchorOf(arg) {
  const p = arg.split("\\").join("/").replace(/^\.\//, "");
  return p.endsWith(".zh.md") ? p.slice(0, -6) + ".md" : p.endsWith(".i18n.yaml") ? p.slice(0, -10) + ".md" : p.endsWith(".md") ? p : p + ".md";
}

/** Build the in-scope predicate from a manifest. A scope entry is a directory (trailing `/`) or one exact file. */
export function scopePredicate(manifest) {
  const dirs = manifest.scope.filter((p) => p.endsWith("/"));
  const files = new Set(manifest.scope.filter((p) => !p.endsWith("/")));
  const excluded = new Set(manifest.excluded);
  return (file) => file.endsWith(".md") && !file.endsWith(".zh.md") && !excluded.has(file) && (files.has(file) || dirs.some((d) => file.startsWith(d)));
}

export function readAt(root, p) {
  const abs = join(root, p);
  return existsSync(abs) && statSync(abs).isFile() ? readFileSync(abs, "utf8") : undefined;
}

const KEY = /^(\/\S*):$/;
const ROW = /^ {2}(en|zh): ([0-9a-f]{16})$/;

/** Compute the record for one pair: one entry per heading section that still has language-specific prose. */
export function computeRecord(en, zh, describe) {
  const left = sections(en);
  const right = sections(zh);
  if (left.length !== right.length) throw new Error(describe.headingCountMismatch(left.length - 1, right.length - 1));
  const record = new Map();
  const ancestors = [];
  const seen = new Set();
  for (const [i, l] of left.entries()) {
    const r = right[i];
    let path = "/";
    if (l.heading) {
      while ((ancestors.at(-1)?.depth ?? 0) >= l.heading.depth) ancestors.pop();
      ancestors.push({ depth: l.heading.depth, slug: slug(l.heading.text) });
      path = `/${ancestors.map((a) => a.slug).join("/")}`;
    }
    let key = path;
    for (let n = 2; seen.has(key); n++) key = `${path}~${n}`;
    seen.add(key);
    if (l.prose.length === 0 && r.prose.length === 0) continue;
    record.set(key, { en: hash(l.prose.join("\n")), zh: hash(r.prose.join("\n")) });
  }
  return record;
}

/** Parse a consistency record; `undefined` when it is malformed, duplicated or truncated. */
export function parseRecord(text) {
  const record = new Map();
  const lines = text.split("\n").filter((l) => l !== "" && !l.startsWith("#"));
  for (let i = 0; i < lines.length; i += 3) {
    const key = KEY.exec(lines[i] ?? "")?.[1];
    const en = ROW.exec(lines[i + 1] ?? "");
    const zh = ROW.exec(lines[i + 2] ?? "");
    if (!key || record.has(key) || en?.[1] !== "en" || zh?.[1] !== "zh" || !en[2] || !zh[2]) return undefined;
    record.set(key, { en: en[2], zh: zh[2] });
  }
  return record;
}

/** Render the canonical record text with exactly one trailing newline. */
export function renderRecord(anchor, record) {
  return [
    `# Bilingual-pair consistency record for ${anchor} (.agents/skills/bilingual-docs/SKILL.md): per heading section,`,
    `# a hash of its English and Chinese prose outside code blocks.`,
    `# After editing either side, bring the other along and re-record with:`,
    `#   node .agents/skills/bilingual-docs/scripts/verify-translation-pairing.mjs --write ${anchor}`,
    ...[...record].flatMap(([key, h]) => [`${key}:`, `  en: ${h.en}`, `  zh: ${h.zh}`]),
    "",
  ].join("\n");
}

/** Find the language switcher: right after the H1, or — in a document that has no H1 — right after the front matter and
 * before the first heading. Returns the document with the switcher paragraph removed when found.
 *
 * A scenario story carries its title in the front matter and need not repeat it as an H1, so "after the H1" alone would
 * rule out a legal document shape. The switcher must be the first block of the body either way. */
export function stripSwitcher(text, target) {
  const body = text.replace(/\r\n/g, "\n");
  const frontMatter = /^---\n[\s\S]*?\n---\n/.exec(body);
  const afterFrontMatter = frontMatter ? frontMatter[0].length : 0;
  const h1 = /^# .+\n/m.exec(body);
  // the body starts after the front matter; an H1 counts only when it is the first block after it
  // an H1 leads the body when nothing but whitespace sits between the front matter (or the start) and it
  const h1Leads = !!h1 && !body.slice(afterFrontMatter, h1.index).trim();
  const head = h1Leads ? body.slice(0, h1.index + h1[0].length) : body.slice(0, afterFrontMatter);
  const rest = body.slice(head.length);
  // the first block after the head: either after a blank line, or — when the head is empty — the opening line itself
  const para = /^\s*\n((?:[^\n]+\n)+)/.exec(rest)?.[1] ?? (head === "" ? /^((?:[^\n]+\n)+)/.exec(rest)?.[1] ?? "" : "");
  const trimmed = para.trim();
  const name = target.split("/").pop();
  const ok = trimmed === `[English](${name}) | 中文` || trimmed === `English | [中文](${name})`;
  return { ok, body: ok ? head + rest.replace(para, "") : body };
}

/** Semantic link target: the two sides may point at their own locale of the same paired document. */
export const semanticTarget = (target) => target.replace(/\.zh\.md(?=[#?]|$)/, ".md");

/**
 * Give each non-H1 heading of the Chinese side the English side's implicit id as an explicit anchor, so a link
 * fragment written once in English resolves in both languages. Headings correspond by position, which the gate
 * already requires to match. Ids follow GitHub's rule for repeated headings (`use`, `use-1`, `use-2`, …), computed
 * over the English side, so the Chinese page exposes exactly the ids the English page exposes implicitly.
 *
 * The work is two passes on stable texts. Stripping removes an anchor line together with the blank line this
 * function itself inserted after it, which returns the document to the text it had before insertion — that is
 * what makes a second run a no-op. A heading whose own text already slugifies to its id gets no anchor.
 * @returns The synchronised Chinese text, or the input unchanged when nothing needs adding or removing.
 */
export function syncAnchors(en, zh) {
  const lines = zh.replace(/\r\n/g, "\n").split("\n");
  const clean = [];
  for (let i = 0; i < lines.length; i++) {
    if (ANCHOR.test(lines[i])) { if (lines[i + 1] === "") i++; continue; }
    clean.push(lines[i]);
  }
  const stripped = clean.join("\n");
  const left = implicitIds(en);
  if (left.length !== implicitIds(stripped).length) return zh; // headings do not correspond; leave the text alone
  const wanted = anchorsNeeded(en, stripped);
  if (!wanted.size) return stripped === zh ? zh : stripped;
  const out = [];
  for (const [n, line] of clean.entries()) {
    if (wanted.has(n)) out.push(`<a id="${wanted.get(n)}"></a>`, "");
    out.push(line);
  }
  return out.join("\n");
}

/** The language switcher line of one side. Its text follows from the file name alone: nothing in it is a judgement,
 * so it is written by --write rather than by hand.
 * @param target The file the switcher points at: the OTHER side of the pair.
 * @param side "en" renders `English | [中文](target)`; "zh" renders `[English](target) | 中文`. */
export function switcherLine(target, side) {
  const name = target.split("/").pop();
  return side === "en" ? `English | [中文](${name})` : `[English](${name}) | 中文`;
}

/** Insert the language switcher where the gate looks for it: right after an H1 that leads the body, otherwise right
 * after the front matter. An existing switcher is moved to that position, never duplicated.
 * @returns The text with the switcher in place, or the input unchanged when it is already there. */
export function ensureSwitcher(text, target, side) {
  const line = switcherLine(target, side);
  // drop every existing switcher line (and the blank line that followed it), keeping all other lines; whether an H1
  // leads the body is judged on what remains, so a switcher sitting in front of the H1 is moved behind it
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === line) { if (lines[i + 1] === "") i += 1; continue; }
    kept.push(lines[i]);
  }
  const closing = kept[0] === "---" ? kept.indexOf("---", 1) : -1;   // last line of the front matter
  const h1 = kept.findIndex((l) => l.startsWith("# "));
  const h1Leads = h1 >= 0 && kept.slice(closing + 1, h1).every((l) => l === "");
  // the switcher goes after the leading H1, otherwise after the front matter; with neither there is nothing to anchor to
  const anchorLine = h1Leads ? h1 : closing;
  if (anchorLine < 0) return text;
  const out = [...kept.slice(0, anchorLine + 1), "", line, ""];
  const rest = kept.slice(anchorLine + 1);
  while (rest.length && rest[0] === "") rest.shift();
  return [...out, ...rest].join("\n");
}

/** GitHub's implicit ids for every heading of a document, in order: the slug, then `-1`, `-2`, … for repeats. */
export function implicitIds(text) {
  const seen = new Map();
  const ids = [];
  for (const b of blocks(text)) if (b.type === "heading") {
    const base = slug(b.text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    ids.push({ line: b.line, depth: b.depth, id: n ? `${base}-${n}` : base });
  }
  return ids;
}

/** line number in the anchor-free Chinese text → the English id its heading must carry. */
function anchorsNeeded(en, cleanZh) {
  const left = implicitIds(en);
  const right = implicitIds(cleanZh);
  if (left.length !== right.length) return new Map();
  const wanted = new Map();
  left.forEach((l, i) => {
    const r = right[i];
    if (r && r.depth > 1 && l.id !== r.id) wanted.set(r.line, l.id);
  });
  return wanted;
}

/** Every id a fragment can target in this document: each heading's implicit id plus its explicit anchor. */
export function anchorIds(text) {
  const ids = new Set(implicitIds(text).map((h) => h.id));
  for (const b of blocks(text)) if (b.type === "heading" && b.anchor) ids.add(b.anchor);
  return ids;
}
