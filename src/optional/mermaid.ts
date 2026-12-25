import type { ComponentFactory, ComponentHandle, CodeInfo } from '../types/component';
import { downloadByBase64, withTimestamp } from '../utils/file';
import { normalizeMermaidSource } from './mermaid-normalize';
import { colorToHex, observeTheme, readTheme, type ThemeSnapshot } from '../ui/theme';

/** mermaid 最小接口（peer 库由产品侧注入） */
export interface MermaidLibrary {
  initialize(options: Record<string, unknown>): void;
  /** 第三个参数指定临时渲染容器（缺省 mermaid 会插到 document.body） */
  render(id: string, text: string, container?: Element | string): Promise<{ svg: string }>;
}

export interface MermaidComponentOptions {
  /** 行内展示最大高度，缺省 500px */
  maxHeight?: number;
  /** 下载文件名工厂；缺省 `${lang || 'mermaid'}_<yyyyMMdd_HHmmss>.png` */
  fileName?: (code: CodeInfo) => string;
}

const MAX_HEIGHT_DEFAULT = 500;

let globalId = 0;

/** 从 CSS 令牌读取横向内边距，保证排版宽度与显示留白同源（接入方改变量即生效） */
function readPaddingX(target: HTMLElement): number {
  if (typeof document === 'undefined') return 20;
  const raw = getComputedStyle(target).getPropertyValue('--md-mermaid-padding-x');
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : 20;
}

function mermaidTheme(theme: ThemeSnapshot): Record<string, unknown> {
  const c = Object.fromEntries(Object.entries(theme.colors).map(([name, color]) => [name, colorToHex(color)]));
  return {
    startOnLoad: false, theme: 'base',
    themeVariables: {
      darkMode: theme.mode === 'dark', background: c.surface, textColor: c.text,
      primaryColor: c.raised, primaryTextColor: c.text, primaryBorderColor: c.primary,
      secondaryColor: c.surface, secondaryTextColor: c.text, secondaryBorderColor: c.border,
      tertiaryColor: c.background, tertiaryTextColor: c.text, tertiaryBorderColor: c.border,
      lineColor: c.secondary, mainBkg: c.raised, nodeBorder: c.primary,
      clusterBkg: c.surface, clusterBorder: c.border, edgeLabelBackground: c.surface,
      titleColor: c.heavy, actorBkg: c.raised, actorBorder: c.primary,
      actorTextColor: c.text, signalColor: c.secondary, signalTextColor: c.text,
      labelBoxBkgColor: c.raised, labelBoxBorderColor: c.border, labelTextColor: c.text,
      noteBkgColor: c.raised, noteTextColor: c.text, noteBorderColor: c.border,
      taskBkgColor: c.raised, taskTextColor: c.text, taskBorderColor: c.primary,
      sectionBkgColor: c.surface, altSectionBkgColor: c.background,
      pie1: c.series1, pie2: c.series2, pie3: c.series3, pie4: c.series4, pie5: c.series5, pie6: c.series6,
      pieTitleTextColor: c.heavy, pieSectionTextColor: c.text, pieLegendTextColor: c.text,
    },
  };
}

/**
 * 全局串行队列：mermaid 并行渲染会抢内部临时节点，历史上出现过
 * "A 卡片的图渲染到 B 卡片上"的串渲染，必须串行。
 */
let renderQueue: Promise<unknown> = Promise.resolve();

/**
 * 渲染用 scratch 容器：承接 mermaid 的临时节点。
 *
 * 不传 container 时 mermaid 会把临时 div 直接插到 document.body（实测高度可达数百 px），
 * flex/grid 布局下会撑开页面再收回 ⇒ 整屏抖动。
 *
 * 这里的三条约束缺一不可：
 * 1. 宽度 = 目标容器实际宽度 —— mermaid 会按容器宽度做动态排版，完全离屏/零宽会排错；
 * 2. position:absolute + height:0 + overflow:hidden —— 脱离文档流且不扩展滚动区域，零布局影响；
 * 3. visibility:hidden（而非 display:none）—— 保留布局树，getBBox 等测量才有效。
 */
function createScratchContainer(width: number): HTMLElement {
  const scratch = document.createElement('div');
  scratch.setAttribute('aria-hidden', 'true');
  scratch.style.cssText =
    `position:absolute;top:0;left:0;width:${Math.max(width, 1)}px;height:0;` +
    'overflow:hidden;visibility:hidden;pointer-events:none;contain:layout;';
  document.body.appendChild(scratch);
  return scratch;
}

/**
 * Mermaid 可选组件工厂：产品侧显式创建并注册。
 * 渲染失败 → 抛错，框架降级为纯代码视图（零文案：不渲染错误占位）。
 */
export function createMermaidComponent(mermaid: MermaidLibrary, opts: MermaidComponentOptions = {}): ComponentFactory {
  const maxHeight = opts.maxHeight ?? MAX_HEIGHT_DEFAULT;

  return {
    mode: 'codeAndPreview',
    awaitComplete: true,
    mount(target, code, ctx) {
      let destroyed = false;
      let renderVersion = 0;
      let lastColors = '';
      let cleanup: (() => void) | null = null;
      let svgContainer: HTMLDivElement | null = null;
      let scratch: HTMLElement | null = null;

      const disposeScratch = (): void => {
        // mermaid 在 scratch 内留下的临时节点随整块移除一起释放
        scratch?.remove();
        scratch = null;
      };

      const doRender = async (version: number): Promise<void> => {
        if (destroyed || version !== renderVersion) return;
        try {
          const theme = readTheme(target);
          mermaid.initialize(mermaidTheme(theme));
          lastColors = JSON.stringify([theme.mode, theme.colors]);
          const id = 'md-mmd-' + (++globalId);

          const source = normalizeMermaidSource(code.text);
          // 取目标容器的真实可用宽度（扣掉内边距），保证 mermaid 的动态排版与最终展示一致
          const available = target.clientWidth || target.getBoundingClientRect().width || 600;
          const width = Math.max(available - readPaddingX(target) * 2, 120);
          scratch = createScratchContainer(width);

          const { svg } = await mermaid.render(id, source, scratch);
          disposeScratch();
          if (destroyed || version !== renderVersion) return;

          const nextContainer = document.createElement('div');
          nextContainer.className = 'md-mermaid-chart-area';
          nextContainer.innerHTML = svg;

          const svgEl = nextContainer.querySelector('svg');
          if (!svgEl) {
            if (svgContainer) svgContainer.replaceWith(nextContainer);
            else target.appendChild(nextContainer);
            svgContainer = nextContainer;
            return;
          }

          const viewBox = svgEl.getAttribute('viewBox');
          let nativeWidth = 800, nativeHeight = 400;
          if (viewBox) {
            const parts = viewBox.split(/[\s,]+/).map(Number);
            if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
              nativeWidth = parts[2];
              nativeHeight = parts[3];
            }
          }

          svgEl.removeAttribute('width');
          svgEl.removeAttribute('height');
          svgEl.removeAttribute('style');

          const previousTransform = svgContainer?.querySelector('svg')?.style.transform;
          cleanup?.();
          cleanup = null;
          if (ctx.fullscreen) {
            cleanup = setupZoom(nextContainer, svgEl, nativeWidth, nativeHeight, previousTransform);
          } else {
            nextContainer.style.cssText = `display:flex;justify-content:center;align-items:center;overflow:hidden;max-height:${maxHeight}px`;
            svgEl.style.cssText = `display:block;max-width:100%;height:auto;max-height:${maxHeight}px;margin:0 auto;`;
          }

          if (svgContainer) svgContainer.replaceWith(nextContainer);
          else target.appendChild(nextContainer);
          svgContainer = nextContainer;
        } catch (e) {
          disposeScratch();
          if (destroyed) return;
          throw e;
        }
      };

      const enqueueRender = () => {
        const version = ++renderVersion;
        renderQueue = renderQueue.then(() => doRender(version)).catch(e => {
          disposeScratch();
          if (!destroyed && version === renderVersion) ctx.renderer.options.onComponentError?.(e, code);
        });
      };
      enqueueRender();
      const stopTheme = observeTheme(target, theme => {
        if (JSON.stringify([theme.mode, theme.colors]) !== lastColors) enqueueRender();
      });

      const handle: ComponentHandle = {
        destroy: () => {
          destroyed = true;
          renderVersion++;
          stopTheme();
          cleanup?.();
          cleanup = null;
          svgContainer?.remove();
          svgContainer = null;
          disposeScratch();
        },
        download: () => {
          const svgEl = svgContainer?.querySelector('svg') as SVGSVGElement | null;
          if (!svgEl) return;

          const cloned = svgEl.cloneNode(true) as SVGSVGElement;
          cloned.setAttribute('style', 'opacity:1;position:relative;left:0;top:0;');

          const viewBox = cloned.getAttribute('viewBox');
          let outW = 1600, outH = 900;
          if (viewBox) {
            const parts = viewBox.split(/[\s,]+/).map(Number);
            if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
              const ratio = parts[3] / parts[2];
              outW = 2000;
              outH = Math.round(outW * ratio);
            }
          }
          cloned.setAttribute('width', outW + 'px');
          cloned.setAttribute('height', outH + 'px');

          const svgData = 'data:image/svg+xml;base64,' + window.btoa(unescape(encodeURIComponent(cloned.outerHTML)));
          const img = new Image();
          const background = readTheme(target).colors.surface;
          img.src = svgData;
          img.style.cssText = 'position:fixed;top:-9999px;left:-9999px;pointer-events:none;';
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const c2d = canvas.getContext('2d');
            if (!c2d) { img.remove(); return; }
            canvas.width = outW * 2;
            canvas.height = outH * 2;
            c2d.fillStyle = background;
            c2d.fillRect(0, 0, canvas.width, canvas.height);
            c2d.drawImage(img, 0, 0, canvas.width, canvas.height);
            const name = opts.fileName ? opts.fileName(code) : withTimestamp(`${code.lang || 'mermaid'}.png`);
            downloadByBase64(name, canvas.toDataURL('image/png'));
            img.remove();
          };
          document.body.appendChild(img);
        },
      };
      return handle;
    },
  };
}

/**
 * 全屏态：滚轮/拖拽缩放平移（纯图标工具条，零文案）。
 *
 * svgContainer 用 absolute inset:0 铺满弹窗内容区：不参与内容高度计算，
 * 因此不会把 .md-dialog-container 撑出纵向滚动条。
 */
function setupZoom(container: HTMLDivElement, svgEl: SVGSVGElement, nativeWidth: number, nativeHeight: number, previousTransform?: string): () => void {
  const previous = previousTransform?.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/);
  let scale = previous ? Number(previous[3]) : 1;
  let offsetX = previous ? Number(previous[1]) : 0, offsetY = previous ? Number(previous[2]) : 0;
  let isDragging = false;
  let startX = 0, startY = 0;

  container.classList.add('md-mermaid-chart-area--fullscreen');
  container.style.cssText = 'position:absolute;inset:0;overflow:hidden;cursor:grab;';
  svgEl.style.cssText = `transform-origin:0 0;position:absolute;left:0;top:0;opacity:0;width:${nativeWidth}px;height:${nativeHeight}px;`;

  const applyTransform = () => {
    svgEl.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
  };

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.className = 'md-mermaid-scale-slider';
  slider.min = '10';
  slider.max = '500';
  slider.value = '100';

  const updateSlider = () => {
    slider.value = String(Math.min(500, Math.max(10, Math.round(scale * 100))));
  };

  const fitScale = () => {
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw > 0 && ch > 0 && nativeWidth > 0 && nativeHeight > 0) {
      const sw = (cw - 40) / nativeWidth;
      const sh = (ch - 40) / nativeHeight;
      scale = Math.max(Math.min(sw, sh), 0.1);
      offsetX = (cw - nativeWidth * scale) / 2;
      offsetY = (ch - nativeHeight * scale) / 2;
      applyTransform();
      svgEl.style.opacity = '1';
      updateSlider();
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.max(0.1, Math.min(5, scale * factor));
    const rect = container.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    offsetX = mx - (mx - offsetX) * (newScale / scale);
    offsetY = my - (my - offsetY) * (newScale / scale);
    scale = newScale;
    applyTransform();
    updateSlider();
  };

  const onMouseDown = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('.md-mermaid-scale-toolbar')) return;
    isDragging = true;
    startX = e.clientX - offsetX;
    startY = e.clientY - offsetY;
    container.style.cursor = 'grabbing';
    e.preventDefault();
  };
  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging) return;
    offsetX = e.clientX - startX;
    offsetY = e.clientY - startY;
    applyTransform();
  };
  const onMouseUp = () => {
    isDragging = false;
    container.style.cursor = 'grab';
  };

  container.addEventListener('wheel', onWheel, { passive: false });
  container.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  const toolbar = document.createElement('div');
  toolbar.className = 'md-mermaid-scale-toolbar';
  toolbar.appendChild(slider);
  container.appendChild(toolbar);

  slider.addEventListener('input', () => {
    scale = parseInt(slider.value) / 100;
    offsetX = (container.clientWidth - nativeWidth * scale) / 2;
    offsetY = (container.clientHeight - nativeHeight * scale) / 2;
    applyTransform();
  });

  const ro = new ResizeObserver(() => {
    if (container.clientWidth > 0 && container.clientHeight > 0) {
      if (previous) { applyTransform(); svgEl.style.opacity = '1'; updateSlider(); }
      else fitScale();
      ro.disconnect();
    }
  });
  ro.observe(container);

  return () => {
    ro.disconnect();
    container.removeEventListener('wheel', onWheel);
    container.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    toolbar.remove();
  };
}
