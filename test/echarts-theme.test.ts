import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThemeSnapshot } from '../src/ui/theme';
import { createEChartsComponent } from '../src/optional/echarts';

const state = vi.hoisted(() => ({
  theme: null as unknown as ThemeSnapshot,
  listeners: new Set<(theme: ThemeSnapshot) => void>(),
  stop: vi.fn(),
}));

vi.mock('../src/ui/theme', () => ({
  readTheme: () => state.theme,
  observeTheme: (_target: unknown, callback: (theme: ThemeSnapshot) => void) => {
    state.listeners.add(callback);
    return () => { state.stop(); state.listeners.delete(callback); };
  },
}));

function theme(mode: 'light' | 'dark'): ThemeSnapshot {
  const text = mode === 'dark' ? '#eeeeee' : '#222222';
  const surface = mode === 'dark' ? '#222222' : '#eeeeee';
  return {
    mode, variables: {},
    colors: {
      text, heavy: text, secondary: text, muted: text, background: surface, surface, raised: surface,
      border: '#888888', primary: '#3366ff', error: '#ff0000', pending: text,
      series1: '#3366ff', series2: '#55aa55', series3: '#ffaa44', series4: '#ff6666', series5: '#44aaff', series6: '#aa55ff',
    },
  };
}

const authored = {
  title: { text: 'Revenue', textStyle: { color: '#ff00aa' } },
  xAxis: { type: 'category', data: ['A'], axisLabel: { color: '#00aa88' } },
  yAxis: {}, tooltip: { formatter: '{b}: {c}' },
  legend: { selected: { first: true } }, visualMap: { min: 0, max: 10, range: [2, 8] },
  series: [{ type: 'bar', data: [12], itemStyle: { color: '#ff9900' } }],
};

async function mount(nativeTheme: boolean) {
  const chart = {
    setOption: vi.fn(), resize: vi.fn(), getDataURL: vi.fn(), dispose: vi.fn(),
    ...(nativeTheme ? { setTheme: vi.fn() } : {}),
  };
  const library = { init: vi.fn(() => chart) };
  const component = createEChartsComponent(library);
  const handle = await component.mount({ style: {} } as HTMLElement, {
    lang: 'echarts', text: JSON.stringify(authored), raw: '', complete: true,
  }, { fullscreen: false } as any);
  return { chart, library, handle };
}

beforeEach(() => {
  state.theme = theme('dark');
  state.listeners.clear();
  state.stop.mockClear();
});

describe('ECharts theme integration', () => {
  it('initializes from container colors while preserving authored styles and rich-text tooltips', async () => {
    const { library, chart } = await mount(true);
    expect(library.init.mock.calls[0][1]).toMatchObject({ darkMode: true, textStyle: { color: '#eeeeee' }, backgroundColor: 'transparent' });
    const option = chart.setOption.mock.calls[0][0];
    expect(option.title).toEqual(authored.title);
    expect(option.series).toEqual(authored.series);
    expect(option.tooltip).toMatchObject({ renderMode: 'richText', formatter: '{b}: {c}' });
  });

  it('switches theme on the existing instance without resubmitting data or unchanged colors', async () => {
    const { library, chart } = await mount(true);
    for (const callback of state.listeners) callback(theme('dark'));
    expect(chart.setTheme).not.toHaveBeenCalled();
    for (const callback of state.listeners) callback(theme('light'));
    expect(chart.setTheme).toHaveBeenCalledWith(expect.objectContaining({ darkMode: false, textStyle: { color: '#222222' } }));
    expect(library.init).toHaveBeenCalledTimes(1);
    expect(chart.setOption).toHaveBeenCalledTimes(1);
  });

  it('unsubscribes before disposing so later theme changes cannot call a destroyed instance', async () => {
    const { handle, chart } = await mount(true);
    handle?.destroy?.();
    expect(state.stop).toHaveBeenCalledOnce();
    expect(state.listeners.size).toBe(0);
    expect(chart.dispose).toHaveBeenCalledOnce();
  });

  it('restores interaction state after native setTheme rebuilds its models', async () => {
    const { library } = await mount(true);
    const chart = library.init.mock.results[0].value as any;
    chart.getOption = () => ({ dataZoom: [{ start: 35, end: 65 }], legend: [{ selected: { first: false } }], series: [{ data: [1, 2] }] });
    for (const callback of state.listeners) callback(theme('light'));
    expect(chart.setOption.mock.calls[1][0]).toEqual({ dataZoom: [{ start: 35, end: 65 }], legend: [{ selected: { first: false } }] });
    expect(chart.setOption.mock.calls[1][0]).not.toHaveProperty('series');
  });

  it('uses a style-only fallback for older ECharts while keeping authored colors', async () => {
    const { chart } = await mount(false);
    for (const callback of state.listeners) callback(theme('light'));
    const patch = chart.setOption.mock.calls[1][0];
    expect(patch.title.textStyle.color).toBe('#ff00aa');
    expect(patch.xAxis.axisLabel.color).toBe('#00aa88');
    expect(patch.tooltip.renderMode).toBe('richText');
    expect(patch).not.toHaveProperty('series');
    expect(patch).not.toHaveProperty('dataZoom');
    expect(patch.legend).not.toHaveProperty('selected');
    expect(patch.visualMap).not.toHaveProperty('range');
    expect(patch.xAxis).not.toHaveProperty('data');
  });
});
