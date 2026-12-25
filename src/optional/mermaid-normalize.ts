const FLOWCHART_HEADER_RE = /^\s*(?:flowchart|graph)\b/im;
const RECT_NODE_RE = /(^|[\s>~-])([A-Za-z0-9_-]+)(\s*)\[([^\]\n]+)\]/g;

/**
 * Mermaid 会把未引用节点文本中的括号当作形状语法。
 * 仅兼容普通矩形节点，避免改变数据库、子程序等复合形状。
 */
export function normalizeMermaidSource(source: string): string {
  if (!FLOWCHART_HEADER_RE.test(source)) return source;

  return source.replace(RECT_NODE_RE, (match, prefix: string, id: string, spacing: string, label: string) => {
    const trimmed = label.trim();
    if (!trimmed.includes('(') && !trimmed.includes(')')) return match;
    if (/^["']/.test(trimmed) || /^[([{/\\>]/.test(trimmed)) return match;

    const escapedLabel = label.replace(/"/g, '&quot;');
    return `${prefix}${id}${spacing}["${escapedLabel}"]`;
  });
}
