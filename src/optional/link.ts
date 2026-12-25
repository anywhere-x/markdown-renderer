import type { DomMounter } from '../types/component';
import type { RendererOverrides } from '../types/options';
import { htmlEscape } from '../security/escape';
import { safeUrl } from '../security/url';

/**
 * 设备文件链接：把 Markdown 链接里的**设备文件 URL** 渲染成带图标的内联文件引用。
 *
 * 语法以引擎提示词（anywhere-harness `prompts/reply.md`）为准，即 RFC 8089 文件 URL：
 *
 *   [report.md](file://local/absolute/path)          deviceId 占 host 槽（local = 本机）
 *   [report.md](file://local/absolute/path:42)       可选行号
 *   [dir/](file://local/absolute/dir/)               目录以 `/` 结尾
 *   [doc.md](/absolute/path)                         宽松裸绝对路径（未声明设备）
 *   [doc.md](file:///absolute/path)                  空 host 等价于未声明设备
 *
 * 相对路径不在此解析（需要 baseDir 语境），交给调用方或产品侧处理。
 */

export interface FileLinkTarget {
  /** 声明的设备；null = 未声明（裸绝对路径 / 空 host），由调用方的 defaultDeviceId 补位 */
  deviceId: string | null;
  /** 去掉行号与 URL 后缀的绝对路径 */
  path: string;
  /** 行号（1-based） */
  line: number | null;
  /** 目录引用（路径以 `/` 结尾） */
  isDir: boolean;
  /** 路径后的 `?query#fragment` 原样保留（不属于文件路径） */
  suffix: string;
}

const FILE_URL_PATTERN = /^file:\/\//i;
const LINE_SUFFIX_PATTERN = /:(\d+)$/;
const URL_SUFFIX_PATTERN = /[?#]/;

function decodeMaybe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** `path?query#fragment` → { path, suffix } */
function splitUrlSuffix(value: string): { path: string; suffix: string } {
  const cut = value.search(URL_SUFFIX_PATTERN);
  if (cut < 0) return { path: value, suffix: '' };
  return { path: value.slice(0, cut), suffix: value.slice(cut) };
}

/**
 * 解析设备文件链接；不是文件链接时返回 null（调用方回落到普通链接）。
 * 行为与 anywhere-code 的 `parseFileHref` 一致：先剥 `file://` 与 host，
 * 再去 `?/#` 后缀，最后剥 `:line`。
 */
export function parseFileHref(href: string): FileLinkTarget | null {
  const raw = (href || '').trim();
  if (!raw) return null;

  let deviceId: string | null = null;
  let rest = raw;

  if (FILE_URL_PATTERN.test(raw)) {
    rest = raw.replace(FILE_URL_PATTERN, '');
    const hostEnd = rest.indexOf('/');
    if (hostEnd < 0) return null; // file://x 没有路径
    // hostEnd === 0 是 file:///path 的空 host：视为未声明设备
    deviceId = hostEnd === 0 ? null : decodeMaybe(rest.slice(0, hostEnd)) || null;
    rest = rest.slice(hostEnd);
  }

  if (!rest.startsWith('/')) return null;

  // 先摘掉 query/fragment：它们不属于路径，混进来会让扩展名判断和 stat 都错位
  const { path: bare, suffix } = splitUrlSuffix(rest);

  let line: number | null = null;
  let pathPart = bare;
  const lineMatch = bare.match(LINE_SUFFIX_PATTERN);
  if (lineMatch) {
    line = Number(lineMatch[1]);
    pathPart = bare.slice(0, -lineMatch[0].length);
  }

  const decoded = decodeMaybe(pathPart);
  if (!decoded.startsWith('/') || !decoded.slice(1)) return null;

  const isDir = decoded.length > 1 && decoded.endsWith('/');
  const path = isDir ? decoded.slice(0, -1) : decoded;

  return { deviceId, path, line, isDir, suffix };
}

export interface FileLinkRenderOptions {
  /** 文件图标地址解析；返回 null 则不渲染图标 */
  iconUrl?(target: FileLinkTarget): string | null;
  /** 未声明设备时的缺省设备（渲染成 data-device-id，供点击处理使用） */
  defaultDeviceId?: string;
  /** 是否可交互；false 时渲染成静态 span（思考内容等不需要打开文件的场景） */
  interactive?: boolean;
  /** 文件链接的类名，缺省 `md-inline-file-link`（与产品既有样式对齐） */
  className?: string;
  /** http(s) 链接的图标（SVG 字符串），不传则不渲染图标 */
  webIcon?: string;
}

/**
 * 生成 `renderers.link`：设备文件 → 文件链接；http(s) → 普通链接；其余走安全兜底。
 *
 * ```ts
 * new Renderer(el, {
 *   renderers: { link: createFileLinkRenderer({ iconUrl: resolveFileIcon }) },
 *   domMounters: [createFileLinkMounter({ onOpen: (t) => openPanel(t.deviceId, t.path) })],
 * });
 * ```
 */
export function createFileLinkRenderer(
  options: FileLinkRenderOptions = {}
): NonNullable<RendererOverrides['link']> {
  const className = options.className || 'md-inline-file-link';
  const interactive = options.interactive !== false;

  return (token) => {
    const text = htmlEscape(token.text);
    const target = parseFileHref(token.href);

    // 非文件链接：保持内置行为（scheme 白名单 + 转义），与不覆盖时一致
    if (!target) {
      const href = safeUrl(token.href);
      if (href === null) return text;
      const title = token.title ? ` title="${htmlEscape(token.title)}"` : '';
      const icon = options.webIcon || '';
      return `<a href="${htmlEscape(href)}"${title}>${icon}${text}</a>`;
    }

    const deviceId = target.deviceId ?? options.defaultDeviceId ?? null;
    const iconSrc = options.iconUrl?.(target) ?? null;
    const icon = iconSrc
      ? `<img class="${htmlEscape(className)}-icon md-inline-link-icon" src="${htmlEscape(iconSrc)}" alt="">`
      : '';
    const label = `<span class="md-inline-link-text">${text}</span>`;

    if (!interactive) {
      return `<span class="${htmlEscape(className)} is-static" data-path="${htmlEscape(target.path)}">${icon}${label}</span>`;
    }

    const attrs = [
      `class="${htmlEscape(className)}"`,
      'href="#"',
      'role="link"',
      deviceId ? `data-device-id="${htmlEscape(deviceId)}"` : '',
      `data-path="${htmlEscape(target.path)}"`,
      target.isDir ? 'data-is-dir="1"' : '',
      target.suffix ? `data-suffix="${htmlEscape(target.suffix)}"` : '',
      target.line != null ? `data-line="${target.line}"` : '',
      `title="${htmlEscape(target.path)}${target.line != null ? `:${target.line}` : ''}"`,
    ].filter(Boolean).join(' ');

    return `<a ${attrs}>${icon}${label}</a>`;
  };
}

export interface FileLinkMounterOptions {
  /** 点击文件链接：产品侧决定打开文件面板 / 内嵌浏览器 / 新窗口 */
  onOpen?(target: FileLinkTarget, event: MouseEvent): void;
  /** 选择器，缺省 `.md-inline-file-link[data-path]` */
  selector?: string;
}

/**
 * 生成 `domMounters`：给文件链接绑定点击（阻止默认跳转）。
 *
 * 用挂载器而不是在 renderer 里绑事件：link 渲染只产出 HTML 字符串，没有 DOM 句柄；
 * 挂载器在 DOM 插入后统一委托，也能覆盖流式重绘产生的新节点。
 */
export function createFileLinkMounter(
  options: FileLinkMounterOptions = {}
): DomMounter {
  const selector = options.selector || '.md-inline-file-link[data-path]';

  return (root) => {
    const handler = (event: Event): void => {
      const node = event.target;
      if (!(node instanceof Element)) return;
      const anchor = node.closest(selector) as HTMLAnchorElement | null;
      if (!anchor) return;

      event.preventDefault();
      event.stopPropagation();

      const path = anchor.getAttribute('data-path') || '';
      const target: FileLinkTarget = {
        deviceId: anchor.getAttribute('data-device-id'),
        path,
        line: anchor.hasAttribute('data-line') ? Number(anchor.getAttribute('data-line')) : null,
        isDir: anchor.getAttribute('data-is-dir') === '1',
        suffix: anchor.getAttribute('data-suffix') || '',
      };
      options.onOpen?.(target, event as MouseEvent);
    };

    root.addEventListener('click', handler);
    return {
      destroy: () => root.removeEventListener('click', handler),
    };
  };
}