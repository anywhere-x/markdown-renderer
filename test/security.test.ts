/**
 * 安全回归门禁：恶意 Markdown（模型输出 / 工作区文件内容）渲染后，
 * 产出的 HTML 字符串不得包含可执行的标签、事件属性或危险 scheme。
 * 该 HTML 字符串即 StreamingController 写入 innerHTML 的内容，
 * 字符串安全 ⇒ DOM 无脚本执行面。
 */
import { describe, it, expect } from 'vitest';
import Parser from '../src/core/Parser';
import { htmlEscape } from '../src/security/escape';
import { safeUrl } from '../src/security/url';
import type { MarkedExtensionConfig } from '../src/types/options';

const PAYLOAD = '<img src=x onerror=alert(1)>';

/** 测试内联的"产品侧插件"：数学语法（验证扩展协议不破坏安全门禁） */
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
        return `<span class="fake-math">${htmlEscape(token.text)}</span>`;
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
        return `<div class="fake-math-block">${htmlEscape(token.text)}</div>`;
      },
    },
  ];
}

/** 测试内联的"产品侧插件"：自定义引用 */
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

function createParser(renderers: any = {}, withMath = false): Parser {
  const extensions = [
    ...customReferencePlugin(),
    ...(withMath ? mathPlugin() : []),
  ];
  return new Parser({ renderers, extensions });
}

function render(parser: Parser, markdown: string): string {
  return parser.parse(parser.tokenize(markdown));
}

/**
 * 断言 HTML 无可执行注入面。
 * payload 被转义后不产生裸 '<'，因此字符串中所有真实标签均为库自身生成；
 * 对每个真实标签剥离引号属性值后，不得残留事件属性或危险 scheme。
 */
function expectNoExecutableHtml(html: string): void {
  const tags = html.match(/<[^>]*>/g) || [];
  for (const tag of tags) {
    const stripped = tag
      .replace(/=\s*"[^"]*"/g, '=""')
      .replace(/=\s*'[^']*'/g, "=''");
    expect(stripped, `可疑标签: ${tag}`).not.toMatch(/^<(script|iframe|object|embed|svg|img|form)\b/i);
    expect(stripped, `可疑标签: ${tag}`).not.toMatch(/\son[a-z]+\s*=/i);
    expect(stripped, `可疑标签: ${tag}`).not.toMatch(/=\s*["']?\s*(javascript|vbscript|file):/i);
  }
}

describe('html token（块级 / 行内原始 HTML）', () => {
  it('块级 <img onerror> 被转义为文本', () => {
    const html = render(createParser(), PAYLOAD);
    expect(html).toContain('&lt;img');
    expectNoExecutableHtml(html);
  });

  it('段落内行内 HTML 被转义', () => {
    const html = render(createParser(), `hello ${PAYLOAD} world`);
    expect(html).toContain('&lt;img');
    expectNoExecutableHtml(html);
  });
});

describe('link href scheme 白名单', () => {
  it('javascript: 链接只保留文字', () => {
    const html = render(createParser(), '[x](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('x');
    expectNoExecutableHtml(html);
  });

  it('data: / vbscript: 同样被拦截', () => {
    expect(render(createParser(), '[x](data:text/html,<script>)')).not.toContain('data:');
    expect(render(createParser(), '[x](vbscript:msgbox)')).not.toContain('vbscript:');
  });

  it('空白/控制字符绕过被拦截（jav\\tascript:）', () => {
    const html = render(createParser(), '[x](jav\tascript:alert(1))');
    expect(html).not.toContain('avascript:');
    expectNoExecutableHtml(html);
  });

  it('http/https/mailto/tel 与相对路径放行', () => {
    expect(render(createParser(), '[x](https://e.com/a)')).toContain('href="https://e.com/a"');
    expect(render(createParser(), '[x](mailto:a@b.c)')).toContain('href="mailto:a@b.c"');
    expect(render(createParser(), '[x](/rel/path)')).toContain('href="/rel/path"');
    expect(render(createParser(), '[x](#anchor)')).toContain('href="#anchor"');
  });

  it('safeUrl 单元行为', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl(' jav\tascript:alert(1)')).toBeNull();
    expect(safeUrl('https://e.com')).toBe('https://e.com');
    expect(safeUrl('')).toBeNull();
    expect(safeUrl(null)).toBeNull();
  });
});

describe('代码块占位符', () => {
  it('代码内容不进入 HTML 字符串（占位 div + pendingResources）', () => {
    const parser = createParser();
    const html = render(parser, '```html\n' + PAYLOAD + '\n```');
    expect(html).toMatch(/<div class="md-code-box" id="md-[^"]+"><\/div>/);
    expect(html).not.toContain('onerror');
    const code = parser.pendingResources.find(r => r.type === 'code');
    expect(code && code.type === 'code' && code.code.text).toContain('onerror');
    expectNoExecutableHtml(html);
  });

  it('围栏语言标识被转义（属性注入）', () => {
    const parser = createParser();
    const html = render(parser, '```"><script>\ncode\n```');
    expect(html).not.toContain('<script>');
    expectNoExecutableHtml(html);
  });
});

describe('图片占位符', () => {
  it('alt 文本不进入 HTML 字符串', () => {
    const parser = createParser();
    const html = render(parser, `![${PAYLOAD}](https://e.com/a.png)`);
    expect(html).toMatch(/<div id="md-[^"]+"/);
    expect(html).not.toContain('onerror');
    expectNoExecutableHtml(html);
  });
});

describe('行内代码', () => {
  it('codespan 内容被转义', () => {
    const html = render(createParser(), '`<img onerror=x>`');
    expect(html).toContain('&lt;img');
    expectNoExecutableHtml(html);
  });
});

describe('产品侧扩展插件（数学/自定义引用）', () => {
  it('扩展产出的 HTML 经 htmlEscape，无注入面', () => {
    const html = render(createParser({}, true), '$<img src=x onerror=1>$');
    expect(html).toContain('fake-math');
    expect(html).not.toContain('<img');
    expectNoExecutableHtml(html);
  });

  it('自定义引用的 text/href 属性被转义', () => {
    const html = render(createParser(), '@文字@(" onmouseover="alert(1))');
    expect(html).toContain('md-custom-reference');
    // 引号被转义为 &quot; ⇒ onmouseover 只是属性值内的惰性文本，不构成事件属性
    expect(html).not.toContain('" onmouseover=');
    expect(html).not.toContain("' onmouseover=");
    expectNoExecutableHtml(html);
  });
});

describe('renderers 覆盖（产品侧自担安全责任）', () => {
  it('覆盖 link 后走产品逻辑', () => {
    const parser = createParser({
      link: (token: any) => `<a data-ext href="${token.href}">${token.text}</a>`,
    });
    const html = render(parser, '[x](https://e.com/a)');
    expect(html).toContain('data-ext');
  });
});
