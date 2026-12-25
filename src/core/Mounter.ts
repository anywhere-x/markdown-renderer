import { isFenceClosed } from '../streaming/tail';
import { mountPendingWave, type PendingWaveHandle } from '../ui/pending-wave';
import { renderImageBlock, renderTableBlock } from '../builtin/render-block';
import type { PendingResource } from '../types/resources';
import type { ComponentHandle, CodeInfo, RenderContext, ImageData, TableData } from '../types/component';
import type Renderer from './Renderer';

/** 已挂载实例的包装：统一 destroy 入口；支持异步 mount（Promise 句柄） */
class Mounted {
  handle: ComponentHandle | { destroy?(): void } | null = null;
  destroyed = false;

  constructor(handle: ComponentHandle | { destroy?(): void } | Promise<ComponentHandle | void> | null) {
    if (handle && typeof (handle as Promise<ComponentHandle | void>).then === 'function') {
      (handle as Promise<ComponentHandle | void>).then(h => {
        if (this.destroyed) {
          // 竞态：destroy 先于 mount 完成，立即回收
          h?.destroy?.();
        } else {
          this.handle = h || null;
        }
      }).catch(() => { /* 异步失败由调用方 onComponentError 上报 */ });
    } else {
      this.handle = handle as ComponentHandle | null;
    }
  }

  resize(): void {
    if (this.destroyed) return;
    const r = (this.handle as ComponentHandle | null)?.resize;
    if (r) {
      try { r.call(this.handle!); } catch (e) { /* ignore */ }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const d = (this.handle as ComponentHandle | null)?.destroy;
    if (d) {
      try { d.call(this.handle!); } catch (e) { /* ignore */ }
    }
    this.handle = null;
  }
}

/**
 * 消费 Parser 的 pendingResources：把占位符替换为卡片/组件实例。
 *
 * - permanent 桶：随已提交 DOM 持久存在；
 * - tentative 桶：流式每帧清除重建；
 * - pending 插槽：未闭合代码块（awaitComplete 组件）的占位由 options.onPending 接管，
 *   节点跨帧复用（appendChild 移植不重建，CSS 动画不重置），围栏闭合后释放。
 */
export default class Mounter {
  private _renderer: Renderer;
  private _permanentBucket: Mounted[];
  private _tentativeBucket: Mounted[];
  private _isTentative: boolean;
  private _pendingEl: HTMLElement | null = null;
  private _pendingHandle: { destroy?(): void } | null = null;
  private _pendingWave: PendingWaveHandle | null = null;

  constructor(renderer: Renderer) {
    this._renderer = renderer;
    this._permanentBucket = [];
    this._tentativeBucket = [];
    this._isTentative = false;
  }

  setTentativeMode(isTentative: boolean): void {
    this._isTentative = isTentative;
  }

  /** DOM 写入完成后的钩子：触发产品侧 domMounters（自定义占位符挂载） */
  domMounted(root: HTMLElement, tentative: boolean): void {
    const mounters = this._renderer.options.domMounters;
    if (!mounters || mounters.length === 0) return;
    for (const m of mounters) {
      let handle: { destroy?(): void } | void;
      try {
        handle = m(root, { tentative });
      } catch (e) {
        this._renderer.options.onComponentError?.(e, { lang: '', text: '', raw: '', complete: true });
        continue;
      }
      if (handle) {
        (this._isTentative ? this._tentativeBucket : this._permanentBucket).push(new Mounted(handle));
      }
    }
  }

  processResources(pendingResources: PendingResource[], containerEl: HTMLElement): void {
    const bucket = this._isTentative ? this._tentativeBucket : this._permanentBucket;
    for (const resInfo of pendingResources) {
      const domElement = containerEl.querySelector('#' + resInfo.id) as HTMLElement | null;
      if (!domElement) continue;

      const mounted = this._mountResource(resInfo, domElement);
      bucket.push(mounted);
    }
  }

  private _mountResource(resInfo: PendingResource, domElement: HTMLElement): Mounted {
    switch (resInfo.type) {
      case 'code':
        return this._mountCode(domElement, resInfo.code);
      case 'image':
        return this._mountImage(domElement, resInfo.imageData);
      case 'table':
        return this._mountTable(domElement, resInfo.tableData);
    }
  }

  private _mountCode(domElement: HTMLElement, code: { text: string; lang: string; raw: string }): Mounted {
    const renderer = this._renderer;
    const registry = renderer.registry;
    const factory = registry.get(code.lang) || null;
    const complete = isFenceClosed(code.raw);

    const codeInfo: CodeInfo = { ...code, complete };

    // 需要完整内容的组件：流式中围栏未闭合时交给 pending 插槽
    const awaitComplete = factory ? (factory.awaitComplete ?? true) : false;
    if (factory && awaitComplete && !complete) {
      this._attachPending(domElement, codeInfo);
      return new Mounted(null);
    }

    const cardFactory = renderer.options.codeBlock;
    const ctx = this._buildContext();
    let handle: ComponentHandle | void;
    try {
      handle = cardFactory
        ? cardFactory(domElement, { code: codeInfo, component: factory }, ctx)
        : renderer.defaultCodeBlock(domElement, { code: codeInfo, component: factory }, ctx);
    } catch (e) {
      renderer.options.onComponentError?.(e, codeInfo);
      // 卡片工厂失败：降级为纯代码渲染，保证内容不丢
      try {
        handle = renderer.defaultCodeBlock(domElement, { code: codeInfo, component: null }, ctx);
      } catch (e2) {
        handle = undefined;
      }
    }
    return new Mounted(handle || null);
  }

  /**
   * pending 插槽：未闭合代码块的占位。
   *
   * 关键：节点挂在 renderer.pendingDom（暂存区之后的常驻容器），
   * 不参与 tentative 的每帧 innerHTML 替换 —— 否则节点每次被摘下再插入，
   * CSS 动画会从 0 重新计时，流式追加时"每加一个字就闪一下"。
   *
   * 缺省形态：16:9 占位块 + 波动点阵（零文案）；产品侧可用 onPending 完全接管。
   */
  private _attachPending(target: HTMLElement, code: CodeInfo): void {
    this.ensurePending(code);
    // 暂存区里的占位 div 隐藏，避免出现空白块
    target.hidden = true;
  }

  /**
   * 确保 pending 占位已挂载到常驻容器。
   *
   * 节点创建一次后跨帧复用（不重建、不重插），动画因此连续。
   */
  ensurePending(code: CodeInfo): void {
    if (!this._pendingEl) {
      this._pendingEl = document.createElement('div');
      this._pendingEl.className = 'md-pending';
      this._pendingEl.setAttribute('aria-hidden', 'true');

      const slot = this._renderer.options.onPending;
      if (slot) {
        try {
          this._pendingHandle = slot(this._pendingEl, code) || null;
        } catch (e) {
          this._renderer.options.onComponentError?.(e, code);
          this._pendingHandle = null;
        }
      } else {
        // 内置形态：16:9 画布点阵波动（逐点计算波场，零文案无底色）
        this._pendingWave = mountPendingWave(this._pendingEl);
      }
    }

    // 已挂载时不重插：重插会让所有动画从 0 重新计时
    if (this._pendingEl.parentElement !== this._renderer.pendingDom) {
      this._renderer.pendingDom.appendChild(this._pendingEl);
      // 首次挂载后才有真实尺寸，通知画布重新测量
      this._pendingWave?.resize();
    }
  }

  /** 围栏闭合或整体销毁时释放 pending 插槽（下一轮重新创建节点） */
  resetPending(): void {
    if (this._pendingWave) {
      this._pendingWave.destroy();
      this._pendingWave = null;
    }
    if (this._pendingHandle) {
      try { this._pendingHandle.destroy?.(); } catch (e) { /* ignore */ }
      this._pendingHandle = null;
    }
    if (this._pendingEl) {
      this._pendingEl.remove();
      this._pendingEl = null;
    }
    if (this._renderer.pendingDom) {
      this._renderer.pendingDom.innerHTML = '';
    }
  }

  private _mountImage(domElement: HTMLElement, imageData: ImageData): Mounted {
    const factory = this._renderer.options.imageBlock;
    const ctx = this._buildContext();
    if (factory) {
      try {
        const handle = factory(domElement, imageData, ctx);
        return new Mounted(handle || null);
      } catch (e) {
        this._renderer.options.onComponentError?.(e, {
          lang: 'image', text: imageData.src, raw: '', complete: true,
        });
        // 工厂失败：回退到默认实现，保证图片不丢
        domElement.innerHTML = '';
      }
    }
    renderImageBlock(domElement, imageData);
    return new Mounted(null);
  }

  private _mountTable(domElement: HTMLElement, tableData: TableData): Mounted {
    const factory = this._renderer.options.tableBlock;
    const ctx = this._buildContext();
    if (factory) {
      try {
        const handle = factory(domElement, tableData, ctx);
        return new Mounted(handle || null);
      } catch (e) {
        this._renderer.options.onComponentError?.(e, {
          lang: 'table', text: JSON.stringify(tableData.header), raw: '', complete: true,
        });
        domElement.innerHTML = '';
      }
    }
    renderTableBlock(domElement, tableData);
    return new Mounted(null);
  }

  private _buildContext(fullscreen = false): RenderContext {
    const renderer = this._renderer;
    return {
      renderer,
      props: renderer.options.props || {},
      htmlEscape: renderer.htmlEscape,
      safeUrl: renderer.safeUrl,
      // 组件内渲染富文本的正规入口（不需要摸 renderer.parser）
      parseInline: (markdown: string) => renderer.parser.renderInline(markdown),
      // 全局文案与图标：产品侧只配 options.labels / codeCard.icons 即可
      labels: renderer.labels,
      icons: renderer.icons,
      fullscreen,
    };
  }

  clearTentative(): void {
    for (const mounted of this._tentativeBucket) {
      mounted.destroy();
    }
    this._tentativeBucket.length = 0;
  }

  resizeAll(): void {
    const resize = (bucket: Mounted[]) => {
      for (const mounted of bucket) {
        mounted.resize();
      }
    };
    resize(this._permanentBucket);
    resize(this._tentativeBucket);
  }

  destroyAll(): void {
    this.clearTentative();
    for (const mounted of this._permanentBucket) {
      mounted.destroy();
    }
    this._permanentBucket.length = 0;
    this.resetPending();
  }
}
