import type { ComponentFactory, ComponentHandle, RenderContext } from '../types/component';
import { create } from '../utils/dom';
import { htmlEscape } from '../security/escape';

/**
 * 文件引用可选组件：把「文件符号」渲染成内联内容或文件卡片。
 *
 * 对应旧版内置的 ref / show / preview / files 组件。框架不碰任何文件系统，
 * 全部能力由产品侧通过回调注入（读描述、读内容、取 URL、卡片渲染）。
 *
 * 文件符号格式约定 `[deviceId]::/absolute/path`；本组件只做规范化，
 * 具体如何解析交给产品侧回调（不同产品的前缀规则可能不同）。
 */

export interface FileRefCallbacks {
  /** 取文件元信息（文件名、大小）；失败可抛错，组件会展示失败态 */
  getFileDescription(fileSymbol: string): Promise<{ fileName: string; fileSize: number }>;
  /** 读取文本内容 */
  getFileContent(fileSymbol: string): Promise<string>;
  /** 取可直接用于 <img>/<iframe> 的资源地址 */
  getResourceUrl(fileSymbol: string): string;
  /** 无法内联渲染时（超大文件、二进制、files 列表项）挂载外部卡片；返回句柄供销毁 */
  fileComponent?(target: HTMLElement, fileSymbol: string): { destroy?(): void } | void;
  /** 超过该大小不读全文，直接交给 fileComponent */
  maxRefFileSize?: number;
  /** 按后缀接管渲染（如 pdf → 自定义查看器） */
  fileRenderers?: Record<string, (target: HTMLElement, url: string) => { destroy?(): void }>;
}

export interface FileRefLabels {
  /** 加载中占位文案；缺省不渲染任何文字（零文案原则） */
  loading?: string;
  /** 失败文案前缀；缺省只渲染错误原因 */
  loadFailed?: string;
  /** 无 fileComponent 时的文件名占位类名文案（不传则直接显示文件名） */
  fallback?: string;
}

export interface FileRefOptions {
  labels?: FileRefLabels;
}

/** 去掉 `[deviceId]::` 前缀里的非法设备段，回退为纯路径（与旧版 normalizeFileLocator 等价） */
export function normalizeFileLocator(value: string): string {
  const trimmed = value.trim();
  if (!trimmed.startsWith('[')) return trimmed;
  const separator = trimmed.indexOf(']::');
  if (separator <= 1) return trimmed;
  const devicePart = trimmed.slice(1, separator);
  if (/[/?#\\]/.test(devicePart)) {
    return trimmed.slice(separator + ']::'.length).trim();
  }
  return trimmed;
}

const IMAGE_TYPES = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tiff', 'avif',
]);

const TEXT_TYPES = new Set([
  // Web
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'vue', 'svelte', 'astro',
  // Data
  'json', 'json5', 'jsonc', 'xml', 'yaml', 'yml', 'toml', 'csv', 'tsv',
  'ini', 'conf', 'cfg', 'env', 'properties',
  // Programming
  'py', 'pyw', 'rb', 'java', 'c', 'h', 'cpp', 'hpp', 'cc', 'cxx', 'cs', 'go', 'rs',
  'swift', 'kt', 'kts', 'scala', 'php', 'r', 'lua', 'pl', 'pm', 'tcl', 'm', 'mm',
  // Shell
  'sh', 'bash', 'zsh', 'fish', 'ksh', 'ps1', 'bat', 'cmd',
  // Database
  'sql', 'pgsql', 'mysql', 'sqlite',
  // Markup / Doc
  'tex', 'latex', 'rst', 'adoc', 'txt', 'log', 'mdx',
  // Other text
  'graphql', 'gql', 'prisma', 'proto', 'thrift', 'diff', 'patch',
  'dockerignore', 'gitignore', 'editorconfig', 'htaccess', 'nginx', 'gradle',
  'cmake', 'make', 'lock',
  // 图表：按后缀包成围栏，交给已注册的 echarts/mermaid 组件
  'echarts', 'mermaid', 'mmd',
]);

/** 取扩展名：`a/b/c.tar.gz` → `gz`；`.env` 这类点开头文件返回空 */
function extOf(fileName: string): string {
  const chunks = fileName.split('.');
  if (chunks.length > 2 && chunks[chunks.length - 1] === 'txt') chunks.pop();
  const postfix = chunks.length > 1 ? chunks[chunks.length - 1] : '';
  return postfix.toLowerCase();
}

/**
 * 文件引用组件（对应旧版 ref / show / preview）：
 * 按扩展名决定渲染方式 —— md/未知 → 递归渲染 markdown；图片 → <img>；
 * 文本 → 包成围栏代码块交给对应组件；其余 → fileComponent 卡片。
 */
export function createFileRefComponent(
  callbacks: FileRefCallbacks,
  options: FileRefOptions = {}
): ComponentFactory {
  return {
    mode: 'preview',
    awaitComplete: true,
    mount(target, code, ctx): ComponentHandle {
      let destroyed = false;
      let fileHandle: { destroy?(): void } | null = null;

      const cleanup = () => {
        fileHandle?.destroy?.();
        fileHandle = null;
      };

      const showFileCard = (fileSymbol: string, fileName: string) => {
        target.innerHTML = '';
        target.className = 'md-files';
        if (callbacks.fileComponent) {
          fileHandle = callbacks.fileComponent(target, fileSymbol) || null;
          return;
        }
        const item = create('div', 'md-file-item', target);
        item.textContent = options.labels?.fallback || fileName || fileSymbol;
      };

      const renderInto = (ctx: RenderContext, markdown: string) => {
        target.innerHTML = '';
        ctx.renderer.renderInto(target, markdown);
      };

      const run = async (): Promise<void> => {
        const fileSymbol = normalizeFileLocator(code.text);
        try {
          const desc = await callbacks.getFileDescription(fileSymbol);
          if (destroyed) return;

          const maxSize = callbacks.maxRefFileSize;
          if (maxSize != null && desc.fileSize > maxSize) {
            showFileCard(fileSymbol, desc.fileName);
            return;
          }

          const postfix = extOf(desc.fileName);

          if (!postfix || postfix === 'ref' || postfix === 'md') {
            const content = await callbacks.getFileContent(fileSymbol);
            if (destroyed) return;
            renderInto(ctx, content);
            return;
          }

          if (IMAGE_TYPES.has(postfix)) {
            const url = callbacks.getResourceUrl(fileSymbol);
            if (destroyed) return;
            target.innerHTML = '';
            const img = document.createElement('img');
            img.src = url;
            img.style.maxWidth = '100%';
            target.appendChild(img);
            return;
          }

          if (TEXT_TYPES.has(postfix)) {
            const content = await callbacks.getFileContent(fileSymbol);
            if (destroyed) return;
            renderInto(ctx, '```' + postfix + '\n' + content + '\n```');
            return;
          }

          const renderer = callbacks.fileRenderers?.[postfix];
          if (renderer) {
            target.innerHTML = '';
            const url = callbacks.getResourceUrl(fileSymbol);
            fileHandle = renderer(target, url) || null;
            return;
          }

          showFileCard(fileSymbol, desc.fileName);
        } catch (e) {
          if (destroyed) return;
          target.innerHTML = '';
          const card = create('div', 'md-code-card', null);
          const errText = create('div', '', card);
          errText.style.color = 'var(--md-color-error)';
          const prefix = options.labels?.loadFailed ?? '';
          errText.textContent = `${prefix}${e instanceof Error ? e.message : String(e)}`;
          target.appendChild(card);
        }
      };

      // 加载占位：只有产品侧给了文案才渲染文字，否则用点阵占位（零文案）
      if (options.labels?.loading) {
        target.innerHTML =
          '<div class="md-code-card md-waiting">'
          + '<div class="md-waiting-dots">'
          + '<div class="md-waiting-dot"></div><div class="md-waiting-dot"></div><div class="md-waiting-dot"></div>'
          + '</div>'
          + `<div class="md-waiting-text">${htmlEscape(options.labels.loading)}</div>`
          + '</div>';
      }

      void run();

      return {
        destroy: () => {
          destroyed = true;
          cleanup();
        },
      };
    },
  };
}

/**
 * 文件列表组件（对应旧版 files）：每行一个文件符号，全部交给 fileComponent 渲染成卡片。
 * 没有 fileComponent 时降级为纯文本文件名。
 */
export function createFilesComponent(
  callbacks: FileRefCallbacks,
  options: FileRefOptions = {}
): ComponentFactory {
  return {
    mode: 'preview',
    awaitComplete: true,
    mount(target, code): ComponentHandle {
      let destroyed = false;
      const handles: Array<{ destroy?(): void } | null> = [];

      target.innerHTML = '';
      target.className = 'md-files';

      const lines = code.text
        .split('\n')
        .map(line => line.replace(/^[\s\-*]+/, '').trim())
        .filter(Boolean);

      for (const line of lines) {
        const fileSymbol = normalizeFileLocator(line);
        const item = create('div', 'md-file-host', target);
        if (callbacks.fileComponent) {
          handles.push(callbacks.fileComponent(item, fileSymbol) || null);
        } else {
          item.textContent = options.labels?.fallback || fileSymbol;
        }
      }

      return {
        destroy: () => {
          destroyed = true;
          for (const h of handles) {
            try { h?.destroy?.(); } catch { /* ignore */ }
          }
          handles.length = 0;
          void destroyed;
        },
      };
    },
  };
}