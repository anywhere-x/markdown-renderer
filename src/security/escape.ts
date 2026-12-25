/** HTML 转义：所有进入 HTML 字符串/innerHTML 的动态文本必须经过它（安全约定，不可回退） */
export function htmlEscape(str: string): string {
  return str.replace(/[&<>"']/g, match => {
    switch (match) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return match;
    }
  });
}
