import { DEFAULT_ICONS } from './icons';
import type { IconSet, ChromeLabels } from '../types/options';

/**
 * 无文案约束下的缺省 aria-label：英文小写语义标识。
 * 不是展示文案，仅作屏幕阅读器提示；产品侧按 locale 覆盖。
 */
export const DEFAULT_LABELS: ChromeLabels = {
  copy: 'copy',
  copied: 'copied',
  download: 'download',
  wrapOn: 'wrap on',
  wrapOff: 'wrap off',
  fullscreen: 'fullscreen',
  close: 'close',
  preview: 'preview',
  code: 'code',
  more: 'more',
  viewSource: 'view source',
};

export function resolveIcons(override?: Partial<IconSet>): IconSet {
  return { ...DEFAULT_ICONS, ...(override || {}) };
}

export function resolveLabels(override?: Partial<ChromeLabels>): ChromeLabels {
  return { ...DEFAULT_LABELS, ...(override || {}) };
}

export function createIconButton(label: string, svg: string, extraClass = ''): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = extraClass ? `md-icon-btn ${extraClass}` : 'md-icon-btn';
  btn.setAttribute('aria-label', label);
  btn.innerHTML = svg;
  return btn;
}

export function setButtonIcon(btn: HTMLElement, svg: string): void {
  for (const node of Array.from(btn.querySelectorAll(':scope > svg'))) node.remove();
  btn.insertAdjacentHTML('afterbegin', svg);
}

const copyTimers = new WeakMap<HTMLElement, number>();

/** 复制成功反馈：图标换成对勾，duration 后恢复（默认 2s）。纯图标表达，无文案。 */
export function flashCopied(btn: HTMLElement, restoreIcon: string, restoreLabel: string, duration = 2000): void {
  const previous = copyTimers.get(btn);
  if (previous) window.clearTimeout(previous);
  setButtonIcon(btn, DEFAULT_ICONS.check);
  btn.classList.add('is-copied');
  btn.setAttribute('aria-label', restoreLabel);
  copyTimers.set(btn, window.setTimeout(() => {
    setButtonIcon(btn, restoreIcon);
    btn.classList.remove('is-copied');
    btn.setAttribute('aria-label', restoreLabel);
  }, duration));
}

export function bindCopyButton(btn: HTMLButtonElement, getText: () => string, copy: (text: string) => unknown, labels: ChromeLabels): void {
  btn.addEventListener('click', () => {
    Promise.resolve(copy(getText()))
      .then(() => flashCopied(btn, DEFAULT_ICONS.copy, labels.copy))
      .catch(() => { /* 复制失败不弹反馈 */ });
  });
}

/** 换行切换按钮：点击在卡片上切换 .is-wrapped，并互换图标。 */
export function bindWrapButton(card: HTMLElement, icons: IconSet, labels: ChromeLabels): HTMLButtonElement {
  const btn = createIconButton(labels.wrapOn, icons.noWrap, 'md-icon-btn--wrap');
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => {
    const wrapped = !card.classList.contains('is-wrapped');
    card.classList.toggle('is-wrapped', wrapped);
    setButtonIcon(btn, wrapped ? icons.wrap : icons.noWrap);
    btn.setAttribute('aria-pressed', String(wrapped));
    btn.setAttribute('aria-label', wrapped ? labels.wrapOff : labels.wrapOn);
  });
  return btn;
}

/** 语言标识 → 展示名（语言名不是文案，是内容元数据） */
const LANGUAGE_LABELS: Record<string, string> = {
  bash: 'Bash', c: 'C', cpp: 'C++', cs: 'C#', csharp: 'C#', css: 'CSS', go: 'Go', html: 'HTML',
  java: 'Java', javascript: 'JavaScript', js: 'JavaScript', json: 'JSON', json5: 'JSON', jsx: 'JSX',
  kotlin: 'Kotlin', markdown: 'Markdown', md: 'Markdown', php: 'PHP', plaintext: 'Text', py: 'Python',
  python: 'Python', rb: 'Ruby', ruby: 'Ruby', rust: 'Rust', rs: 'Rust', sh: 'Shell', shell: 'Shell',
  sql: 'SQL', swift: 'Swift', text: 'Text', ts: 'TypeScript', tsx: 'TSX', typescript: 'TypeScript',
  xml: 'XML', yaml: 'YAML', yml: 'YAML',
};

export function fenceLanguageLabel(raw?: string | null): string {
  const lang = (raw || '').trim();
  if (!lang) return 'Text';
  return LANGUAGE_LABELS[lang.toLowerCase()] || lang;
}

/**
 * 代码卡片头部：左侧「图标 + 语言名」标题，右侧按钮容器。
 * 语言名是内容元数据而非 UI 文案；title 传入时覆盖。
 */
export function buildFenceHeader(card: HTMLElement, language: string, icons: IconSet, title?: string): { header: HTMLElement; actions: HTMLElement } {
  const header = document.createElement('div');
  header.className = 'md-code-header';

  const customTitle = title?.trim();
  const label = customTitle || fenceLanguageLabel(language);

  const titleEl = document.createElement('span');
  titleEl.className = 'md-fence-title';
  const icon = document.createElement('span');
  icon.className = 'md-fence-title-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = icons.code;
  const lang = document.createElement('span');
  lang.className = 'md-fence-title-lang';
  lang.textContent = label;
  titleEl.appendChild(icon);
  titleEl.appendChild(lang);

  const actions = document.createElement('div');
  actions.className = 'md-fence-actions';

  header.appendChild(titleEl);
  header.appendChild(actions);
  card.insertBefore(header, card.firstChild);
  return { header, actions };
}
