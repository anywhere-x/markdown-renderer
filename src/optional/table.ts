import type { DomMounter } from '../types/component';
import type { ChromeLabels, IconSet } from '../types/options';
import { createIconButton, bindCopyButton, resolveIcons, resolveLabels } from '../ui/chrome';
import { openDialog } from '../ui/dialog';
import { copyText, downloadFile, withTimestamp } from '../utils/file';
import { htmlEscape } from '../security/escape';

export interface TableEnhancerOptions {
  icons?: Partial<IconSet>;
  labels?: Partial<ChromeLabels>;
  /** 下载文件名；缺省 `table_<yyyyMMdd_HHmmss>.csv` */
  fileName?: string;
}

/** 把渲染后的表格读成二维文本（用于复制/下载） */
function readTable(table: HTMLTableElement): string[][] {
  const rows: string[][] = [];
  const headCells = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent || '');
  if (headCells.length) rows.push(headCells);
  for (const tr of Array.from(table.querySelectorAll('tbody tr'))) {
    rows.push(Array.from(tr.querySelectorAll('td')).map(td => td.textContent || ''));
  }
  return rows;
}

function toCsvText(data: string[][]): string {
  const escape = (val: string): string => {
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  return '\uFEFF' + data.map(row => row.map(c => escape(c)).join(',')).join('\n');
}

/**
 * 表格增强器（可选）：给所有渲染出的 Markdown 表格挂上右上角悬浮工具条。
 *
 * 用法：核心不内置表格 UI，产品侧显式启用
 *   new Renderer(el, { domMounters: [createTableEnhancer()] })
 *
 * 幂等：靠 data-md-table-ready 标记避免重复挂载；返回聚合 destroy，供 tentative 重绘时清理。
 */
export function createTableEnhancer(opts: TableEnhancerOptions = {}): DomMounter {
  const icons = resolveIcons(opts.icons);
  const labels = resolveLabels(opts.labels);
  // 每次下载现算时间戳，避免多次导出互相覆盖
  const fileName = (): string => withTimestamp(opts.fileName || 'table.csv');

  return (root: HTMLElement) => {
    const cleanups: Array<() => void> = [];
    const wraps = root.querySelectorAll<HTMLElement>('.md-table-wrap:not([data-md-table-ready])');

    wraps.forEach(wrap => {
      const table = wrap.querySelector('table');
      if (!table) return;
      wrap.setAttribute('data-md-table-ready', '');

      const toolbar = document.createElement('div');
      toolbar.className = 'md-table-toolbar';

      const csvText = () => toCsvText(readTable(table as HTMLTableElement));

      const copyBtn = createIconButton(labels.copy, icons.copy, 'md-table-toolbar-btn');
      bindCopyButton(copyBtn, csvText, copyText, labels);
      toolbar.appendChild(copyBtn);

      const downloadBtn = createIconButton(labels.download, icons.download, 'md-table-toolbar-btn');
      downloadBtn.addEventListener('click', () => {
        downloadFile(fileName(), csvText(), { type: 'text/csv;charset=utf-8;' });
      });
      toolbar.appendChild(downloadBtn);

      const fullscreenBtn = createIconButton(labels.fullscreen, icons.fullscreen, 'md-table-toolbar-btn');
      fullscreenBtn.addEventListener('click', () => {
        const { content, actions } = openDialog({
          themeSource: wrap.closest<HTMLElement>('.md-renderer') || wrap,
          dialogClass: 'md-table-dialog',
          contentClass: 'md-renderer',
          icons: opts.icons,
          labels: opts.labels,
        });

        const scroll = document.createElement('div');
        scroll.className = 'md-table-scroll';
        scroll.innerHTML = table.outerHTML;
        content.appendChild(scroll);

        const dialogDownload = createIconButton(labels.download, icons.download, 'md-dialog-btn');
        dialogDownload.addEventListener('click', () => {
          downloadFile(fileName(), csvText(), { type: 'text/csv;charset=utf-8;' });
        });
        actions.appendChild(dialogDownload);
      });
      toolbar.appendChild(fullscreenBtn);

      wrap.appendChild(toolbar);

      let hideTimer: ReturnType<typeof setTimeout> | null = null;
      const show = () => {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        toolbar.classList.add('md-table-toolbar--visible');
      };
      const hide = () => {
        hideTimer = setTimeout(() => {
          toolbar.classList.remove('md-table-toolbar--visible');
          hideTimer = null;
        }, 150);
      };
      wrap.addEventListener('mouseenter', show);
      wrap.addEventListener('mouseleave', hide);
      toolbar.addEventListener('mouseenter', show);
      toolbar.addEventListener('mouseleave', hide);

      cleanups.push(() => {
        if (hideTimer) clearTimeout(hideTimer);
        wrap.removeEventListener('mouseenter', show);
        wrap.removeEventListener('mouseleave', hide);
        toolbar.removeEventListener('mouseenter', show);
        toolbar.removeEventListener('mouseleave', hide);
        toolbar.remove();
        wrap.removeAttribute('data-md-table-ready');
      });
    });

    if (cleanups.length === 0) return;
    return {
      destroy: () => {
        cleanups.forEach(fn => {
          try { fn(); } catch { /* ignore */ }
        });
        cleanups.length = 0;
      },
    };
  };
}
