import { createIconButton, resolveIcons, resolveLabels } from './chrome';
import type { IconSet, ChromeLabels } from '../types/options';
import { observeTheme, readTheme, type ThemeSnapshot } from './theme';

/** 弹窗尺寸档位：regular 按内容自适应高度（表格类），large 撑满固定比例（图表/代码类） */
export type DialogSize = 'regular' | 'large';

export interface DialogHandle {
  /** 弹窗根节点（.md-dialog-wrap），调用方需要整块移除时用 close() */
  wrap: HTMLElement;
  /** 内容区（.md-dialog-container），组件挂这里 */
  content: HTMLElement;
  /** 顶部条带里的业务按钮容器；关闭按钮固定在它右侧，始终最右 */
  actions: HTMLElement;
  close: () => void;
}

export interface DialogOptions {
  /** 弹窗继承此容器的主题变量，并在主题变化时同步。 */
  themeSource?: HTMLElement;
  /** 顶部条带左侧标题；缺省不渲染标题节点（零文案缺省） */
  title?: string;
  size?: DialogSize;
  /** 追加到弹窗节点上的额外类名 */
  dialogClass?: string;
  /** 追加到内容区上的额外类名 */
  contentClass?: string;
  /** 关闭时回调（点击遮罩、关闭按钮、Esc 都会触发），用于销毁弹窗内组件 */
  onClose?: () => void;
  icons?: Partial<IconSet>;
  labels?: Partial<ChromeLabels>;
}

/**
 * 全屏弹窗统一构建器：纯图标 chrome（关闭按钮），零固定文案。
 *
 * 弹窗必须挂到 body（不进渲染器容器）：position:fixed 在有 transform/filter 祖先时
 * 会退化为相对容器定位；容器形成层叠上下文时 z-index 只在上下文内比较。
 */
export function openDialog(options: DialogOptions = {}): DialogHandle {
  const { title, size = 'regular', dialogClass, contentClass, onClose } = options;

  const wrap = document.createElement('div');
  wrap.className = 'md-dialog-wrap';

  const dialog = document.createElement('div');
  dialog.className = size === 'large' ? 'md-dialog md-dialog-large' : 'md-dialog';
  if (dialogClass) dialog.classList.add(dialogClass);
  wrap.appendChild(dialog);

  const bar = document.createElement('div');
  bar.className = 'md-dialog-actions-bar';
  dialog.appendChild(bar);

  if (title) {
    const titleEl = document.createElement('span');
    titleEl.className = 'md-dialog-title';
    titleEl.textContent = title;
    bar.appendChild(titleEl);
  }

  const actions = document.createElement('div');
  actions.className = 'md-dialog-actions';
  bar.appendChild(actions);

  const content = document.createElement('div');
  content.className = contentClass ? `md-dialog-container ${contentClass}` : 'md-dialog-container';
  dialog.appendChild(content);

  let closed = false;
  let stopTheme: (() => void) | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    stopTheme?.();
    document.removeEventListener('keydown', onKeyDown);
    wrap.remove();
    onClose?.();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  const icons = resolveIcons(options.icons);
  const labels = resolveLabels(options.labels);
  const closeBtn = createIconButton(labels.close, icons.close, 'md-dialog-btn');
  closeBtn.addEventListener('click', close);
  bar.appendChild(closeBtn);

  wrap.addEventListener('click', (e: MouseEvent) => {
    if (e.target === wrap) close();
  });

  document.body.appendChild(wrap);
  if (options.themeSource) {
    let names: string[] = [];
    const syncTheme = (theme: ThemeSnapshot) => {
      for (const name of names) wrap.style.removeProperty(name);
      names = Object.keys(theme.variables);
      for (const [name, value] of Object.entries(theme.variables)) wrap.style.setProperty(name, value);
    };
    syncTheme(readTheme(options.themeSource));
    stopTheme = observeTheme(options.themeSource, syncTheme);
  }
  return { wrap, content, actions, close };
}
