import type { Token } from 'marked';

/**
 * 流式尾部的纯函数：token 切分 + 未完成语法的判定与"这一帧的渲染文本"。
 * 与 DOM 无关，StreamingController 与 ResourceManager 共用同一套判定。
 *
 * 设计分三层，互不越界：
 * 1. 延迟提交（确定性）：尾部还有未完成结构时不进永久 DOM，等下一分块补完再提交；
 *    这也是 setContent → appendContent 能续接的前提。
 * 2. 等长脱敏（不产生半截可点击 URL）：链接/图片只留文字，自定义引用整段隐藏
 *    （其终态本就不可见），且不把半截 href 交给组件。
 * 3. 临时闭合（与终态同形）：autolink 补 `>`、行内代码补反引号、`**`/`~~` 补标记、
 *    `$` 补 `$`、`$$` 补 `$$`。属于启发式，只作用于这一帧，不改状态。
 *    不猜单 `*`/`_`（自然文本误判风险高），不处理表格与 HTML 标签。
 */

export interface TailSplit {
  /** 可以提交到永久 DOM 的 token */
  committedTokens: Token[];
  /** 每帧清除重绘的暂存 token */
  tentativeTokens: Token[];
  /** 暂存原文在整段内容中的起始下标 */
  incompleteStartIndex: number;
}

/**
 * 切分"已提交 / 暂存"：最后一个非 space 块及其后的空白留在暂存区。
 * 末尾的 space token 必须跟着暂存走，否则会先把分隔符提交到永久 DOM，
 * 后续块追加时与上一个块粘连（代码块闭合时尤其明显）。
 */
export function splitTokens(tokenList: Token[]): TailSplit {
  let nodeIndex = 0;
  let hasContentBefore = false;
  let beforeLength = 0;
  let incompleteStartIndex = 0;

  for (let i = 0, l = tokenList.length; i < l; i++) {
    const token = tokenList[i];
    if (hasContentBefore && token.type === 'space') {
      beforeLength += token.raw.length;
    } else {
      hasContentBefore = true;
      incompleteStartIndex += beforeLength;
      beforeLength = token.raw.length;
      nodeIndex = i;
    }
  }

  return {
    committedTokens: nodeIndex > 0 ? tokenList.slice(0, nodeIndex) : [],
    tentativeTokens: tokenList.slice(nodeIndex),
    incompleteStartIndex,
  };
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/**
 * 代码块原文是否已闭合。``` 与 ~~~ 都支持，闭合围栏不短于开启围栏。
 * 旧实现只认反引号，导致 `~~~` 围栏恒判为未闭合（`~~~mermaid` 永远显示"内容准备中"）。
 */
export function isFenceClosed(raw: string): boolean {
  const lines = raw.split('\n').filter(line => line.trim() !== '');
  if (lines.length < 2) return false;

  const open = lines[0].match(FENCE_OPEN);
  if (!open) return false;

  const close = lines[lines.length - 1].match(FENCE_CLOSE);
  if (!close) return false;

  return close[1][0] === open[1][0] && close[1].length >= open[1].length;
}

/**
 * 代码块是否是"未闭合的围栏"。
 * 缩进代码块（4 空格/制表符）本身没有闭合概念，永远算完整，不能当作未完成而延迟提交。
 */
export function isFenceOpen(raw: string): boolean {
  const firstLine = raw.split('\n').find(line => line.trim() !== '');
  if (!firstLine || !FENCE_OPEN.test(firstLine)) return false;
  return !isFenceClosed(raw);
}

/** 命中位置之前反引号不成对 ⇒ 位于行内代码/围栏内部，不要改写 */
function insideCodeSpan(text: string, index: number): boolean {
  return ((text.slice(0, index).match(/`/g) || []).length & 1) === 1;
}

/** 在尾部空白之前插入标记，避免标记落进尾部空格/换行之后 */
function insertBeforeTrailingSpace(text: string, marker: string): string {
  const trailing = /[ \t\n]*$/.exec(text);
  const at = text.length - (trailing ? trailing[0].length : 0);
  return text.slice(0, at) + marker + text.slice(at);
}

/** 把已闭合的行内代码替换为等长空白，供强调/数学做配对计数 */
function blankCodeSpans(text: string): string {
  return text.replace(/(`+)[\s\S]*?\1/g, match => ' '.repeat(match.length));
}

function countOccurrences(text: string, mark: string): number {
  let count = 0;
  let from = 0;
  let at = text.indexOf(mark, from);
  while (at !== -1) {
    count++;
    from = at + mark.length;
    at = text.indexOf(mark, from);
  }
  return count;
}

/**
 * 尾部：`[文字](destination` 或 `![文字](destination`，一路延伸到文本末尾且始终没有右括号。
 * destination 不含空白/括号/反引号；之后只允许可选的（可能未闭合的）title 与行尾空白。
 */
const UNCLOSED_LINK_TAIL =
  /(!?)\[([^\[\]\n]*)\]\(([^()\s`\n]*)(?:[ \t]+(?:"[^"\n]*|'[^'\n]*))?[ \t\n]*$/;

/**
 * 把"尚未闭合的行内链接 / 图片"等长脱敏成空白，只保留链接文字。
 *
 * marked 对 `[文字](url` 不会产出 link token，而 GFM 又会把结尾裸 URL 变成自动链接，
 * 于是暂存区会显示 `[文字](` + 一整条可点击 URL。等长替换后字符数不变，
 * 调用方可以用它重新 lex 出这一帧的 token，同时继续用原文维护累积状态。
 */
export function maskUnclosedInlineLink(text: string): string {
  const match = UNCLOSED_LINK_TAIL.exec(text);
  if (!match) return text;
  if (insideCodeSpan(text, match.index)) return text;

  const textStart = match.index + match[0].indexOf('[') + 1;
  const blank = ' '.repeat(match[0].length);
  const offset = textStart - match.index;
  const masked = blank.slice(0, offset) + match[2] + blank.slice(offset + match[2].length);
  return text.slice(0, match.index) + masked + text.slice(match.index + match[0].length);
}

/** 尾部：引用式链接 `[文字][ref`（定义可能在后文才到达） */
const UNCLOSED_REF_LINK_TAIL = /(!?)\[([^\[\]\n]*)\]\[([^\[\]\n]*)[ \t\n]*$/;

/**
 * 引用式链接未闭合：同样只留文字。它的终态取决于后文是否给出 `[ref]: url` 定义，
 * 但两种终态都以链接文字呈现，所以暂存帧保留文字即可。
 */
export function maskUnclosedRefLink(text: string): string {
  const match = UNCLOSED_REF_LINK_TAIL.exec(text);
  if (!match) return text;
  if (insideCodeSpan(text, match.index)) return text;

  const textStart = match.index + match[0].indexOf('[') + 1;
  const blank = ' '.repeat(match[0].length);
  const offset = textStart - match.index;
  const masked = blank.slice(0, offset) + match[2] + blank.slice(offset + match[2].length);
  return text.slice(0, match.index) + masked + text.slice(match.index + match[0].length);
}

/** 尾部：未闭合的自定义引用 `@文字@(href`（终态渲染为不可见的引用组件） */
const UNCLOSED_REFERENCE_TAIL = /@([^@\n]+)@\(([^)\n]*)[ \t\n]*$/;

/**
 * 未闭合的自定义引用整段脱敏：终态是不可见的引用组件，流式中不该出现语法外壳；
 * 更重要的是不能把半截 href 交给组件去加载资源。
 */
export function maskUnclosedCustomReference(text: string): string {
  const match = UNCLOSED_REFERENCE_TAIL.exec(text);
  if (!match) return text;
  if (insideCodeSpan(text, match.index)) return text;
  return text.slice(0, match.index) + ' '.repeat(match[0].length);
}

/** 尾部：未闭合的 autolink `<https://…` */
const UNCLOSED_AUTOLINK_TAIL = /<([a-z][a-z0-9+.-]*:[^\s<>`]*)[ \t\n]*$/i;

function closeAutolink(text: string): string {
  const match = UNCLOSED_AUTOLINK_TAIL.exec(text);
  if (!match || insideCodeSpan(text, match.index)) return text;
  return insertBeforeTrailingSpace(text, '>');
}

/**
 * 尾部：未闭合的行内代码，补上与开启标记等长的反引号。
 * 按 run 逐个配平（两反引号可以包住一个字面反引号），三反引号及以上是围栏标记，不参与。
 */
function closeInlineCode(text: string): string {
  let open: string | null = null;
  const runs = text.match(/`+/g) || [];
  for (const run of runs) {
    if (run.length >= 3) continue;
    if (!open) open = run;
    else if (open === run) open = null;
  }
  return open ? insertBeforeTrailingSpace(text, open) : text;
}

/** 尾部：未闭合的 `**` / `~~`，补齐标记（单 `*`/`_` 不猜） */
function closeEmphasis(text: string): string {
  const probe = blankCodeSpans(text);
  if (probe.includes('***')) return text;

  let out = text;
  for (const mark of ['**', '~~']) {
    if ((countOccurrences(probe, mark) & 1) === 1) out = insertBeforeTrailingSpace(out, mark);
  }
  return out;
}

/**
 * 尾部：未闭合的行内数学 `$…$`（`$$` 由块级处理）。
 * 只在片段确实像公式时才补 `$`：单个 `$` 出现在「成本 $100」这类文本里太常见，
 * 误补会把正常文本渲染成公式，代价远大于"晚一帧再变公式"。
 */
const MATHISH = /[\\^_{}]/;

function closeInlineMath(text: string): string {
  const probe = blankCodeSpans(text).replace(/\$\$/g, '  ');
  if ((countOccurrences(probe, '$') & 1) !== 1) return text;

  const open = probe.lastIndexOf('$');
  if (!MATHISH.test(probe.slice(open))) return text;

  return insertBeforeTrailingSpace(text, '$');
}

/** 尾部：未闭合的块级数学 `$$…` */
function isBlockMathOpen(tail: string): boolean {
  const trimmed = tail.replace(/^[ \t\n]+/, '');
  if (!trimmed.startsWith('$$')) return false;
  return countOccurrences(trimmed, '$$') === 1;
}

/** 行内层：先脱敏（等长），再临时闭合（与终态同形） */
export function prepareInlineTail(text: string): string {
  let out = maskUnclosedInlineLink(text);
  out = maskUnclosedRefLink(out);
  out = maskUnclosedCustomReference(out);
  out = closeAutolink(out);
  out = closeInlineCode(out);
  out = closeEmphasis(out);
  out = closeInlineMath(out);
  return out;
}

export type PendingTailKind = 'blockMath' | 'inline';

/**
 * 尾部未完成结构的类型（不含围栏，围栏由 token 类型单独判定）。
 * 代码块与 HTML 块不做行内处理：前者有自己的 loading/代码卡片渲染，后者固定走转义。
 */
export function pendingTailKind(tail: string, lastToken?: Token): PendingTailKind | null {
  if (lastToken?.type === 'code' || lastToken?.type === 'html') return null;
  if (isBlockMathOpen(tail)) return 'blockMath';
  return prepareInlineTail(tail) !== tail ? 'inline' : null;
}

/**
 * 这块内容尾部是否还有未完成结构（决定能否提交）。
 * 覆盖：未闭合围栏、未闭合块公式、以及所有行内未完成形态。
 */
export function isTailPending(tail: string, lastToken?: Token): boolean {
  if (lastToken?.type === 'code') return isFenceOpen(lastToken.raw);
  return pendingTailKind(tail, lastToken) !== null;
}

export type Lexer = (src: string) => Token[];

/**
 * 解析这一帧要渲染的暂存 token。
 *
 * 命中未完成行内语法 / 块公式时，用"补齐后的内容"重新 lex 一次再切分——只在渲染层面生效，
 * 调用方的 _incompleteContent 与已提交 token 仍从原文取，闭合后完整地走渲染器
 * （包括外部注册的 renderers.link）。未闭合围栏不在这里处理：直接交给代码块渲染路径
 * （普通语言渲染代码卡片，注册了组件的语言渲染 loading）。
 */
export function resolveTentativeTokens(content: string, split: TailSplit, lex: Lexer): Token[] {
  const lastToken = split.tentativeTokens[split.tentativeTokens.length - 1];
  if (!lastToken) return split.tentativeTokens;

  const tail = content.slice(split.incompleteStartIndex);
  const kind = pendingTailKind(tail, lastToken);
  if (!kind) return split.tentativeTokens;

  const prepared = kind === 'blockMath' ? insertBeforeTrailingSpace(tail, '$$') : prepareInlineTail(tail);
  if (prepared === tail) return split.tentativeTokens;

  return splitTokens(lex(content.slice(0, split.incompleteStartIndex) + prepared)).tentativeTokens;
}
