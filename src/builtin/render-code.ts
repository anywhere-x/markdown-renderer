import { create } from '../utils/dom';
import { htmlEscape } from '../security/escape';
import type { HLJSLike } from '../types/options';

/**
 * 内置语言别名：围栏语言标识 → 高亮语言。
 *
 * 这些是"内容格式不同、高亮语法相同"的场景：
 * - echarts / json5 的配置本质是 JSON（宽松写法），用 json 高亮；
 * - mmd 是 mermaid 的围栏别名。
 * 产品侧可用 options.languageAliases 追加或覆盖。
 */
const DEFAULT_LANGUAGE_ALIASES: Record<string, string> = {
  echarts: 'json',
  json5: 'json',
  mmd: 'mermaid',
};

/** 按别名表解析出真正用于高亮的语言标识 */
export function resolveHighlightLanguage(
  language: string,
  aliases?: Record<string, string>
): string {
  const lang = (language || '').trim().toLowerCase();
  if (!lang) return 'text';
  return aliases?.[lang] ?? DEFAULT_LANGUAGE_ALIASES[lang] ?? lang;
}

export interface RenderCodeOptions {
  /** highlight.js 实例；缺省不高亮，纯转义输出 */
  highlightjs?: HLJSLike;
  /** 代码内容区最大高度：数字按 px，字符串原样（如 "48vh"） */
  maxHeight?: number | string;
  /** 追加/覆盖语言别名（如 { myconf: 'json' }） */
  languageAliases?: Record<string, string>;
}

/**
 * 唯一内置渲染能力：纯代码高亮渲染。
 * 无 chrome、无按钮、无文案——只产出 <div class="md-code-detail"><code>…</code></div>。
 * 产品侧实现 Code And Preview 的代码视图时直接复用。
 */
export function renderCode(
  el: HTMLElement,
  code: string,
  language: string = 'text',
  options: RenderCodeOptions = {}
): void {
  const hljs = options.highlightjs;
  let text = code;
  const highlightLang = resolveHighlightLanguage(language, options.languageAliases);

  // JSON 类内容（含 echarts / json5）格式化后再高亮，缩进更易读
  if (highlightLang === 'json') {
    try {
      text = JSON.stringify(JSON.parse(text), null, 4);
    } catch (_) { /* 宽松写法解析失败则原样高亮 */ }
  }

  let highlighted: string;
  if (!hljs || highlightLang === 'text' || !hljs.getLanguage(highlightLang)) {
    highlighted = htmlEscape(text);
  } else {
    try {
      highlighted = hljs.highlight(text, { language: highlightLang }).value;
    } catch (_) {
      highlighted = htmlEscape(text);
    }
  }

  const codeEl = document.createElement('code');
  codeEl.className = `md-code-content hljs language-${htmlEscape(highlightLang)}`;
  codeEl.innerHTML = highlighted;

  const detail = create('div', 'md-code-detail', el);
  detail.appendChild(codeEl);

  if (options.maxHeight != null) {
    const h = typeof options.maxHeight === 'number' ? `${options.maxHeight}px` : options.maxHeight;
    detail.style.maxHeight = h;
    codeEl.style.maxHeight = h;
  }
}
