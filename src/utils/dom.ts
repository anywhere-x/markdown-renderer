export function create(tag: string, cls: string | null = null, parentNode: HTMLElement | null = null): HTMLElement {
  const dom = document.createElement(tag);
  if (cls) dom.setAttribute('class', cls);
  if (parentNode) parentNode.appendChild(dom);
  return dom;
}

export function parseHtml(html: string): ChildNode[] {
  const el = document.createElement('div');
  el.innerHTML = html;
  return Array.from(el.childNodes);
}

export function convert(selectorOrDom: string | HTMLElement): HTMLElement {
  if (!selectorOrDom) throw new Error('MarkdownRenderer: container is required (element or selector)');
  if (typeof selectorOrDom === 'string') {
    const dom = document.querySelector(selectorOrDom) as HTMLElement | null;
    if (!dom) throw new Error('MarkdownRenderer: container not found: ' + selectorOrDom);
    return dom;
  }
  if (selectorOrDom instanceof HTMLElement) return selectorOrDom;
  throw new Error('MarkdownRenderer: invalid container');
}
