/**
 * 下载文件名去重用的时间戳：yyyyMMdd_HHmmss。
 * 同一天多次下载不会互相覆盖，也没有跨时区歧义。
 */
export function timestampSuffix(date: Date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}`
    + `_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

/**
 * 在扩展名前插入时间戳：`echarts.png` → `echarts_20251106_153045.png`。
 * 无扩展名时直接追加在末尾。
 */
export function withTimestamp(fileName: string, date: Date = new Date()): string {
  const ts = timestampSuffix(date);
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName}_${ts}`;
  return `${fileName.slice(0, dot)}_${ts}${fileName.slice(dot)}`;
}

export function downloadFile(fileName: string, data: string, options?: BlobPropertyBag): void {
  const a = document.createElement('a');
  const blob = new Blob([data], options);
  a.download = fileName;
  a.href = URL.createObjectURL(blob);
  document.body.appendChild(a);
  a.click();
  URL.revokeObjectURL(a.href);
  a.remove();
}

export function downloadByBase64(fileName: string, data: string): void {
  const a = document.createElement('a');
  a.href = data;
  a.target = '_blank';
  document.body.appendChild(a);
  a.setAttribute('download', fileName);
  a.click();
  a.remove();
}

function fallbackCopyText(text: string): void {
  if (typeof document === 'undefined') {
    throw new Error('Clipboard is not available');
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);

  try {
    const ok = document.execCommand('copy');
    if (!ok) throw new Error('execCommand copy failed');
  } finally {
    document.body.removeChild(textarea);
  }
}

export async function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // HTTP 等环境下 clipboard API 可能不可用，降级到 execCommand
    }
  }

  fallbackCopyText(text);
}
