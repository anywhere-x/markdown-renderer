import { observeTheme, readTheme } from './theme';

/** Fixed dots with overlapping relay highlights and a persistent edge fade. */
export interface PendingWaveControls {
  paused: boolean;
  pattern: 'wave' | 'relay';
}

export interface PendingWaveHandle {
  readonly elapsedMs: number;
  readonly frames: number;
  readonly reducedMotion: boolean;
  resize(): void;
  destroy(): void;
}

const TAU = Math.PI * 2;
const FRAME_MS = 1000 / 60;

function smooth(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function noise(x: number, y: number, salt: number): number {
  const hash = (column: number, row: number): number => {
    const value = Math.sin(column * 127.1 + row * 311.7 + salt * 74.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const column = Math.floor(x);
  const row = Math.floor(y);
  const dx = smooth(x - column);
  const dy = smooth(y - row);
  const top = hash(column, row) * (1 - dx) + hash(column + 1, row) * dx;
  const bottom = hash(column, row + 1) * (1 - dx) + hash(column + 1, row + 1) * dx;
  return top * (1 - dy) + bottom * dy;
}

export function mountPendingWave(host: HTMLElement, controls: PendingWaveControls = { paused: false, pattern: 'relay' }): PendingWaveHandle {
  const canvas = document.createElement('canvas');
  canvas.className = 'md-pending-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);

  const context = canvas.getContext('2d');
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  let color = 'rgb(18, 18, 22)';
  let alphaMin = 0.06;
  let alphaMax = 0.5;
  let duration = 2.8;
  let speed = 1;
  let edgeFloor = 0.5;

  let dots: Array<{ path: Path2D; weights: number[]; phase: number; edgeFade: number }> = [];
  let width = 0;
  let height = 0;
  let elapsedMs = 0;
  let frames = 0;
  let raf = 0;
  let previousTime = performance.now();
  let paintBudget = 0;
  let destroyed = false;

  function paint(): void {
    if (!context || width <= 0 || height <= 0) return;
    context.clearRect(0, 0, width, height);
    context.fillStyle = color;

    const seconds = motionPreference.matches ? 0 : elapsedMs / 1000 * speed;
    // Both studies share the same dot geometry and opacity range. Compare timing
    // and continuity, rather than making one option darker to appear more active.
    const offsets = [0, 0.5, 0.25, 0.75];
    const pulses = offsets.map(offset => {
      const phase = (seconds / duration + offset) % 1;
      return smooth(phase / 0.14) * (1 - smooth((phase - 0.20) / 0.55));
    });
    for (const dot of dots) {
      let highlight = 0;
      if (controls.pattern === 'wave') {
        // A smooth phase map links neighboring dots without a diagonal sweep.
        highlight = Math.pow(0.5 + 0.5 * Math.cos(dot.phase - TAU * seconds / 2.6), 2);
      } else {
        for (let index = 0; index < dot.weights.length; index++) {
          highlight = Math.max(highlight, dot.weights[index] * pulses[index]);
        }
      }
      const alpha = motionPreference.matches ? alphaMin + (alphaMax - alphaMin) * 0.07 : alphaMin + (alphaMax - alphaMin) * highlight;
      context.globalAlpha = alpha * dot.edgeFade;
      context.fill(dot.path);
    }
    context.globalAlpha = 1;
    frames++;
  }

  function resize(): void {
    if (!context || destroyed) return;
    const rect = host.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    if (width <= 0 || height <= 0) return;
    // The pending slot is created while detached. Read scoped styles only after
    // attachment, when #host .md-pending actually matches and has real dimensions.
    const style = getComputedStyle(host);
    const spacing = Math.max(8, parseFloat(style.getPropertyValue('--md-pending-dot-spacing')) || 18);
    const radius = Math.max(0.5, parseFloat(style.getPropertyValue('--md-pending-dot-radius')) || 1.2);
    const read = (name: string, fallback: number): number => {
      const value = parseFloat(style.getPropertyValue(name));
      return Number.isFinite(value) ? value : fallback;
    };
    alphaMin = Math.max(0, Math.min(1, read('--md-pending-alpha-min', 0.06)));
    alphaMax = Math.max(alphaMin, Math.min(1, read('--md-pending-alpha-max', 0.5)));
    duration = Math.max(0.5, read('--md-pending-duration', 2.8));
    speed = Math.max(0, read('--md-pending-flow-speed', 1));
    edgeFloor = Math.max(0, Math.min(1, read('--md-pending-edge-opacity', 0.5)));
    // Resolve the semantic token after attachment so light-dark() follows the
    // component's current color-scheme. Never fall back to a legacy black RGB
    // value when the host is using the dark theme.
    color = readTheme(host).colors.pending;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const columns = Math.max(1, Math.floor(width / spacing));
    const rows = Math.max(1, Math.floor(height / spacing));
    const originX = (width - (columns - 1) * spacing) / 2;
    const originY = (height - (rows - 1) * spacing) / 2;
    const regions = [
      { x: 0.20, y: 0.28, rx: 0.22, ry: 0.34 },
      { x: 0.67, y: 0.65, rx: 0.26, ry: 0.30 },
      { x: 0.43, y: 0.71, rx: 0.23, ry: 0.29 },
      { x: 0.80, y: 0.23, rx: 0.21, ry: 0.30 },
    ];
    dots = [];
    for (let column = 0; column < columns; column++) {
      for (let row = 0; row < rows; row++) {
        const path = new Path2D();
        // Geometry is built only on resize, never by the animation loop.
        const x = originX + column * spacing;
        const y = originY + row * spacing;
        path.arc(x, y, radius, 0, TAU);
        const weights = regions.map(region => {
          const dx = (x / width - region.x) / region.rx;
          const dy = (y / height - region.y) / region.ry;
          const main = Math.exp(-2 * (dx * dx + dy * dy));
          const shoulder = Math.exp(-2.5 * ((dx - 0.55) ** 2 + (dy + 0.35) ** 2));
          return Math.min(1, (main + 0.45 * shoulder) / 1.25);
        });
        const phase = TAU * (2.2 * noise(x / 250, y / 220, 21) + 0.45 * noise(x / 100, y / 100, 55));
        const distance = Math.hypot((x - width / 2) / (width / 2), (y - height / 2) / (height / 2));
        const edgeFade = edgeFloor + (1 - edgeFloor) * (1 - smooth((distance - 0.45) / 0.65));
        dots.push({ path, weights, phase, edgeFade });
      }
    }
    paint();
  }

  function tick(now: number): void {
    if (destroyed) return;
    const delta = now - previousTime;
    previousTime = now;
    if (!controls.paused && !motionPreference.matches && !document.hidden) {
      elapsedMs += delta;
      paintBudget += delta;
      // Keep fractional time between frames. A small tolerance accommodates RAF
      // timestamp rounding, so a 60 Hz display does not randomly drop to 30 Hz.
      if (paintBudget >= FRAME_MS - 0.25) {
        paint();
        paintBudget = Math.max(0, paintBudget - FRAME_MS);
        if (paintBudget >= FRAME_MS) paintBudget = 0;
      }
    }
    raf = requestAnimationFrame(tick);
  }

  const observer = new ResizeObserver(resize);
  const updatePreference = (): void => { paint(); };
  motionPreference.addEventListener('change', updatePreference);
  observer.observe(host);
  const stopTheme = observeTheme(host, () => resize());
  resize();
  raf = requestAnimationFrame(tick);

  return {
    get elapsedMs() { return elapsedMs; },
    get frames() { return frames; },
    get reducedMotion() { return motionPreference.matches; },
    resize,
    destroy(): void {
      destroyed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      stopTheme();
      motionPreference.removeEventListener('change', updatePreference);
      canvas.remove();
    },
  };
}
