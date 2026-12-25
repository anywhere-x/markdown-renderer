import type { MarkedExtensionConfig } from '../types/options';
import { htmlEscape } from '../security/escape';

/** KaTeX 最小接口（peer 库由产品侧注入） */
export interface KaTeXLibrary {
  renderToString(expression: string, options?: Record<string, unknown>): string;
}

/**
 * 数学语法可选扩展：`$inline$` / `$$block$$`。
 * 产品侧注入 KaTeX 实例后加入 options.extensions。
 *
 * const renderer = new Renderer(el, {
 *   extensions: [createMathExtension(katex)],
 * });
 */
export function createMathExtension(katex: KaTeXLibrary): MarkedExtensionConfig[] {
  return [
    {
      name: 'inlineMath',
      level: 'inline',
      start(src: string): number { return src.indexOf('$'); },
      tokenizer(src: string) {
        const match = src.match(/^\$([^$\n]+?)\$/);
        if (match) {
          return { type: 'inlineMath', raw: match[0], text: match[1] } as any;
        }
      },
      renderer(token: any): string {
        try {
          return katex.renderToString(token.text, { throwOnError: false, displayMode: false });
        } catch {
          return `$${htmlEscape(token.text)}$`;
        }
      },
    },
    {
      name: 'blockMath',
      level: 'block',
      start(src: string): number { return src.indexOf('$$'); },
      tokenizer(src: string) {
        const match = src.match(/^\$\$([\s\S]+?)\$\$/);
        if (match) {
          return { type: 'blockMath', raw: match[0], text: match[1].trim() } as any;
        }
      },
      renderer(token: any): string {
        try {
          return `<div class="md-math-block">${katex.renderToString(token.text, { throwOnError: false, displayMode: true })}</div>`;
        } catch {
          return `<div class="md-math-block">$$${htmlEscape(token.text)}$$</div>`;
        }
      },
    },
  ];
}
