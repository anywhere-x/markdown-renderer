/**
 * 设备文件链接解析（对齐引擎提示词 prompts/reply.md 的 file:// 语法）。
 *
 * 权威格式：`[名字](file://<deviceId>/<绝对路径>[:line])`
 * - deviceId 占 file URL 的 host 槽，local = 本机
 * - 目录以 `/` 结尾
 * - 空 host（file:///path）等价于未声明设备
 * - 宽松裸绝对路径同样视为文件引用
 */
import { describe, it, expect } from 'vitest';
import { parseFileHref, createFileLinkRenderer } from '../src/optional/link';

describe('parseFileHref：引擎语法', () => {
  it('file://deviceId/绝对路径', () => {
    expect(parseFileHref('file://local/report.md')).toEqual({
      deviceId: 'local', path: '/report.md', line: null, isDir: false, suffix: '',
    });
  });

  it('带行号', () => {
    const t = parseFileHref('file://local/src/main.ts:42');
    expect(t?.path).toBe('/src/main.ts');
    expect(t?.line).toBe(42);
  });

  it('目录以斜杠结尾', () => {
    const t = parseFileHref('file://local/docs/design/');
    expect(t?.path).toBe('/docs/design');
    expect(t?.isDir).toBe(true);
  });

  it('空 host 视为未声明设备', () => {
    expect(parseFileHref('file:///abs/a.md')?.deviceId).toBeNull();
  });

  it('宽松裸绝对路径', () => {
    const t = parseFileHref('/abs/a.md:7');
    expect(t).toMatchObject({ deviceId: null, path: '/abs/a.md', line: 7 });
  });

  it('percent 编码会解码', () => {
    expect(parseFileHref('file://local/a%20b/c.md')?.path).toBe('/a b/c.md');
  });

  it('query/fragment 保留在 suffix，不进路径', () => {
    const t = parseFileHref('file://local/index.html#/act2/2');
    expect(t?.path).toBe('/index.html');
    expect(t?.suffix).toBe('#/act2/2');
  });

  it('非文件链接返回 null', () => {
    for (const href of [
      'https://example.com/a.md',
      'mailto:a@b.c',
      'javascript:alert(1)',
      'relative/path.md',
      './a.md',
      'file://nohost',
      '',
    ]) {
      expect(parseFileHref(href), href).toBeNull();
    }
  });

  it('文件名里的冒号不被误当行号（1.2 版本号）', () => {
    const t = parseFileHref('file://local/docs/1.2/notes.md');
    expect(t?.path).toBe('/docs/1.2/notes.md');
    expect(t?.line).toBeNull();
  });
});

describe('createFileLinkRenderer', () => {
  const renderer = createFileLinkRenderer({ defaultDeviceId: 'local' });

  it('文件链接产出 data-* 定位信息，不产生真实跳转', () => {
    const html = renderer({ href: 'file://local/src/a.ts:12', text: 'a.ts' });
    expect(html).toContain('class="md-inline-file-link"');
    expect(html).toContain('data-device-id="local"');
    expect(html).toContain('data-path="/src/a.ts"');
    expect(html).toContain('data-line="12"');
    expect(html).toContain('href="#"');
  });

  it('未声明设备时用 defaultDeviceId 补位', () => {
    const html = renderer({ href: '/abs/a.md', text: 'a.md' });
    expect(html).toContain('data-device-id="local"');
  });

  it('目录带 data-is-dir', () => {
    const html = renderer({ href: 'file://local/docs/', text: 'docs' });
    expect(html).toContain('data-is-dir="1"');
  });

  it('静态模式输出 span，不可交互', () => {
    const stat = createFileLinkRenderer({ interactive: false });
    const html = stat({ href: 'file://local/a.md', text: 'a.md' });
    expect(html).toContain('<span');
    expect(html).toContain('is-static');
    expect(html).not.toContain('data-device-id');
  });

  it('http 链接仍走安全渲染', () => {
    const html = renderer({ href: 'https://e.com/a', text: 'web' });
    expect(html).toContain('href="https://e.com/a"');
    expect(html).not.toContain('md-inline-file-link');
  });

  it('危险 scheme 退化为纯文本', () => {
    const html = renderer({ href: 'javascript:alert(1)', text: 'x' });
    expect(html).not.toContain('javascript:');
    expect(html).toBe('x');
  });

  it('文本与路径经过 HTML 转义', () => {
    const html = renderer({ href: 'file://local/a"><img onerror=1>.md', text: '<b>x</b>' });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
  });
});
