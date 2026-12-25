import type { ComponentFactory, CodeInfo } from '../types/component';
import { htmlEscape } from '../security/escape';
import { copyText, downloadFile, withTimestamp } from '../utils/file';
import { createIconButton, bindCopyButton, resolveIcons, resolveLabels } from '../ui/chrome';
import { openDialog } from '../ui/dialog';
import type { ChromeLabels, IconSet } from '../types/options';

export interface CsvComponentOptions {
  /** 下载文件名工厂；缺省 `${lang || 'data'}_<yyyyMMdd_HHmmss>.csv` */
  fileName?: (code: CodeInfo) => string;
  icons?: Partial<IconSet>;
  labels?: Partial<ChromeLabels>;
}

function dataToCsvText(data: string[][]): string {
  const escape = (val: string): string => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  return '\uFEFF' + data.map(row => row.map(c => escape(c)).join(',')).join('\n');
}

function buildTableHtml(data: string[][]): string {
  const header = `<thead><tr>${data[0].map(cell =>
    `<th style="white-space:pre-wrap" align="center">${htmlEscape(cell || '')}</th>`
  ).join('')}</tr></thead>`;
  let body = '<tbody>';
  for (let i = 1; i < data.length; i++) {
    body += `<tr>${data[i].map(cell =>
      `<td style="white-space:pre-wrap" align="center">${htmlEscape(cell || '')}</td>`
    ).join('')}</tr>`;
  }
  body += '</tbody>';
  return `<table>${header}${body}</table>`;
}

/** CSV 解析器接口（papaparse 兼容子集；peer 库由产品侧注入） */
export interface CsvParser {
  parse(text: string): { data: string[][] };
}

/**
 * CSV 可选组件工厂：产品侧注入解析器（如 papaparse）。
 *
 * const renderer = new Renderer(el, {
 *   components: { csv: createCsvComponent(Papa) },
 * });
 */
export function createCsvComponent(parser: CsvParser, opts: CsvComponentOptions = {}): ComponentFactory {
  const icons = resolveIcons(opts.icons);
  const labels = resolveLabels(opts.labels);

  return {
    mode: 'preview',
    awaitComplete: true,
    mount(target, code) {
      const result = parser.parse(code.text.trim());
      const data = result.data;
      if (!data || data.length === 0) return;

      target.className = 'md-table-wrap';
      target.style.position = 'relative';

      const toolbar = document.createElement('div');
      toolbar.className = 'md-table-toolbar';

      const csvText = () => dataToCsvText(data);
      const fileName = () => opts.fileName ? opts.fileName(code) : withTimestamp(`${code.lang || 'data'}.csv`);

      const copyBtn = createIconButton(labels.copy, icons.copy, 'md-table-toolbar-btn');
      bindCopyButton(copyBtn, csvText, copyText, labels);
      toolbar.appendChild(copyBtn);

      const downloadBtn = createIconButton(labels.download, icons.download, 'md-table-toolbar-btn');
      downloadBtn.addEventListener('click', () => {
        downloadFile(fileName(), csvText(), { type: 'text/csv;charset=utf-8;' });
      });
      toolbar.appendChild(downloadBtn);

      const fullscreenBtn = createIconButton(labels.fullscreen, icons.fullscreen, 'md-table-toolbar-btn');
      toolbar.appendChild(fullscreenBtn);

      const tableContainer = document.createElement('div');
      tableContainer.className = 'md-table-scroll';
      tableContainer.innerHTML = buildTableHtml(data);

      target.appendChild(toolbar);
      target.appendChild(tableContainer);

      let hideTimer: ReturnType<typeof setTimeout> | null = null;
      const showToolbar = () => {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        toolbar.classList.add('md-table-toolbar--visible');
      };
      const hideToolbar = () => {
        hideTimer = setTimeout(() => {
          toolbar.classList.remove('md-table-toolbar--visible');
          hideTimer = null;
        }, 150);
      };
      target.addEventListener('mouseenter', showToolbar);
      target.addEventListener('mouseleave', hideToolbar);
      toolbar.addEventListener('mouseenter', showToolbar);
      toolbar.addEventListener('mouseleave', hideToolbar);

      fullscreenBtn.addEventListener('click', () => {
        const { content, actions } = openDialog({
          themeSource: target.closest<HTMLElement>('.md-renderer') || target,
          dialogClass: 'md-table-dialog',
          contentClass: 'md-renderer',
          icons: opts.icons,
          labels: opts.labels,
        });

        const scroll = document.createElement('div');
        scroll.className = 'md-table-scroll';
        scroll.innerHTML = buildTableHtml(data);
        content.appendChild(scroll);

        const dialogDownload = createIconButton(labels.download, icons.download, 'md-dialog-btn');
        dialogDownload.addEventListener('click', () => {
          downloadFile(fileName(), csvText(), { type: 'text/csv;charset=utf-8;' });
        });
        actions.appendChild(dialogDownload);
      });
    },
  };
}
