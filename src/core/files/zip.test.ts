import { describe, expect, it } from 'vitest';
import { crc32, zipOf } from './zip';

const text = (value: string) => new TextEncoder().encode(value);

describe('zipOf', () => {
  it('knows the sum every archive tool checks', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
  });

  it('has an index that leads to each file', () => {
    const files = [{ name: 'A-01 平面図.pdf', bytes: text('first') }, { name: 'b.pdf', bytes: text('the second') }];
    const zip = new Uint8Array(zipOf(files, new Date(2026, 11, 28, 13, 5, 6)).flatMap((piece) => [...piece]));
    const view = new DataView(zip.buffer);
    const end = zip.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
    let at = view.getUint32(end + 16, true);
    for (const { name, bytes } of files) {
      expect(view.getUint32(at, true)).toBe(0x02014b50);
      expect(view.getUint16(at + 8, true)).toBe(0x0800);
      const length = view.getUint16(at + 28, true);
      expect(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + length))).toBe(name);
      const local = view.getUint32(at + 42, true);
      expect(view.getUint32(local, true)).toBe(0x04034b50);
      const from = local + 30 + view.getUint16(local + 26, true);
      expect(zip.slice(from, from + view.getUint32(local + 18, true))).toEqual(bytes);
      at += 46 + length;
    }
    expect(at).toBe(end);
  });
});
