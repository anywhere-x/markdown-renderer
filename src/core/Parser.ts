import { marked, Parser as MarkedParser, type Token, type Tokens } from 'marked';
import { domId } from '../utils/uid';
import { htmlEscape } from '../security/escape';
import { safeUrl as defaultSafeUrl } from '../security/url';
import type { PendingResource } from '../types/resources';
import type { RendererOverrides, MarkedExtensionConfig } from '../types/options';

/**
 * marked 封装：
 * - code / image / table 渲染为占位 div，进入 pendingResources，由 Mounter 后处理；
 * - html token 固定转义（安全约束，不开放覆盖）；
 * - link 默认 scheme 白名单（marked v16 内核不再过滤）；
 * - 支持 marked 扩展与渲染器覆盖注入。
 */
export default class Parser {
  private _extensions: MarkedExtensionConfig[];
  private _rendererOverrides: RendererOverrides;
  private _pendingResources: PendingResource[];
  private _markedRenderer: any;
  private _markedOptions: any;

  constructor(options: { renderers?: RendererOverrides; extensions?: MarkedExtensionConfig[] } = {}) {
    this._extensions = [];
    this._rendererOverrides = options.renderers || {};
    this._pendingResources = [];
    this._markedRenderer = null;
    this._markedOptions = null;
    this._buildAll(options.extensions || []);
  }

  tokenize(content: string): Token[] {
    return marked.lexer(content, this._markedOptions!);
  }

  parse(tokens: Token[]): string {
    this._pendingResources = [];
    const parser = new MarkedParser(this._markedOptions!);
    return parser.parse(tokens);
  }

  parseInline(tokens: Token[]): string {
    return (this._markedRenderer as any).parseInline(tokens);
  }

  /**
   * 渲染一段内联 Markdown（粗体 / 行内代码 / 链接…），返回安全 HTML 字符串。
   * 组件内需要富文本时用它：走的是同一套安全渲染器（html 转义、link 白名单）。
   */
  renderInline(markdown: string): string {
    if (!markdown) return '';
    try {
      // options.async 恒为 false，运行时必为字符串；类型上 marked 仍声明了 Promise 分支
      const out = marked.parseInline(markdown, this._markedOptions!);
      return typeof out === 'string' ? out : '';
    } catch {
      return htmlEscape(markdown);
    }
  }

  get pendingResources(): PendingResource[] {
    return this._pendingResources;
  }

  get markedOptions(): any {
    return this._markedOptions!;
  }

  addExtension(extension: MarkedExtensionConfig): void {
    this._extensions.push(extension);
    this._rebuild();
  }

  removeExtension(name: string): void {
    this._extensions = this._extensions.filter(ext => ext.name !== name);
    this._rebuild();
  }

  private _rebuild(): void {
    this._buildAll([]);
  }

  private _buildAll(userExtensions: MarkedExtensionConfig[]): void {
    this._markedRenderer = this._buildMarkedRenderer();
    this._markedOptions = this._buildMarkedOptions(userExtensions);
  }

  private _buildMarkedRenderer(): any {
    const renderer = new marked.Renderer();
    const parser = this;

    (renderer as any).code = function (code: Tokens.Code): string {
      if (parser._rendererOverrides.code) {
        return parser._rendererOverrides.code(code);
      }
      const id = domId();
      parser._pendingResources.push({ id, type: 'code', code: { text: code.text, lang: code.lang || '', raw: code.raw } });
      return `<div class="md-code-box" id="${id}"></div>`;
    };

    (renderer as any).image = function (token: Tokens.Image): string {
      if (parser._rendererOverrides.image) {
        return parser._rendererOverrides.image({ href: token.href, text: token.text || '' });
      }
      const id = domId();
      parser._pendingResources.push({
        id,
        type: 'image',
        imageData: { src: token.href, alt: token.text || '' },
      });
      return `<div id="${id}" style="text-align:center;display:inline-block;width:fit-content"></div>`;
    };

    (renderer as any).table = function (token: Tokens.Table): string {
      if (parser._rendererOverrides.table) {
        return parser._rendererOverrides.table(token);
      }
      const id = domId();
      const headerCells = token.header ? token.header.map((cell: any) => ({
        text: (renderer as any).parser.parseInline(cell.tokens),
        align: cell.align || 'center',
      })) : [];
      const rowCells = token.rows.map((row: any[]) => row.map((cell: any) => ({
        text: (renderer as any).parser.parseInline(cell.tokens),
        align: cell.align || 'center',
      })));
      parser._pendingResources.push({
        id,
        type: 'table',
        tableData: { header: headerCells, rows: rowCells },
      });
      return `<div id="${id}" class="md-table-resource"></div>`;
    };

    (renderer as any).codespan = function (token: Tokens.Codespan): string {
      if (parser._rendererOverrides.codespan) {
        return parser._rendererOverrides.codespan(token);
      }
      return `<code>${htmlEscape(token.text)}</code>`;
    };

    (renderer as any).html = function (token: Tokens.HTML): string {
      const text = token.text.replace(/<br\s*\/?>/gi, '\n');
      return htmlEscape(text).replace(/\n/g, '<br>');
    };

    // marked v16 默认 link 渲染器不再过滤 scheme 且 href 未转义，
    // [x](javascript:alert(1)) 会原样输出为可点击链接，这里强制走白名单
    (renderer as any).link = function (token: Tokens.Link): string {
      if (parser._rendererOverrides.link) {
        return parser._rendererOverrides.link(token);
      }
      const text = (renderer as any).parser.parseInline(token.tokens);
      const href = defaultSafeUrl(token.href);
      if (href === null) return text;
      const title = token.title ? ` title="${htmlEscape(token.title)}"` : '';
      return `<a href="${htmlEscape(href)}"${title}>${text}</a>`;
    };

    // 合入自定义渲染器覆盖（排除已处理的）
    for (const [key, fn] of Object.entries(this._rendererOverrides)) {
      if (!['code', 'image', 'table', 'codespan', 'html', 'link'].includes(key)) {
        (renderer as any)[key] = fn;
      }
    }

    return renderer;
  }

  private _buildMarkedOptions(userExtensions: MarkedExtensionConfig[]): any {
    const options: any = {
      ...marked.defaults,
      extensions: {
        renderers: {},
        childTokens: {},
        inline: [],
        block: [],
        startInline: [],
        startBlock: [],
      },
    };

    const allExtensions = [...this._extensions, ...(userExtensions || [])];
    for (const ext of allExtensions) {
      options.extensions.renderers[ext.name] = ext.renderer;
      if (ext.level === 'inline') {
        options.extensions.inline.push(ext.tokenizer);
        if (ext.start) options.extensions.startInline.push(ext.start);
      } else if (ext.level === 'block') {
        options.extensions.block.push(ext.tokenizer);
        if (ext.start) options.extensions.startBlock.push(ext.start);
      }
    }

    (options as any).renderer = this._markedRenderer!;
    this._markedOptions = options;
    return options;
  }
}
