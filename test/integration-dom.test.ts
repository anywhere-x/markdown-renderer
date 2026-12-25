// @vitest-environment happy-dom
/**
 * 渲染器级集成测试（DOM 环境）。
 *
 * 覆盖产品侧真正会依赖、且此前完全没有测试保障的几条链路：
 * 1. imageBlock / tableBlock 工厂分派与默认兜底；
 * 2. RenderContext 下发 labels / icons / parseInline；
 * 3. Code And Preview 卡片初始态的按钮显隐（曾有 bug：要切一次 tab 才生效）；
 * 4. 组件 destroy 随卡片销毁被调用（防泄漏）。
 */
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { Renderer, createFileRefComponent, createFilesComponent } from '../src/index';
import type { ComponentFactory, ImageBlockFactory, TableBlockFactory } from '../src/index';

// happy-dom 未实现 ResizeObserver：桩掉即可，测试不依赖尺寸回调
beforeAll(() => {
  if (!(globalThis as any).ResizeObserver) {
    (globalThis as any).ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  }
});

const mounted: Renderer[] = [];

function createRenderer(options: ConstructorParameters<typeof Renderer>[1] = {}): Renderer {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const renderer = new Renderer(host, options);
  mounted.push(renderer);
  return renderer;
}

afterEach(() => {
  while (mounted.length) mounted.pop()!.destroy();
});

const codeAndPreview: ComponentFactory = {
  mode: 'codeAndPreview',
  mount() {
    return { destroy() {} };
  },
};

describe('imageBlock 工厂', () => {
  it('未配置时回退默认 <img>', () => {
    const renderer = createRenderer();
    renderer.setContent('![图](https://example.com/a.png)');
    const img = renderer.domElement.querySelector('img');
    expect(img).toBeTruthy();
    expect(img!.getAttribute('src')).toBe('https://example.com/a.png');
  });

  it('配置后被调用，并收到 src/alt 与上下文', () => {
    const calls: Array<{ src: string; alt: string }> = [];
    const imageBlock: ImageBlockFactory = (target, block, ctx) => {
      calls.push({ src: block.src, alt: block.alt });
      const el = document.createElement('figure');
      el.textContent = `custom:${block.src}`;
      expect(ctx.labels.download).toBeTypeOf('string');
      target.appendChild(el);
      return { destroy() {} };
    };

    const renderer = createRenderer({ imageBlock });
    renderer.setContent('![说明](https://example.com/b.png)');

    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ src: 'https://example.com/b.png', alt: '说明' });
    expect(renderer.domElement.querySelector('figure')?.textContent).toBe('custom:https://example.com/b.png');
  });

  it('工厂抛错时降级为默认图片（内容不丢）', () => {
    const imageBlock: ImageBlockFactory = () => {
      throw new Error('boom');
    };
    const renderer = createRenderer({ imageBlock });
    renderer.setContent('![x](https://example.com/c.png)');
    expect(renderer.domElement.querySelector('img')?.getAttribute('src')).toBe('https://example.com/c.png');
  });
});

describe('tableBlock 工厂', () => {
  it('未配置时回退默认表格', () => {
    const renderer = createRenderer();
    renderer.setContent('| a | b |\n| --- | --- |\n| 1 | 2 |');
    const table = renderer.domElement.querySelector('table');
    expect(table).toBeTruthy();
    expect(table!.querySelectorAll('th')).toHaveLength(2);
    expect(table!.querySelectorAll('tbody td')).toHaveLength(2);
  });

  it('配置后被调用，并收到表头与行列数据', () => {
    let captured: { header: string[]; rows: string[][] } | null = null;
    const tableBlock: TableBlockFactory = (target, block) => {
      captured = {
        header: block.header.map(c => c.text),
        rows: block.rows.map(r => r.map(c => c.text)),
      };
      const el = document.createElement('div');
      el.className = 'custom-table';
      target.appendChild(el);
      return { destroy() {} };
    };

    const renderer = createRenderer({ tableBlock });
    renderer.setContent('| 名称 | 数量 |\n| --- | --- |\n| 苹果 | 12 |');

    expect(captured).not.toBeNull();
    expect(captured!.header).toEqual(['名称', '数量']);
    expect(captured!.rows).toEqual([['苹果', '12']]);
    expect(renderer.domElement.querySelector('.custom-table')).toBeTruthy();
  });
});

describe('RenderContext 下发', () => {
  it('labels / icons 来自全局 options', () => {
    let seen: { labels: Record<string, string>; hasIcons: boolean } | null = null;
    const component: ComponentFactory = {
      mode: 'preview',
      mount(_target, _code, ctx) {
        seen = { labels: { ...ctx.labels }, hasIcons: typeof ctx.icons.copy === 'string' };
        return { destroy() {} };
      },
    };

    const renderer = createRenderer({
      components: { mylang: component },
      labels: { download: '下载文件' },
    });
    renderer.setContent('```mylang\nx\n```');

    expect(seen).not.toBeNull();
    expect(seen!.labels.download).toBe('下载文件');
    expect(seen!.labels.copy).toBe('copy'); // 未覆盖的保持缺省
    expect(seen!.hasIcons).toBe(true);
  });

  it('parseInline 走同一套安全规则', () => {
    let html = '';
    const component: ComponentFactory = {
      mode: 'preview',
      mount(_target, _code, ctx) {
        html = ctx.parseInline('**粗** [x](javascript:alert(1))');
        return { destroy() {} };
      },
    };

    const renderer = createRenderer({ components: { rich: component } });
    renderer.setContent('```rich\nx\n```');

    expect(html).toContain('<strong>粗</strong>');
    expect(html).not.toContain('javascript:');
  });
});

describe('Code And Preview 卡片', () => {
  it('初始预览态：换行/复制/全屏按钮显隐正确（无需先切 tab）', () => {
    const renderer = createRenderer({ components: { chart: codeAndPreview } });
    renderer.setContent('```chart\n{}\n```');

    // 换行按钮用 md-icon-btn--wrap，其余用 md-code-header-btn：统一按 aria-label 取
    const btns = Array.from(renderer.domElement.querySelectorAll<HTMLButtonElement>('.md-fence-actions button'));
    const byLabel = (label: string) => btns.find(b => b.getAttribute('aria-label') === label);

    expect(byLabel('wrap on')?.hidden).toBe(true);
    expect(byLabel('copy')?.hidden).toBe(true);
    expect(byLabel('fullscreen')?.hidden).toBe(false);

    // 切到代码态后反转
    const codeTab = renderer.domElement.querySelectorAll<HTMLButtonElement>('.md-code-tab')[1];
    codeTab.click();
    expect(byLabel('wrap on')?.hidden).toBe(false);
    expect(byLabel('copy')?.hidden).toBe(false);
    expect(byLabel('fullscreen')?.hidden).toBe(true);
  });

  it('组件实例随卡片销毁被回收', () => {
    let destroyed = 0;
    const component: ComponentFactory = {
      mode: 'preview',
      mount() {
        return { destroy() { destroyed++; } };
      },
    };

    const renderer = createRenderer({ components: { counted: component } });
    renderer.setContent('```counted\nx\n```');
    expect(destroyed).toBe(0);

    renderer.clear();
    expect(destroyed).toBe(1);
  });
});
describe('文件引用可选组件', () => {
  const baseCallbacks = {
    getFileDescription: async (symbol: string) => ({ fileName: symbol.split('/').pop() || symbol, fileSize: 10 }),
    getFileContent: async () => '# 嵌套标题\n\n正文**加粗**',
    getResourceUrl: (symbol: string) => `https://cdn.example.com${symbol}`,
  };

  it('Files 组件把每行交给 fileComponent 渲染', async () => {
    const mountedFiles: string[] = [];
    const fileComponent = (_target: HTMLElement, symbol: string) => {
      mountedFiles.push(symbol);
      return { destroy() {} };
    };

    const renderer = createRenderer({
      components: { files: createFilesComponent({ ...baseCallbacks, fileComponent }) },
    });
    renderer.setContent('```files\n[local]::/a/x.md\n[local]::/a/y.txt\n```');

    expect(mountedFiles).toEqual(['[local]::/a/x.md', '[local]::/a/y.txt']);
    expect(renderer.domElement.querySelectorAll('.md-file-host')).toHaveLength(2);
  });

  it('Ref 组件对 .md 走嵌套渲染（标题/加粗生效）', async () => {
    const renderer = createRenderer({
      components: { ref: createFileRefComponent(baseCallbacks) },
    });
    renderer.setContent('```ref\n[local]::/a/doc.md\n```');

    await new Promise(r => setTimeout(r, 0));
    const html = renderer.domElement.innerHTML;
    expect(html).toContain('<h1>嵌套标题</h1>');
    expect(html).toContain('<strong>加粗</strong>');
  });

  it('Ref 组件对文本文件包成围栏代码块', async () => {
    let received = '';
    const callbacks = {
      ...baseCallbacks,
      getFileDescription: async () => ({ fileName: 'app.ts', fileSize: 5 }),
      getFileContent: async () => 'const a = 1;',
    };
    const renderer = createRenderer({
      components: {
        ref: createFileRefComponent(callbacks),
        // 围栏语言取文件扩展名（app.ts → ts），组件按 ts 注册
        ts: {
          mode: 'preview',
          mount(target, code) { received = code.text; return { destroy() {} }; },
        },
      },
    });
    renderer.setContent('```ref\n[local]::/a/app.ts\n```');

    await new Promise(r => setTimeout(r, 0));
    expect(received).toContain('const a = 1;');
  });

  it('超过 maxRefFileSize 时交给 fileComponent，不读全文', async () => {
    let readContent = false;
    let chipSymbol = '';
    const callbacks = {
      ...baseCallbacks,
      getFileDescription: async () => ({ fileName: 'huge.log', fileSize: 999999 }),
      getFileContent: async () => { readContent = true; return ''; },
      maxRefFileSize: 1024,
      fileComponent: (_t: HTMLElement, s: string) => { chipSymbol = s; return { destroy() {} }; },
    };

    const renderer = createRenderer({ components: { ref: createFileRefComponent(callbacks) } });
    renderer.setContent('```ref\n[local]::/a/huge.log\n```');

    await new Promise(r => setTimeout(r, 0));
    expect(readContent).toBe(false);
    expect(chipSymbol).toBe('[local]::/a/huge.log');
  });

  it('加载失败时渲染失败态而不是崩溃', async () => {
    const callbacks = {
      ...baseCallbacks,
      getFileDescription: async () => { throw new Error('permission denied'); },
    };
    const renderer = createRenderer({ components: { ref: createFileRefComponent(callbacks) } });
    renderer.setContent('```ref\n[local]::/a/x.md\n```');

    await new Promise(r => setTimeout(r, 0));
    expect(renderer.domElement.textContent).toContain('permission denied');
  });
});
