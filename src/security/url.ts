/**
 * 链接 href 安全校验：仅放行白名单 scheme，其余（javascript:/vbscript:/data: 等）返回 null。
 * marked v16 起内核不再过滤 URL scheme，库必须自带防护。
 */
const DEFAULT_ALLOWED_HREF_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

export function createSafeUrl(allowedSchemes: Iterable<string> = DEFAULT_ALLOWED_HREF_SCHEMES): (raw: string | null | undefined) => string | null {
  const allowed = new Set(Array.from(allowedSchemes, s => s.toLowerCase()));
  return function safeUrl(raw: string | null | undefined): string | null {
    if (raw == null) return null;
    const url = raw.trim();
    if (!url) return null;

    // 用去除空白/控制字符后的副本判定 scheme，防止 "jav\tascript:" 之类绕过
    const probe = url.replace(/[\x00-\x20\x7f]/g, '');
    const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(probe);
    if (match) {
      if (!allowed.has(match[1].toLowerCase())) return null;
    }
    // 无 scheme（相对路径 / #anchor / ?query）与协议相对 // 均放行
    return url;
  };
}

export const safeUrl = createSafeUrl();
