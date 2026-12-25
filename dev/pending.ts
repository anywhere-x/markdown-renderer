/**
 * Pending 占位验证页。
 *
 * 验证点：
 * 1. 未闭合代码块的占位是 16:9 淡点阵，局部明暗起伏，点始终可见；
 * 2. 占位节点挂在常驻容器里跨帧复用 —— 每追加一个字，同一 DOM 节点不重建，
 *    画布动画的时间持续累加（而不是每次都从 0 重来）；
 * 3. 围栏闭合后占位消失，组件/代码卡片正常挂载。
 */
import { Renderer } from '@/index';
import { createEChartsComponent } from '@/optional/echarts';
import { createMermaidComponent } from '@/optional/mermaid';
import { createHtmlComponent } from '@/optional/html';
import * as echarts from 'echarts';
import mermaid from 'mermaid';
import { mountPendingDots, type PendingDotsHandle } from './pending-dots';

const host = document.getElementById('host') as HTMLElement;
const input = document.getElementById('input') as HTMLTextAreaElement;
const slowToggle = document.getElementById('opt-slow') as HTMLInputElement;
const multiToggle = document.getElementById('opt-multi') as HTMLInputElement;
const pauseButton = document.getElementById('btn-pause') as HTMLButtonElement;
const spacingInput = document.getElementById('dot-spacing') as HTMLInputElement;
const spacingOutput = document.getElementById('dot-spacing-value') as HTMLOutputElement;
const patternInput = document.getElementById('motion-pattern') as HTMLSelectElement;
const themeInput = document.getElementById('theme-mode') as HTMLSelectElement;
const motion: { paused: boolean; spacing: number; pattern: 'wave' | 'relay' } = { paused: false, spacing: 18, pattern: 'relay' };
themeInput.addEventListener('change', () => {
  document.body.style.setProperty('--md-color-scheme', themeInput.value);
});
let pendingMotion: PendingDotsHandle | null = null;

const mNode = document.getElementById('m-node') as HTMLElement;
const mAnim = document.getElementById('m-anim') as HTMLElement;
const mFrames = document.getElementById('m-frames') as HTMLElement;
const mState = document.getElementById('m-state') as HTMLElement;

const SAMPLE = `# 流式 Pending 验证

下面这个 ECharts 代码块在流式过程中会先显示 **16:9 点阵呼吸占位**：

\`\`\`echarts
{
  "title": { "text": "流式渲染完成后出现" },
  "xAxis": { "type": "category", "data": ["A", "B", "C", "D"] },
  "yAxis": { "type": "value" },
  "series": [{ "type": "bar", "data": [12, 28, 9, 36] }]
}
\`\`\`

再跟一个 Mermaid：

\`\`\`mermaid
flowchart LR
  A[开始] --> B[处理] --> C[结束]
\`\`\`

结束。
`;

input.value = SAMPLE;

const renderer = new Renderer(host, {
  components: {
    echarts: createEChartsComponent(echarts as any),
    mermaid: createMermaidComponent(mermaid as any),
    html: createHtmlComponent(),
  },
  // Scope the motion study to this preview page via the existing pending slot.
  onPending(target) {
    target.style.setProperty('--md-pending-dot-spacing', `${motion.spacing}px`);
    const handle = mountPendingDots(target, motion);
    pendingMotion = handle;
    return {
      destroy() {
        handle.destroy();
        if (pendingMotion === handle) pendingMotion = null;
      },
    };
  },
  onComponentError: (e, code) => console.warn('[component error]', code.lang, e),
});

// ===== 指标采集：跟踪 pending 节点身份与动画进度 =====
let pendingRef: Element | null = null;
let frames = 0;

function resetMetrics(): void {
  pendingRef = null;
  frames = 0;
  mNode.textContent = '—';
  mNode.className = 'v';
  mAnim.textContent = '—';
  mFrames.textContent = '0';
  mState.textContent = 'idle';
  mState.className = 'v';
}

function sample(): void {
  frames++;
  mFrames.textContent = String(frames);

  const el = host.querySelector('.md-pending');
  if (!el) {
    pendingRef = null;
    mNode.textContent = '无';
    mNode.className = 'v';
    mAnim.textContent = '—';
    return;
  }

  // 节点身份：与上一帧是同一个 DOM 元素 ⇒ 复用成功
  const same = el === pendingRef;
  mNode.textContent = pendingRef === null ? '首次出现' : same ? '同一节点 ✓' : '被重建 ✗';
  mNode.className = `v ${pendingRef === null ? '' : same ? 'ok' : 'bad'}`;
  pendingRef = el;

  // Canvas does not expose CSS animations. Read the actual draw clock instead.
  if (pendingMotion) {
    const status = pendingMotion.reducedMotion ? '静态偏好' : motion.paused ? '已暂停' : '↑';
    mAnim.textContent = `${Math.round(pendingMotion.elapsedMs)} ms ${status}`;
    mAnim.className = 'v ok';
    mFrames.textContent = String(pendingMotion.frames);
  }
}

let raf = 0;
function startSampling(): void {
  cancelAnimationFrame(raf);
  const tick = () => {
    sample();
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
startSampling();

// ===== 流式控制 =====
let timer: number | null = null;

function stop(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  mState.textContent = 'stopped';
  mState.className = 'v';
}

function streamByChar(text: string): void {
  stop();
  resetMetrics();
  renderer.clear();
  mState.textContent = 'streaming';
  mState.className = 'v';

  let i = 0;
  const step = slowToggle.checked ? 50 : 16;
  timer = window.setInterval(() => {
    if (i >= text.length) {
      stop();
      return;
    }
    const chunk = text.slice(i, i + 1);
    i++;
    if (i === 1) renderer.setContent(chunk);
    else renderer.appendContent(chunk);
  }, step);
}

function streamByChunk(text: string): void {
  stop();
  resetMetrics();
  renderer.clear();
  mState.textContent = 'streaming';
  mState.className = 'v';

  // 故意把 chunk 边界切在围栏与 JSON 中间
  const chunks = text.match(/[\s\S]{1,12}/g) || [];
  let i = 0;
  timer = window.setInterval(() => {
    if (i >= chunks.length) {
      stop();
      return;
    }
    const chunk = chunks[i];
    i++;
    if (i === 1) renderer.setContent(chunk);
    else renderer.appendContent(chunk);
  }, 120);
}

function renderFull(text: string): void {
  stop();
  resetMetrics();
  renderer.setContent(text);
  mState.textContent = 'done';
  mState.className = 'v ok';
}

function previewMotion(): void {
  stop();
  resetMetrics();
  renderer.clear();
  renderer.setContent('```echarts\n{');
  mState.textContent = '动效预览';
  mState.className = 'v ok';
}

const MULTI_SAMPLE = `# 多个未闭合代码块

\`\`\`js
const a = 1;
\`\`\`

\`\`\`echarts
{ "title": { "text": "第二个" }, "xAxis": { "type": "category", "data": ["A","B"] }, "yAxis": { "type": "value" }, "series": [{ "type": "line", "data": [1,2] }] }
\`\`\`

\`\`\`mermaid
graph LR
  X --> Y
\`\`\`
`;

document.getElementById('btn-stream')!.addEventListener('click', () => {
  streamByChar(input.value);
});

document.getElementById('btn-chunk')!.addEventListener('click', () => {
  streamByChunk(input.value);
});

document.getElementById('btn-full')!.addEventListener('click', () => {
  renderFull(input.value);
});

document.getElementById('btn-stop')!.addEventListener('click', stop);
document.getElementById('btn-preview')!.addEventListener('click', previewMotion);
pauseButton.addEventListener('click', () => {
  motion.paused = !motion.paused;
  pauseButton.textContent = motion.paused ? '继续动效' : '暂停动效';
  pauseButton.setAttribute('aria-pressed', String(motion.paused));
});
spacingInput.addEventListener('input', () => {
  motion.spacing = spacingInput.valueAsNumber;
  spacingOutput.value = `${motion.spacing}px`;
  const target = host.querySelector<HTMLElement>('.md-pending');
  target?.style.setProperty('--md-pending-dot-spacing', `${motion.spacing}px`);
  pendingMotion?.resize();
});
patternInput.addEventListener('change', () => {
  motion.pattern = patternInput.value === 'relay' ? 'relay' : 'wave';
  pendingMotion?.resize();
});

multiToggle.addEventListener('change', () => {
  input.value = multiToggle.checked ? MULTI_SAMPLE : SAMPLE;
});

previewMotion();
