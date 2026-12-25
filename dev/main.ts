/**
 * dev 演示页：以「产品侧视角」接入渲染器。
 *
 * - 顶部导航切换 dev/tests/*.md 里的 fixture（与原工程一致的多 tab 结构）
 * - 专项演示：流式渲染（逐块追加，含未闭合语法的 chunk 边界）、renderCode 独立渲染
 * - mind.md 故意不注册组件：演示未注册语言自动降级为纯代码块
 */
import { Renderer, renderCode } from '@/index';
import { createEChartsComponent } from '@/optional/echarts';
import { createMermaidComponent } from '@/optional/mermaid';
import { createCsvComponent } from '@/optional/csv';
import { createHtmlComponent } from '@/optional/html';
import { createMathExtension } from '@/optional/math';
import { createTableEnhancer } from '@/optional/table';

import * as echarts from 'echarts';
import mermaid from 'mermaid';
import Papa from 'papaparse';
import katex from 'katex';
import 'katex/dist/katex.min.css';

const nav = document.getElementById('nav') as HTMLElement;
const content = document.getElementById('content') as HTMLElement;
const host = document.getElementById('render-host') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;

// ===== 渲染器（产品侧接入示例） =====
const renderer = new Renderer(host, {
  components: {
    echarts: createEChartsComponent(echarts as any),
    mermaid: createMermaidComponent(mermaid as any),
    mmd: createMermaidComponent(mermaid as any),
    csv: createCsvComponent(Papa as any),
    html: createHtmlComponent(),
  },
  extensions: createMathExtension(katex as any),
  domMounters: [createTableEnhancer()],
  // 零文案：内置 UI 只有图标，这里演示 aria-label 全覆盖为中文
  labels: {
    copy: '复制',
    copied: '已复制',
    download: '下载',
    fullscreen: '全屏',
    close: '关闭',
    preview: '预览',
    code: '代码',
    more: '更多',
    wrapOn: '自动换行',
    wrapOff: '取消换行',
    viewSource: '查看源码',
  },
  onComponentError(err, code) {
    console.warn('[component error]', code.lang, err);
  },
});

// ===== 导航 =====
type Demo = { label: string; run: () => void | Promise<void> };

const fixtures: Array<{ label: string; file: string }> = [
  { label: '基础排版', file: 'basic.md' },
  { label: '表格', file: 'table.md' },
  { label: '代码块', file: 'code.md' },
  { label: '数学公式', file: 'math.md' },
  { label: 'ECharts', file: 'echarts.md' },
  { label: 'Mermaid', file: 'mermaid.md' },
  { label: 'CSV 表格', file: 'csv.md' },
  { label: '思维导图', file: 'mind.md' },
  { label: 'HTML 预览', file: 'html.md' },
  { label: '混合内容', file: 'mixed.md' },
];

let streamTimer: number | null = null;
let activeBtn: HTMLButtonElement | null = null;

function stopStream(): void {
  if (streamTimer !== null) {
    clearInterval(streamTimer);
    streamTimer = null;
  }
  status.style.display = 'none';
}

function setActive(btn: HTMLButtonElement): void {
  activeBtn?.classList.remove('active');
  btn.classList.add('active');
  activeBtn = btn;
}

function makeButton(label: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.textContent = label;
  btn.addEventListener('click', () => {
    stopStream();
    setActive(btn);
    onClick();
  });
  nav.appendChild(btn);
  return btn;
}

function resetViews(): void {
  renderer.clear();
  renderer.domElement.style.display = '';
  content.classList.remove('narrow');
  host.innerHTML = '';
  host.appendChild(renderer.domElement);
}

async function loadFixture(file: string): Promise<void> {
  resetViews();
  const resp = await fetch(`/tests/${file}`);
  if (!resp.ok) throw new Error(`加载失败: ${resp.status}`);
  renderer.setContent(await resp.text());
}

// fixture 按钮
const title = document.createElement('span');
title.className = 'nav-title';
title.textContent = '测试文件：';
nav.appendChild(title);

for (const { label, file } of fixtures) {
  makeButton(label, () => { void loadFixture(file); });
}

const sep = document.createElement('span');
sep.className = 'nav-sep';
nav.appendChild(sep);

// 流式渲染
makeButton('流式渲染', () => {
  resetViews();
  renderer.clear();

  const chunks = [
    '# 流式渲染测试\n\n',
    '这段文字是**逐步**渲染的，注意暂存区不会出现裸露的 `**`、`$`、半截 URL。\n\n',
    '## 代码块（未闭合时走 pending 插槽）\n\n```javascript\nfunction hello() {\n',
    '  console.log("Streaming!");\n',
    '}\n```\n\n',
    '## 数学公式\n\n$$\n',
    'f(x) = x^2 + 2x + 1\n',
    '$$\n\n',
    '## 表格\n\n| A | B | C |\n|---|---|---|\n',
    '| 1 | 2 | 3 |\n',
    '| 4 | 5 | 6 |\n\n',
    '## ECharts（围栏闭合后挂载组件）\n\n```echarts\n{\n  "title": { "text": "流式渲染图表" },\n  "xAxis": { "type": "category", "data": ["A", "B", "C", "D"] },\n  "yAxis": { "type": "value" },\n  "series": [{ "data": [10, 20, 30, 40], "type": "bar", "itemStyle": { "color": "#598FFA" } }]\n}\n```\n\n',
    '## 未闭合语法（chunk 边界切在语法中间）\n\n',
    '长链接：[官方文档](https://example.com/a/really/long/path/with-many-segments?v=1&x=2',
    ') 闭合。\n\n',
    '行内代码：`npm run build',
    '` 闭合。\n\n',
    '强调：**重点内容',
    '** 闭合。\n\n',
    '行内公式：$x^2 + y',
    '$ 闭合。\n\n',
    'autolink：<https://example.com/a/b',
    '> 闭合。\n\n',
    '流式渲染完成。\n',
  ];

  let i = 0;
  status.style.display = 'block';
  status.textContent = `流式追加 0 / ${chunks.length}`;
  streamTimer = window.setInterval(() => {
    if (i >= chunks.length) {
      stopStream();
      return;
    }
    renderer.appendContent(chunks[i]);
    i++;
    status.textContent = `流式追加 ${i} / ${chunks.length}`;
  }, 400);
});

// renderCode 独立渲染
makeButton('renderCode', () => {
  stopStream();
  resetViews();
  content.classList.add('narrow');
  renderer.domElement.style.display = 'none';

  const titled = document.createElement('div');
  host.appendChild(titled);
  renderCode(titled, JSON.stringify({ name: 'test', items: [1, 2, 3] }, null, 2), 'json', {
    highlightjs: renderer.highlighter,
  });

  const plain = document.createElement('div');
  plain.style.marginTop = '16px';
  host.appendChild(plain);
  renderCode(plain, 'SELECT id, name FROM users WHERE active = 1;', 'sql', {
    highlightjs: renderer.highlighter,
  });
});

// 默认加载混合内容
void (async () => {
  const mixedBtn = Array.from(nav.querySelectorAll('button'))
    .find(b => b.textContent === '混合内容') as HTMLButtonElement | undefined;
  if (mixedBtn) setActive(mixedBtn);
  await loadFixture('mixed.md');
})();
