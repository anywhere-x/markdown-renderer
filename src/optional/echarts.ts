import type { ComponentFactory, ComponentHandle, CodeInfo, RenderContext } from '../types/component';
import { downloadByBase64, withTimestamp } from '../utils/file';
import { observeTheme, readTheme, type ThemeSnapshot } from '../ui/theme';

/** echarts 最小接口（peer 库由产品侧注入，包不依赖 echarts 类型） */
export interface EChartsLibrary {
  init(dom: HTMLElement, theme?: string | Record<string, unknown>, opts?: { renderer?: string }): EChartsInstance;
}

export interface EChartsInstance {
  setOption(option: any, notMerge?: boolean): void;
  resize(opts?: { width?: number; height?: number }): void;
  getDataURL(opts?: { type?: string; pixelRatio?: number }): string;
  dispose(): void;
  /** ECharts 6 原生动态换肤；旧版本由组件使用样式补丁更新。 */
  setTheme?(theme: string | Record<string, unknown>): void;
  getOption?(): Record<string, any>;
}

/** ECharts 6 rebuilds models on setTheme; retain interaction fields explicitly. */
function interactionState(option: Record<string, any>): Record<string, unknown> {
  const state: Record<string, unknown> = {};
  const fields: Record<string, string[]> = {
    dataZoom: ['start', 'end'], legend: ['selected', 'scrollDataIndex'],
    geo: ['center', 'zoom'], timeline: ['currentIndex', 'autoPlay'],
    visualMap: ['range', 'selected'], series: ['selectedMap', 'center', 'zoom'],
  };
  for (const [component, keys] of Object.entries(fields)) {
    if (!Array.isArray(option[component]) || !option[component].length) continue;
    const entries = option[component].map((entry: Record<string, unknown>) => {
      const value: Record<string, unknown> = {};
      if (entry.id != null) value.id = entry.id;
      for (const key of keys) if (entry[key] != null) value[key] = entry[key];
      return value;
    });
    if (entries.some((entry: Record<string, unknown>) => Object.keys(entry).some(key => key !== 'id'))) state[component] = entries;
  }
  return state;
}

function chartTheme(theme: ThemeSnapshot): Record<string, any> {
  const c = theme.colors;
  const axis = {
    axisLine: { lineStyle: { color: c.border } },
    axisTick: { lineStyle: { color: c.border } },
    axisLabel: { color: c.secondary },
    nameTextStyle: { color: c.secondary },
    splitLine: { lineStyle: { color: c.border } },
    splitArea: { areaStyle: { color: [c.background, c.raised] } },
  };
  return {
    darkMode: theme.mode === 'dark', backgroundColor: 'transparent',
    color: [c.series1, c.series2, c.series3, c.series4, c.series5, c.series6],
    textStyle: { color: c.text },
    title: { textStyle: { color: c.heavy }, subtextStyle: { color: c.secondary } },
    legend: { textStyle: { color: c.text }, pageTextStyle: { color: c.secondary } },
    tooltip: { backgroundColor: c.surface, borderColor: c.border, textStyle: { color: c.text } },
    categoryAxis: axis, valueAxis: axis, timeAxis: axis, logAxis: axis,
    visualMap: { textStyle: { color: c.text } },
    dataZoom: { textStyle: { color: c.secondary }, borderColor: c.border },
    calendar: { itemStyle: { color: c.surface, borderColor: c.border }, dayLabel: { color: c.text }, monthLabel: { color: c.text }, yearLabel: { color: c.text } },
  };
}

/** Theme defaults under authored options; style-only updates preserve chart state. */
function mergeStyle(defaults: any, authored: any): any {
  if (!authored || typeof authored !== 'object' || Array.isArray(authored)) return authored ?? defaults;
  const result = { ...defaults, ...authored };
  for (const key of Object.keys(defaults)) {
    if (defaults[key] && typeof defaults[key] === 'object' && !Array.isArray(defaults[key])) {
      result[key] = mergeStyle(defaults[key], authored[key]);
    }
  }
  return result;
}

function legacyThemePatch(theme: Record<string, any>, option: Record<string, unknown>): Record<string, unknown> {
  const componentStyle = (defaults: Record<string, unknown>, authored: any): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    if (authored?.id != null) result.id = authored.id;
    for (const [key, value] of Object.entries(defaults)) result[key] = mergeStyle(value, authored?.[key]);
    return result;
  };
  const patch: Record<string, unknown> = {
    color: option.color ?? theme.color,
    backgroundColor: option.backgroundColor ?? theme.backgroundColor,
    textStyle: mergeStyle(theme.textStyle, option.textStyle),
  };
  for (const key of ['title', 'legend', 'tooltip', 'visualMap']) {
    const value = option[key];
    if (value === false) continue;
    patch[key] = Array.isArray(value) ? value.map(item => componentStyle(theme[key], item)) : componentStyle(theme[key], value);
  }
  if (patch.tooltip) (patch.tooltip as Record<string, unknown>).renderMode = 'richText';
  for (const key of ['xAxis', 'yAxis', 'angleAxis', 'radiusAxis']) {
    if (!option[key]) continue;
    const value = option[key];
    patch[key] = Array.isArray(value) ? value.map(item => componentStyle(theme.valueAxis, item)) : componentStyle(theme.valueAxis, value);
  }
  return patch;
}

export interface EChartsComponentOptions {
  /** 非全屏态高度，缺省 350px */
  height?: number | string;
  /** 下载文件名工厂；缺省 `${lang || 'chart'}_<yyyyMMdd_HHmmss>.png` */
  fileName?: (code: CodeInfo) => string;
}

/**
 * 解析 echarts 围栏配置，仅接受数据（对象字面量），禁止任何代码执行。
 * 裸 key / 单引号 / 尾逗号等宽松写法由 JSON5 覆盖（json5 为直接依赖）。
 */
async function parseOption(text: string): Promise<Record<string, unknown> | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    try {
      const { default: JSON5 } = await import('json5');
      parsed = JSON5.parse(text);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

/**
 * ECharts 可选组件工厂：产品侧显式创建并注册。
 *
 * const renderer = new Renderer(el, {
 *   components: { echarts: createEChartsComponent(echarts) },
 * });
 */
export function createEChartsComponent(echarts: EChartsLibrary, opts: EChartsComponentOptions = {}): ComponentFactory {
  return {
    mode: 'codeAndPreview',
    awaitComplete: true,
    async mount(target, code, ctx) {
      const option = await parseOption(code.text);
      if (!option) throw new Error('ECharts option parse failed');

      target.style.height = ctx.fullscreen ? '100%' : (typeof opts.height === 'number' ? `${opts.height}px` : opts.height || '350px');

      delete (option as any).toolbox;
      // echarts tooltip 默认 renderMode:'html'，series 名等数据不转义直接进 DOM；
      // 强制 richText 关闭 HTML 注入面（纯数据配置下 formatter 函数本就不可能存在）
      if ((option as any).tooltip !== false) {
        const tooltip = (typeof (option as any).tooltip === 'object' && (option as any).tooltip !== null)
          ? (option as any).tooltip
          : {};
        (option as any).tooltip = { ...tooltip, renderMode: 'richText' };
      }

      const initialTheme = readTheme(target);
      const chart = echarts.init(target, chartTheme(initialTheme));
      chart.setOption(option, true);
      let lastColors = JSON.stringify([initialTheme.mode, initialTheme.colors]);
      const stopTheme = observeTheme(target, theme => {
        const signature = JSON.stringify([theme.mode, theme.colors]);
        if (signature === lastColors) return;
        lastColors = signature;
        const next = chartTheme(theme);
        if (chart.setTheme) {
          const state = chart.getOption ? interactionState(chart.getOption()) : {};
          chart.setTheme(next);
          if (Object.keys(state).length) chart.setOption(state);
        }
        else chart.setOption(legacyThemePatch(next, option));
      });

      const handle: ComponentHandle = {
        resize: () => chart.resize(),
        destroy: () => { stopTheme(); chart.dispose(); },
        download: () => {
          const data = chart.getDataURL({ type: 'png', pixelRatio: 2 });
          const name = opts.fileName ? opts.fileName(code) : withTimestamp(`${code.lang || 'chart'}.png`);
          downloadByBase64(name, data);
        },
      };
      return handle;
    },
  };
}
