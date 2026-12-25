#!/usr/bin/env node
/* Copy every fenced code block from the Chinese side of a pair onto its English side, in document order.
 *
 * Rule (.agents/skills/bilingual-docs/references/translation-rules.md): fenced code blocks are byte-identical across a pair, comments and
 * placeholders included. A translator who renders a comment inside a fence has broken that rule; this repairs it by
 * taking the Chinese side as the source of truth for fence contents, without touching any prose.
 *
 *   node .agents/skills/bilingual-docs/scripts/sync-code-blocks.mjs <pair…>     rewrite the English side(s) in place
 *   add --check to only report (exit 1 when any pair differs)
 *
 * The two sides MUST have the same number of fences; a different count is a structural error the pairing gate
 * reports, and this tool refuses to guess which block corresponds to which. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anchorOf, metaOf, readAt, scopePredicate, zhOf } from "./pairing.mjs";
import { blocks } from "./structure.mjs";

const root = new URL("../../../..", import.meta.url).pathname;
const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const anchors = args.filter((a) => !a.startsWith("--")).map(anchorOf);
if (!anchors.length) { console.error("usage: sync-code-blocks.mjs <pair…> [--check]"); process.exit(2); }

const fences = (text) => blocks(text).filter((b) => b.type === "code");
const spans = (text) => {
  const src = text.replace(/\r\n/g, "\n").split("\n");
  return fences(text).map((b) => ({ start: b.line, end: b.line + b.text.split("\n").length + 1 }));
};
let changed = 0, differing = 0;
for (const a of anchors) {
  const en = readAt(root, a), zh = readAt(root, zhOf(a));
  if (en === undefined || zh === undefined) { console.error(`${a}: incomplete pair`); process.exit(2); }
  const fz = fences(zh), fe = fences(en);
  if (fz.length !== fe.length) { console.error(`${a}: ${fe.length} code block(s) in English but ${fz.length} in Chinese — fix the structure first`); process.exit(2); }
  const same = fz.every((b, i) => b.info === fe[i].info && b.text === fe[i].text);
  if (same) continue;
  differing++;
  if (checkOnly) continue;
  const lines = en.replace(/\r\n/g, "\n").split("\n");
  // replace from the bottom so earlier offsets stay valid
  const es = spans(en), zs = spans(zh);
  for (let i = es.length - 1; i >= 0; i--) {
    const zLines = zh.replace(/\r\n/g, "\n").split("\n");
    lines.splice(es[i].start, es[i].end - es[i].start, ...zLines.slice(zs[i].start, zs[i].end));
  }
  writeFileSync(join(root, a), lines.join("\n"));
  changed++;
  console.log(`${a}: code blocks taken from ${zhOf(a)}`);
}
if (checkOnly) { console.log(`${differing} pair(s) with differing code blocks`); process.exit(differing ? 1 : 0); }
console.log(`${changed} pair(s) rewritten, ${anchors.length - changed} already identical`);
