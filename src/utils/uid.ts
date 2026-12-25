const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function uuid(len: number = 16): string {
  const chars = CHARS.split('');
  const radix = chars.length;
  const result: string[] = [];
  result[0] = chars[10 + (0 | Math.random() * (radix - 10))];
  for (let i = 1; i < len; i++) {
    result[i] = chars[0 | Math.random() * radix];
  }
  return result.join('');
}

export function domId(): string {
  return 'md-' + uuid(12);
}
