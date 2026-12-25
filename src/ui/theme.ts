/** Resolve CSS colors for canvas/SVG libraries, and share one event-driven watcher. */
const COLOR_TOKENS = {
  text: '--md-color-text',
  heavy: '--md-color-text-heavy',
  secondary: '--md-color-text-light',
  muted: '--md-color-text-ignore',
  background: '--md-color-bg',
  surface: '--md-color-bg-light',
  raised: '--md-color-bg-heavy',
  border: '--md-color-border',
  primary: '--md-color-primary',
  error: '--md-color-error',
  pending: '--md-pending-dot-color',
  series1: '--md-chart-color-1',
  series2: '--md-chart-color-2',
  series3: '--md-chart-color-3',
  series4: '--md-chart-color-4',
  series5: '--md-chart-color-5',
  series6: '--md-chart-color-6',
} as const;

export interface ThemeSnapshot {
  mode: 'light' | 'dark';
  colors: Record<keyof typeof COLOR_TOKENS, string>;
  variables: Record<string, string>;
}

export function readTheme(target: HTMLElement): ThemeSnapshot {
  const style = getComputedStyle(target);
  const scheme = style.getPropertyValue('--md-color-scheme').trim() || style.colorScheme;
  const dark = scheme === 'dark' || (scheme.includes('dark') && scheme.includes('light') && matchMedia('(prefers-color-scheme: dark)').matches);
  const variables: Record<string, string> = {};
  for (let i = 0; i < style.length; i++) {
    const name = style[i];
    if (name.startsWith('--md-')) {
      const value = style.getPropertyValue(name).trim();
      if (value) variables[name] = value;
    }
  }
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;';
  probe.style.colorScheme = dark ? 'dark' : 'light';
  target.appendChild(probe);
  const colors = {} as ThemeSnapshot['colors'];
  try {
    for (const [key, token] of Object.entries(COLOR_TOKENS)) {
      probe.style.color = `var(${token})`;
      colors[key as keyof typeof COLOR_TOKENS] = getComputedStyle(probe).color;
    }
  } finally {
    probe.remove();
  }
  return { mode: dark ? 'dark' : 'light', colors, variables };
}

interface Subscription {
  target: HTMLElement;
  callback: (theme: ThemeSnapshot) => void;
  signature: string;
}
const subscriptions = new Set<Subscription>();
const dirty = new Set<Subscription>();
let observer: MutationObserver | undefined;
let media: MediaQueryList | undefined;
let frame = 0;

function schedule(subscription: Subscription): void {
  dirty.add(subscription);
  if (!frame) frame = requestAnimationFrame(flush);
}

function flush(): void {
  frame = 0;
  const pending = [...dirty];
  dirty.clear();
  for (const subscription of pending) {
    if (!subscriptions.has(subscription) || !subscription.target.isConnected) continue;
    const theme = readTheme(subscription.target);
    const signature = JSON.stringify(theme);
    if (signature !== subscription.signature) {
      subscription.signature = signature;
      subscription.callback(theme);
    }
  }
}

function onSystemTheme(): void {
  for (const subscription of subscriptions) schedule(subscription);
}

/** Attribute changes on a component or its ancestors trigger one coalesced check. */
export function observeTheme(target: HTMLElement, callback: (theme: ThemeSnapshot) => void): () => void {
  const subscription: Subscription = { target, callback, signature: '' };
  subscriptions.add(subscription);
  if (!observer) {
    observer = new MutationObserver(records => {
      for (const record of records) {
        if (!(record.target instanceof Element)) continue;
        for (const entry of subscriptions) {
          if (record.target.contains(entry.target)) schedule(entry);
        }
      }
    });
    observer.observe(document.documentElement, {
      subtree: true, attributes: true,
    });
    media = matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', onSystemTheme);
  }
  schedule(subscription);
  return () => {
    subscriptions.delete(subscription);
    dirty.delete(subscription);
    if (!subscriptions.size) {
      observer?.disconnect();
      observer = undefined;
      media?.removeEventListener('change', onSystemTheme);
      media = undefined;
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}

/** Mermaid requires opaque hex colors, rather than CSS variables or light-dark(). */
export function colorToHex(color: string): string {
  const rgb = color.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (rgb) return '#' + rgb.slice(1, 4).map(value => Number(value).toString(16).padStart(2, '0')).join('');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) return color;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const pixel = context.getImageData(0, 0, 1, 1).data;
  return '#' + [...pixel.slice(0, 3)].map(value => value.toString(16).padStart(2, '0')).join('');
}
