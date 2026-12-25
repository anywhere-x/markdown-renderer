import type { ImageData, TableData } from '../types/component';

/**
 * 默认图片渲染：裸 <img>，无任何交互。
 *
 * 供两处使用：Mounter 在未配置 options.imageBlock 时兜底；
 * 产品侧自定义 imageBlock 时可复用它作为基础，再叠加放大/下载等能力。
 */
export function renderImageBlock(target: HTMLElement, image: ImageData): void {
  const img = document.createElement('img');
  // src 已在 Parser 侧经过 safeUrl 校验，这里只做属性转义
  img.src = image.src;
  img.alt = image.alt || '';
  img.style.maxWidth = '100%';
  img.style.height = 'auto';
  target.appendChild(img);
}

/**
 * 默认表格渲染：裸 <table>，无工具栏。
 *
 * 单元格 text 是已转义的内联 HTML（由 Parser 的 parseInline 产出），
 * 因此这里直接拼接；align 只接受白名单值，防止属性注入。
 */
export function renderTableBlock(target: HTMLElement, table: TableData): void {
  target.innerHTML = buildTableHtml(table);
}

/** 表格 HTML 构建（导出以便产品侧自定义 tableBlock 时复用） */
export function buildTableHtml(table: TableData): string {
  const alignOf = (align: string): string => {
    const a = (align || '').toLowerCase();
    return a === 'left' || a === 'right' || a === 'center' ? a : 'center';
  };

  const head = table.header
    .map(c => `<th style="text-align:${alignOf(c.align)}">${c.text}</th>`)
    .join('');
  const body = table.rows
    .map(r => `<tr>${r.map(c => `<td style="text-align:${alignOf(c.align)}">${c.text}</td>`).join('')}</tr>`)
    .join('');

  return `<div class="md-table-wrap"><div class="md-table-scroll"><table>`
    + `<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div></div>`;
}

/** 表格转 CSV 文本（复制/下载用，去掉内联标签） */
export function tableToCsv(table: TableData): string {
  const cell = (text: string): string => {
    const plain = text.replace(/<[^>]*>/g, '');
    return /[",\n]/.test(plain) ? `"${plain.replace(/"/g, '""')}"` : plain;
  };
  const lines: string[] = [];
  if (table.header.length) lines.push(table.header.map(c => cell(c.text)).join(','));
  for (const row of table.rows) lines.push(row.map(c => cell(c.text)).join(','));
  return '\uFEFF' + lines.join('\n');
}