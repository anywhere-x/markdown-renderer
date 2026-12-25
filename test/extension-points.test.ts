/**
 * 扩展点回归测试：产品侧真正会依赖的那几条契约。
 *
 * 覆盖：
 * 1. renderCode 的语言别名（echarts → json）与 JSON 格式化；
 * 2. buildTableHtml 的 align 白名单（防属性注入）与 tableToCsv 转义；
 * 3. withTimestamp 的文件名去重格式；
 * 4. Parser.renderInline —— 组件内渲染富文本时必须走同一套安全规则。
 */
import { describe, it, expect } from 'vitest';
import { resolveHighlightLanguage } from '../src/builtin/render-code';
import { buildTableHtml, tableToCsv } from '../src/builtin/render-block';
import { withTimestamp, timestampSuffix } from '../src/utils/file';
import Parser from '../src/core/Parser';

describe('renderCode 语言别名', () => {
  it('echarts / json5 归到 json，mmd 归到 mermaid', () => {
    expect(resolveHighlightLanguage('echarts')).toBe('json');
    expect(resolveHighlightLanguage('JSON5')).toBe('json');
    expect(resolveHighlightLanguage('mmd')).toBe('mermaid');
  });

  it('未命中别名时小写透传，空值回落 text', () => {
    expect(resolveHighlightLanguage('TypeScript')).toBe('typescript');
    expect(resolveHighlightLanguage('')).toBe('text');
    expect(resolveHighlightLanguage(undefined as unknown as string)).toBe('text');
  });

  it('自定义别名优先于内置', () => {
    expect(resolveHighlightLanguage('charts', { charts: 'json' })).toBe('json');
    expect(resolveHighlightLanguage('echarts', { echarts: 'javascript' })).toBe('javascript');
  });
});

describe('buildTableHtml（默认表格渲染）', () => {
  const table = {
    header: [{ text: '名称', align: 'left' }, { text: '数量', align: 'right' }],
    rows: [[{ text: '苹果', align: 'center' }, { text: '12', align: 'center' }]],
  };

  it('产出完整表格骨架', () => {
    const html = buildTableHtml(table);
    expect(html).toContain('<table>');
    expect(html).toContain('<thead>');
    expect(html).toContain('<tbody>');
    expect(html).toContain('md-table-wrap');
    expect(html).toContain('md-table-scroll');
  });

  it('单元格文本按已转义的内联 HTML 原样输出', () => {
    const html = buildTableHtml({
      header: [{ text: '<strong>粗</strong>', align: 'center' }],
      rows: [],
    });
    expect(html).toContain('<strong>粗</strong>');
  });

  it('align 只接受白名单值，恶意属性被降级为 center', () => {
    const html = buildTableHtml({
      header: [{ text: 'x', align: 'left" onmouseover="alert(1)' }],
      rows: [],
    });
    expect(html).not.toContain('onmouseover');
    expect(html).toContain('text-align:center');
  });
});

describe('tableToCsv', () => {
  it('去掉内联标签并补 BOM', () => {
    const csv = tableToCsv({
      header: [{ text: '<strong>名称</strong>', align: 'center' }],
      rows: [[{ text: '<em>苹果</em>', align: 'center' }]],
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('名称');
    expect(csv).not.toContain('<strong>');
  });

  it('逗号 / 引号 / 换行按 CSV 规则转义', () => {
    const csv = tableToCsv({
      header: [{ text: 'a,b', align: 'center' }],
      rows: [[{ text: 'say "hi"', align: 'center' }, { text: 'line\nbreak', align: 'center' }]],
    });
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"say ""hi"""');
    expect(csv).toContain('"line\nbreak"');
  });
});

describe('下载文件名时间戳', () => {
  const date = new Date(2025, 10, 6, 15, 30, 45);

  it('格式为 yyyyMMdd_HHmmss', () => {
    expect(timestampSuffix(date)).toBe('20251106_153045');
  });

  it('插在扩展名前，无扩展名时追加末尾', () => {
    expect(withTimestamp('echarts.png', date)).toBe('echarts_20251106_153045.png');
    expect(withTimestamp('table.csv', date)).toBe('table_20251106_153045.csv');
    expect(withTimestamp('noext', date)).toBe('noext_20251106_153045');
  });

  it('点开头的隐藏文件不会被误切', () => {
    expect(withTimestamp('.env', date)).toBe('.env_20251106_153045');
  });
});

describe('Parser.renderInline（组件内富文本入口）', () => {
  const parser = new Parser();

  it('渲染常见内联语法', () => {
    expect(parser.renderInline('**粗体**')).toContain('<strong>粗体</strong>');
    expect(parser.renderInline('`code`')).toContain('<code>code</code>');
  });

  it('保留 html 转义与 link 白名单（与正文同一套安全规则）', () => {
    const html = parser.renderInline('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img');

    const link = parser.renderInline('[x](javascript:alert(1))');
    expect(link).not.toContain('javascript:');
  });

  it('空输入返回空串', () => {
    expect(parser.renderInline('')).toBe('');
  });
});