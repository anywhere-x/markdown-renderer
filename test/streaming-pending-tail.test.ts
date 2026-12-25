/**
 * 流式渲染：未完成语法的判定、脱敏、临时闭合，以及 setContent→append 的续接。
 *
 * 门禁要求：
 * 1. 未完成结构一律不提交（延迟），因此 setContent 之后 append 能把闭合部分接上；
 * 2. 暂存帧不出现半截可点击 URL（链接/图片只留文字，@引用整段隐藏）；
 * 3. 行内代码/强调/数学/autolink 在暂存帧直接呈现终态样式，而不是裸露的 `**`、`$`、`<`；
 * 4. 代码围栏判定支持 ``` 与 ~~~，闭合后正确提交；
 * 5. 代码内的同形文本不被改写；完整内容行为不变。
 */
import { describe, it, expect } from 'vitest';
import { marked } from 'marked';
import Parser from '../src/core/Parser';
import { htmlEscape } from '../src/security/escape';
import type { MarkedExtensionConfig } from '../src/types/options';
import {
  splitTokens,
  isFenceClosed,
  isFenceOpen,
  isTailPending,
  maskUnclosedInlineLink,
  maskUnclosedRefLink,
  maskUnclosedCustomReference,
  prepareInlineTail,
  resolveTentativeTokens,
} from '../src/streaming/tail';

/** 测试内联的"产品侧插件"（新仓库不内置，验证扩展协议下流式行为不变） */
function mathPlugin(): MarkedExtensionConfig[] {
  return [
    {
      name: 'inlineMath',
      level: 'inline',
      start(src: string): number { return src.indexOf('$'); },
      tokenizer(src: string) {
        const match = src.match(/^\$([^$\n]+?)\$/);
        if (match) return { type: 'inlineMath', raw: match[0], text: match[1] } as any;
      },
      renderer(token: any): string {
        return fakeKatex.renderToString(token.text, { displayMode: false });
      },
    },
    {
      name: 'blockMath',
      level: 'block',
      start(src: string): number { return src.indexOf('$$'); },
      tokenizer(src: string) {
        const match = src.match(/^\$\$([\s\S]+?)\$\$/);
        if (match) return { type: 'blockMath', raw: match[0], text: match[1].trim() } as any;
      },
      renderer(token: any): string {
        return `<div class="md-math-block">${fakeKatex.renderToString(token.text, { displayMode: true })}</div>`;
      },
    },
  ];
}

function customReferencePlugin(): MarkedExtensionConfig[] {
  return [
    {
      name: 'customReference',
      level: 'inline',
      start(src: string): number { return src.indexOf('@'); },
      tokenizer(src: string) {
        const match = src.match(/^@([^@]+)@\(([^)]+)\)/);
        if (match) return { type: 'customReference', raw: match[0], text: match[1], href: match[2] } as any;
      },
      renderer(token: any): string {
        return `<span class="md-custom-reference" data-text="${htmlEscape(token.text)}" data-href="${htmlEscape(token.href)}"></span>`;
      },
    },
  ];
}

const FULL_URL = 'https://example.com/really/long/path/with-many-segments?v=1&x=2';
const BT = '`';

const fakeKatex = {
  renderToString: (tex: string, opts?: { displayMode?: boolean }) =>
    `<span class="fake-math" data-display="${opts?.displayMode ? 1 : 0}">${tex}</span>`,
};

function createParser(renderers: any = {}, withMath = false): Parser {
  const extensions = [
    ...customReferencePlugin(),
    ...(withMath ? mathPlugin() : []),
  ];
  return new Parser({ renderers, extensions });
}

const lex = (parser: Parser) => (src: string) => marked.lexer(src, parser.markedOptions);

interface Frame {
  /** 本帧暂存 HTML（与 StreamingController 写入 tentativeDom 的内容一致） */
  tentative: string;
  /** 本帧提交到永久 DOM 的 HTML */
  committed: string;
  /** 本帧结束后仍未提交的原文 */
  incomplete: string;
  /** 本帧产生的资源（代码块/图片/表格等） */
  resources: any[];
}

/**
 * 复刻 StreamingController.append 的状态机（不含 DOM）。
 * 与实现共用 splitTokens / isFenceClosed / resolveTentativeTokens，断言的是真实逻辑。
 */
function runStream(markdown: string, parser: Parser, chunkSize: number, pending = ''): Frame[] {
  const frames: Frame[] = [];
  let incomplete = pending;

  for (let i = 0; i < markdown.length; i += chunkSize) {
    const current = incomplete + markdown.slice(i, i + chunkSize);
    const tokenList = marked.lexer(current, parser.markedOptions);
    const lastToken = tokenList[tokenList.length - 1];

    // 已闭合代码块：整段提交
    if (lastToken?.type === 'code' && isFenceClosed(lastToken.raw)) {
      const committed = parser.parse(tokenList);
      const resources = [...parser.pendingResources];
      incomplete = '';
      frames.push({ tentative: '', committed, incomplete, resources });
      continue;
    }

    const split = splitTokens(tokenList);
    incomplete = current.substring(split.incompleteStartIndex);

    const committed = split.committedTokens.length > 0 ? parser.parse(split.committedTokens) : '';
    const resources = [...parser.pendingResources];
    const tentativeTokens = resolveTentativeTokens(current, split, lex(parser));
    const tentative = tentativeTokens.length > 0 ? parser.parse(tentativeTokens) : '';
    resources.push(...parser.pendingResources);
    frames.push({ tentative, committed, incomplete, resources });
  }
  return frames;
}

/** 复刻 StreamingController.setContent 的归属判定 */
function startContent(content: string, parser: Parser): { complete: string; tentative: string; pending: string } {
  const tokenList = marked.lexer(content, parser.markedOptions);
  const split = splitTokens(tokenList);
  const lastToken = split.tentativeTokens[split.tentativeTokens.length - 1];
  const tail = content.substring(split.incompleteStartIndex);

  if (!isTailPending(tail, lastToken)) {
    return { complete: parser.parse(tokenList), tentative: '', pending: '' };
  }

  const complete = split.committedTokens.length > 0 ? parser.parse(split.committedTokens) : '';
  const tentativeTokens = resolveTentativeTokens(content, split, lex(parser));
  const tentative = tentativeTokens.length > 0 ? parser.parse(tentativeTokens) : '';
  return { complete, tentative, pending: tail };
}

describe('isFenceClosed', () => {
  it('识别 ``` 与 ~~~ 的闭合', () => {
    expect(isFenceClosed('```js\ncode\n```\n')).toBe(true);
    expect(isFenceClosed('~~~js\ncode\n~~~\n')).toBe(true);
    expect(isFenceClosed('  ```js\ncode\n  ```')).toBe(true);
  });

  it('未闭合、闭合过短、缩进代码块都不是闭合围栏', () => {
    expect(isFenceClosed('```js\ncode\n')).toBe(false);
    expect(isFenceClosed('````js\ncode\n```\n')).toBe(false);
    expect(isFenceClosed('~~~js\ncode\n```\n')).toBe(false);
    expect(isFenceClosed('    缩进代码\n')).toBe(false);
  });
});

describe('maskUnclosedInlineLink', () => {
  it('保留链接文字、抹掉语法与 destination，且长度不变', () => {
    const src = `结论见 [官方文档](${FULL_URL}`;
    const masked = maskUnclosedInlineLink(src);

    expect(masked).toHaveLength(src.length);
    expect(masked).toContain('官方文档');
    expect(masked).not.toContain('example.com');
    expect(masked).not.toContain('[');
    expect(masked).not.toContain('(');
  });

  it('图片语法只留 alt 文字', () => {
    const masked = maskUnclosedInlineLink('![架构图](https://cdn.example.com/a/b.png');
    expect(masked).toContain('架构图');
    expect(masked).not.toContain('cdn.example.com');
    expect(masked).not.toContain('!');
  });

  it('刚敲到 `[文字](` 时也只留文字', () => {
    expect(maskUnclosedInlineLink('见 [文档](').trimEnd()).toBe('见  文档');
  });

  it('未闭合 title 一并抹掉', () => {
    const masked = maskUnclosedInlineLink('[文档](https://e.com/a "标题');
    expect(masked).toContain('文档');
    expect(masked).not.toContain('e.com');
    expect(masked).not.toContain('标题');
  });

  it('已闭合链接与裸 URL 原样返回', () => {
    const closed = `[文档](${FULL_URL})`;
    const bare = `见 ${FULL_URL}`;
    expect(maskUnclosedInlineLink(closed)).toBe(closed);
    expect(maskUnclosedInlineLink(bare)).toBe(bare);
  });

  it('不是链接的括号文本不受影响', () => {
    const src = '函数 foo(a';
    expect(maskUnclosedInlineLink(src)).toBe(src);
  });

  it('行内代码内的同形文本不改写，代码之外的正常脱敏', () => {
    const inCode = '`[a](https://e.com/inside`';
    expect(maskUnclosedInlineLink(inCode)).toBe(inCode);

    const masked = maskUnclosedInlineLink('用 `x` 看 [文档](https://e.com/a');
    expect(masked).toContain('文档');
    expect(masked).not.toContain('e.com');
  });

  it('围栏代码内的同形文本不改写', () => {
    const fenced = '```js\n[a](https://e.com/a';
    expect(maskUnclosedInlineLink(fenced)).toBe(fenced);
  });
});

describe('maskUnclosedCustomReference', () => {
  it('@文字@(href 整段隐藏，且不把半截 href 留给人看见', () => {
    const masked = maskUnclosedCustomReference('见 @引用@(https://e.com/x');
    expect(masked).not.toContain('e.com');
    expect(masked).not.toContain('@');
    expect(masked).toHaveLength('见 @引用@(https://e.com/x'.length);
  });

  it('已闭合的引用保持原样', () => {
    const closed = '见 @引用@(https://e.com/x)';
    expect(maskUnclosedCustomReference(closed)).toBe(closed);
  });
});

describe('prepareInlineTail：临时闭合呈现终态样式', () => {
  it('autolink 补 `>`', () => {
    expect(prepareInlineTail('见 <https://e.com/a')).toBe('见 <https://e.com/a>');
  });

  it('行内代码补等长反引号', () => {
    expect(prepareInlineTail('见 ' + BT + 'code 内容')).toBe('见 ' + BT + 'code 内容' + BT);
    const doubled = '见 ' + BT + BT + 'code';
    expect(prepareInlineTail(doubled)).toBe(doubled + BT + BT);
  });

  it('双反引号包住字面反引号时不再补（已闭合）', () => {
    const closed = '见 ' + BT + BT + ' ' + BT + '代码 ' + BT + BT + ' 结束';
    expect(prepareInlineTail(closed)).toBe(closed);
  });

  it('`**` 与 `~~` 补齐（已闭合不动）', () => {
    expect(prepareInlineTail('见 **重点内容')).toBe('见 **重点内容**');
    expect(prepareInlineTail('见 ~~删除线')).toBe('见 ~~删除线~~');
    expect(prepareInlineTail('见 **重点内容**')).toBe('见 **重点内容**');
  });

  it('引用式链接 `[文字][ref` 也只留文字', () => {
    const masked = maskUnclosedRefLink('见 [文字][ref');
    expect(masked).toContain('文字');
    expect(masked).not.toContain('[');
    expect(maskUnclosedRefLink('见 [文字][ref]: https://e.com/x')).toBe('见 [文字][ref]: https://e.com/x');
  });

  it('行内数学补 `$`，`$$` 不当作行内', () => {
    expect(prepareInlineTail('见 $x^2 + y')).toBe('见 $x^2 + y$');
    expect(prepareInlineTail('见 $x^2 + y$')).toBe('见 $x^2 + y$');
  });

  it('普通文本里的单个 `$` 不补成公式（成本 $100）', () => {
    expect(prepareInlineTail('成本 $100')).toBe('成本 $100');
    expect(prepareInlineTail('成本 $100 元')).toBe('成本 $100 元');
  });

  it('多个未完成形态可叠加：链接先脱敏，再补强调', () => {
    const out = prepareInlineTail('见 **粗 [文档](https://e.com/a');
    expect(out).not.toContain('e.com');
    expect(out.trimEnd().endsWith('**')).toBe(true);
  });

  it('代码内的标记不参与配对计数', () => {
    const src = '见 `a**b**c` 后面';
    expect(prepareInlineTail(src)).toBe(src);
  });
});

describe('isTailPending', () => {
  it('行内/块公式/围栏都算未完成', () => {
    expect(isTailPending('见 [文档](https://e.com/a')).toBe(true);
    expect(isTailPending('见 <https://e.com/a')).toBe(true);
    expect(isTailPending('见 `code')).toBe(true);
    expect(isTailPending('见 **粗')).toBe(true);
    expect(isTailPending('见 $x^2')).toBe(true);
    expect(isTailPending('$$\nx^2 + y')).toBe(true);
  });

  it('完整内容是干净的', () => {
    expect(isTailPending('# 标题\n\n完整内容。')).toBe(false);
    expect(isTailPending(`[文档](${FULL_URL})`)).toBe(false);
    expect(isTailPending('见 `code` 结束')).toBe(false);
    expect(isTailPending('见 $x^2$ 结束')).toBe(false);
  });

  it('代码 token 按围栏判定', () => {
    const open = marked.lexer('```js\ncode', { ...marked.defaults })[0];
    const closed = marked.lexer('~~~js\ncode\n~~~\n', { ...marked.defaults })[0];
    expect(isTailPending(open.raw, open)).toBe(true);
    expect(isTailPending(closed.raw, closed)).toBe(false);
  });

  it('缩进代码块永远算完整，不被延迟提交', () => {
    const indented = marked.lexer('    缩进代码\n', { ...marked.defaults })[0];
    expect(indented.type).toBe('code');
    expect(isFenceOpen(indented.raw)).toBe(false);
    expect(isTailPending(indented.raw, indented)).toBe(false);
  });
});

describe('splitTokens', () => {
  it('末尾 space token 归暂存，避免分隔符先提交', () => {
    const split = splitTokens(marked.lexer('a\n\nb', { ...marked.defaults }));
    expect(split.committedTokens.map(t => t.type)).toEqual(['paragraph', 'space']);
    expect(split.tentativeTokens.map(t => t.type)).toEqual(['paragraph']);
    expect(split.incompleteStartIndex).toBe(3);
  });
});

describe('流式 append 路径', () => {
  it('链接：任何一帧都不出现裸 URL，闭合后还原为链接', () => {
    const parser = createParser();
    const frames = runStream(`结论见 [官方文档](${FULL_URL}) 这里继续。\n\n第二段。\n`, parser, 4);

    for (const f of frames) {
      expect(f.tentative).not.toContain('>https://');
      expect(f.tentative).not.toContain('[官方文档](');
    }
    const closed = frames.find(f => f.tentative.includes('>官方文档</a>'));
    expect(closed).toBeDefined();
    expect(closed!.tentative).toContain(`href="${FULL_URL.replace(/&/g, '&amp;')}"`);
  });

  it('链接：外部 renderers.link 不会收到半截 href', () => {
    const calls: Array<{ href: string; text: string }> = [];
    const parser = createParser({
      link: (token: { href: string; text: string }) => {
        calls.push({ href: token.href, text: token.text });
        return `<a data-ext href="${token.href}">${token.text}</a>`;
      },
    });

    const partial = `结论见 [官方文档](${FULL_URL.slice(0, 30)}`;
    const split = splitTokens(marked.lexer(partial, parser.markedOptions));
    parser.parse(resolveTentativeTokens(partial, split, lex(parser)));
    expect(calls).toHaveLength(0);

    runStream(`结论见 [官方文档](${FULL_URL}) 结束\n\n下一段`, parser, 4);
    expect(calls.every(c => c.href === FULL_URL)).toBe(true);
    expect(calls.length).toBeGreaterThan(0);
  });

  it('autolink：scheme 齐备后直接呈现终态链接，不出现转义的 `<`', () => {
    const parser = createParser();
    const frames = runStream('见 <https://example.com/a/b/c> 结束\n\n下一段', parser, 4);

    for (const f of frames) {
      if (f.tentative.includes('https://')) expect(f.tentative).not.toContain('&lt;');
    }
    expect(frames.some(f => f.tentative.includes('<a href="https://example.com/a/b/c">'))).toBe(true);
  });

  it('自定义引用：中段不出现语法外壳与半截 URL', () => {
    const parser = createParser();
    const frames = runStream('见 @引用@(https://e.com/x) 结束\n\n下一段', parser, 3);

    for (const f of frames) {
      // URL 不作为可见文本出现（属性里的 data-href 属于闭合后的终态，允许存在）
      expect(f.tentative).not.toContain('>https://');
      expect(f.tentative).not.toContain('@引用@(');
      if (f.tentative.includes('e.com')) expect(f.tentative).toContain('md-custom-reference');
    }
  });

  it('行内代码/强调：中段直接呈现 <code>/<strong>，不裸露标记', () => {
    const codeParser = createParser();
    const codeFrames = runStream('见 ' + BT + 'code 内容' + BT + ' 结束\n\n下一段', codeParser, 3);
    expect(codeFrames.some(f => f.tentative.includes('<code>code 内容</code>'))).toBe(true);
    for (const f of codeFrames) expect(f.tentative).not.toContain(BT + 'code');

    const boldParser = createParser();
    const boldFrames = runStream('见 **重点内容** 结束\n\n下一段', boldParser, 3);
    expect(boldFrames.some(f => f.tentative.includes('<strong>重点内容</strong>'))).toBe(true);
  });

  it('数学：行内与块级都在中段呈现终态结构', () => {
    const inlineParser = createParser({}, true);
    const inlineFrames = runStream('见 $x^2 + y$ 结束\n\n下一段', inlineParser, 4);
    expect(inlineFrames.some(f => f.tentative.includes('fake-math'))).toBe(true);

    const blockParser = createParser({}, true);
    const blockFrames = runStream('$$\nx^2 + y\n$$\n\n下一段', blockParser, 4);
    expect(blockFrames.some(f => f.tentative.includes('md-math-block'))).toBe(true);
  });

  it('代码围栏：编程语言渲染代码卡片，闭合后整段提交', () => {
    const parser = createParser();
    const frames = runStream('```js\nconst a = 1;\n```\n\n下一段', parser, 5);

    expect(frames.some(f => f.tentative.includes('md-code-box'))).toBe(true);
    const committed = frames.map(f => f.committed).join('');
    expect(committed).toContain('md-code-box');
    expect(frames.some(f => f.resources.some(
      (r: any) => r.type === 'code' && r.code.text.includes('const a = 1;'),
    ))).toBe(true);
  });

  it('~~~ 围栏闭合后同样提交（旧实现恒判未闭合）', () => {
    const parser = createParser();
    const frames = runStream('~~~js\nconst b = 2;\n~~~\n', parser, 6);

    const committed = frames.map(f => f.committed).join('');
    expect(committed).toContain('md-code-box');
    expect(frames[frames.length - 1].incomplete).toBe('');
  });

  it('代码块里的 `[x](y` 原样进入代码资源，不被脱敏', () => {
    const parser = createParser();
    runStream('```js\nconst t = "[a](https://e.com/a', parser, 5);
    expect(parser.pendingResources.some(
      r => r.type === 'code' && r.code.text.includes('[a](https://e.com/a'),
    )).toBe(true);
  });

  it('提交到永久 DOM 的链接完整无损', () => {
    const parser = createParser();
    const frames = runStream(`[文档](${FULL_URL}) 结束\n\n下一段开始`, parser, 4);
    const committed = frames.map(f => f.committed).join('');
    expect(committed).toContain(`href="${FULL_URL.replace(/&/g, '&amp;')}"`);
    expect(committed).toContain('>文档</a>');
  });
});

describe('setContent + appendContent 混用', () => {
  it('半截链接：尾部留待暂存，append 收尾能接上', () => {
    const parser = createParser();
    const head = `结论见 [官方文档](${FULL_URL.slice(0, 30)}`;
    const started = startContent(head, parser);

    expect(started.complete).toBe('');
    expect(started.tentative).toContain('官方文档');
    expect(started.tentative).not.toContain('>https://');

    const frames = runStream(FULL_URL.slice(30) + ') 这里继续。\n\n第二段。', parser, 4, started.pending);
    const all = started.complete + frames.map(f => f.committed).join('') + frames[frames.length - 1].tentative;
    expect(all).toContain(`href="${FULL_URL.replace(/&/g, '&amp;')}"`);
    expect(all).toContain('>官方文档</a>');
  });

  it('未闭合代码围栏：append 补上闭合围栏后整段提交', () => {
    const parser = createParser();
    const head = '```js\nconst a = 1;';
    const started = startContent(head, parser);

    expect(started.complete).toBe('');
    expect(started.tentative).toContain('md-code-box');

    const frames = runStream('\n```\n\n下一段', parser, 4, started.pending);
    const committed = started.complete + frames.map(f => f.committed).join('');
    expect(committed).toContain('md-code-box');
    expect(frames.some(f => f.incomplete === '' && f.committed.includes('md-code-box'))).toBe(true);
  });

  it('未闭合块公式：append 补上 `$$` 后渲染公式', () => {
    const parser = createParser({}, true);
    const head = '$$\nx^2 + y';
    const started = startContent(head, parser);

    expect(started.complete).toBe('');
    expect(started.tentative).toContain('md-math-block');

    const frames = runStream('\n$$\n\n下一段', parser, 4, started.pending);
    const all = started.complete + frames.map(f => f.committed).join('') + frames[frames.length - 1].tentative;
    expect(all).toContain('md-math-block');
    expect(all).not.toContain('$$');
  });

  it('未闭合行内代码：append 补上反引号后渲染 <code>', () => {
    const parser = createParser();
    const head = '见 ' + BT + 'code 内容';
    const started = startContent(head, parser);
    expect(started.tentative).toContain('<code>code 内容</code>');

    const frames = runStream(BT + ' 结束\n\n下一段', parser, 4, started.pending);
    const all = started.complete + frames.map(f => f.committed).join('') + frames[frames.length - 1].tentative;
    expect(all).toContain('<code>code 内容</code>');
  });

  it('内容完整时 setContent 不延迟（常规混用行为不变）', () => {
    const parser = createParser();
    const done = startContent('# 标题\n\n完整内容。', parser);
    expect(done.pending).toBe('');
    expect(done.complete).toContain('<h1>标题</h1>');

    const fenced = startContent('~~~js\nconst a = 1;\n~~~\n', parser);
    expect(fenced.pending).toBe('');
    expect(fenced.complete).toContain('md-code-box');

    // 缩进代码块没有"未闭合"概念，不该被延迟
    const indented = startContent('说明：\n\n    缩进代码\n', parser);
    expect(indented.pending).toBe('');
    expect(indented.complete).toContain('md-code-box');
  });
});

describe('setContent（非流式）语义', () => {
  it('完整内容保持 marked 原样渲染', () => {
    const parser = createParser();
    const html = parser.parse(parser.tokenize(`结论见 [官方文档](${FULL_URL})`));
    expect(html).toContain(`href="${FULL_URL.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('>官方文档</a>');
  });

  it('未闭合内容在非流式路径仍是 marked 原样（脱敏只在暂存帧生效）', () => {
    const parser = createParser();
    const html = parser.parse(parser.tokenize(`结论见 [官方文档](${FULL_URL}`));
    expect(html).toContain('[官方文档](');
    expect(html).toContain('example.com');
  });
});
