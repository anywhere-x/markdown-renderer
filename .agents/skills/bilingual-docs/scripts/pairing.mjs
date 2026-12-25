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

/** Find the language switcher right after the H1. Returns the document with the switcher paragraph removed when found. */
export function stripSwitcher(text, target) {
  const body = text.replace(/\r\n/g, "\n");
  const h1 = /^(# .+)\n/m.exec(body);
  if (!h1) return { ok: false, body };
  const head = body.slice(0, h1.index + h1[0].length);
  const rest = body.slice(h1.index + h1[0].length);
  const para = /^\s*\n((?:[^\n]+\n)+)/.exec(rest)?.[1] ?? "";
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
