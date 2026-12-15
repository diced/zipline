import { bytes } from '@/lib/bytes';

export function parseRequestSize(input: string) {
  const value = input.trim();
  if (!/^(?:\d+(?: *b)?|\d+(?:\.\d+)? *[kmgtp]b)$/i.test(value)) return null;

  const size = bytes(value);
  return Number.isSafeInteger(size) && size > 0 ? size : null;
}

export function formatRequestSize(size?: number | null) {
  if (size == null) return '';
  const formatted = bytes(size);
  return bytes(formatted) === size ? formatted : `${size} B`;
}
