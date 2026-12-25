/* Output language of the bilingual pairing gate: --lang <tag>, then the LANG-tag environment variables, then zh-CN.
 *
 * Only the prose the gate prints around file names is switched. What it reports — paths, rule ids, counts, exit codes —
 * never depends on the language, so a check result means the same thing on every machine. A fixed default is NOT taken
 * from LANG alone being unset on some developer's shell: the resolution order below is the whole rule. */
const TAGS = ["zh-CN", "en"];

export function resolveLang(args = [], env = process.env) {
  const at = args.indexOf("--lang");
  const fromFlag = at === -1 ? undefined : args[at + 1];
  const raw = fromFlag ?? env.DEVELOP_HARNESS_LANG ?? env.ANYWHERE_LANG ?? env.LANG;
  if (raw === undefined || raw === "C" || raw === "POSIX") return "zh-CN";
  /* Locale spellings differ: zh_CN.UTF-8, zh-CN, en_US.UTF-8, en-GB. The explicit --lang flag must name
   * a supported tag exactly; a locale taken from the environment only has to name a supported language. */
  const [language, region] = String(raw).split(".")[0].split("_")[0].split("-");
  const exact = TAGS.includes(String(raw)) || TAGS.includes(`${language}-${region ?? ""}`.replace(/-$/, ""));
  const byLanguage = TAGS.find((tag) => tag.split("-")[0] === language);
  const tag = fromFlag !== undefined ? (exact ? (TAGS.includes(String(raw)) ? String(raw) : `${language}-${region}`) : undefined)
    : (exact || byLanguage ? (byLanguage ?? String(raw)) : undefined);
  if (tag === undefined && fromFlag === undefined) return "zh-CN";
  if (tag === undefined || !TAGS.includes(tag)) {
    throw new Error(`unsupported language "${raw}"; expected one of: ${TAGS.join(", ")}`);
  }
  return tag;
}

export function withoutLangFlag(args) {
  const at = args.indexOf("--lang");
  return at === -1 ? [...args] : [...args.slice(0, at), ...args.slice(at + 2)];
}
