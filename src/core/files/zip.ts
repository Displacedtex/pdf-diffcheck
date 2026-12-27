// Several files in one, as they are: a ZIP archive without compression. PDFs
// are compressed already, and there is nothing else to put in one.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** What a ZIP archive without its 64-bit extension can hold. */
const MOST = 0xffffffff;

/**
 * The archive in pieces, for a Blob: the files themselves are not copied.
 * Names are written as UTF-8, and said to be. `date`: when they were made,
 * by the clock of whoever makes them.
 */
export function zipOf(files: readonly { name: string; bytes: Uint8Array }[], date: Date): Uint8Array[] {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const pieces: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  for (const { name, bytes } of files) {
    const called = new TextEncoder().encode(name);
    // What both headers say of a file: version 2.0, UTF-8 names, stored as it is.
    const said = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 0, time, day].forEach((value, n) => said.setUint16(n * 2, value, true));
    [crc32(bytes), bytes.length, bytes.length].forEach((value, n) => said.setUint32(10 + n * 4, value, true));
    said.setUint16(22, called.length, true);
    const own = new Uint8Array(said.buffer);
    const local = new Uint8Array(30 + called.length);
    local.set([0x50, 0x4b, 3, 4]);
    local.set(own, 4);
    local.set(called, 30);
    const entry = new Uint8Array(46 + called.length);
    entry.set([0x50, 0x4b, 1, 2, 20, 0]);
    entry.set(own, 6);
    new DataView(entry.buffer).setUint32(42, at, true);
    entry.set(called, 46);
    index.push(entry);
    pieces.push(local, bytes);
    at += local.length + bytes.length;
    if (at > MOST) throw new RangeError('Too much for one archive');
  }
  const size = index.reduce((sum, entry) => sum + entry.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return [...pieces, ...index, new Uint8Array(end.buffer)];
}
