import { describe, expect, it } from 'vitest';
import type { PdfDocument } from '../engine';
import { Shelf, joinedDocument, latestDates } from './shelf';

const none = { created: null, modified: null };

/** Documents that say when they are opened and closed. */
function books(count: number, log: string[]) {
  return Array.from({ length: count }, (_, n) => async () => {
    log.push(`open ${n}`);
    return { n, close: async () => void log.push(`close ${n}`) };
  });
}

describe('Shelf', () => {
  it('keeps the last few used open, and closes the one not used for longest', async () => {
    const log: string[] = [];
    const shelf = new Shelf(books(4, log), 2);
    for (const n of [0, 1, 0, 2, 0, 1]) expect(await shelf.use(n, (doc) => doc.n)).toBe(n);
    await Promise.resolve();
    expect(log).toEqual(['open 0', 'open 1', 'open 2', 'close 1', 'open 1', 'close 2']);
    await shelf.close();
    expect(log.slice(6).sort()).toEqual(['close 0', 'close 1']);
    await expect(shelf.use(0, () => 0)).rejects.toThrow();
  });

  it('closes none that is in use, and opens each only once', async () => {
    const log: string[] = [];
    const shelf = new Shelf(books(3, log), 1);
    let end = () => {};
    const long = shelf.use(0, () => new Promise<void>((resolve) => (end = resolve)));
    await Promise.all([shelf.use(1, () => 0), shelf.use(1, () => 0), shelf.use(2, () => 0)]);
    expect(log.filter((line) => line.startsWith('open'))).toEqual(['open 0', 'open 1', 'open 2']);
    expect(log).not.toContain('close 0');
    await shelf.close();
    expect(log).not.toContain('close 0');
    end();
    await long;
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toContain('close 0');
  });

  it('tries one that could not be opened again', async () => {
    let times = 0;
    const shelf = new Shelf([async () => {
      if (times++ === 0) throw new Error('not yet');
      return { close: async () => {} };
    }], 1);
    await expect(shelf.use(0, () => 1)).rejects.toThrow('not yet');
    expect(await shelf.use(0, () => 1)).toBe(1);
  });
});

describe('joinedDocument', () => {
  it('draws, reads and lets go of the page in the file it is in', async () => {
    const log: string[] = [];
    const doc = (n: number): PdfDocument<string> => ({
      pages: [],
      dates: none,
      render: (surface, region) => {
        log.push(`${surface} ${n}:${region.pageIndex}`);
        return { done: Promise.resolve(true), cancel: () => {} };
      },
      texts: async (page) => [{ str: `${n}:${page}`, bbox: { x: 0, y: 0, width: 1, height: 1 }, angle: 0, size: 1 }],
      release: (page) => void log.push(`release ${n}:${page}`),
      close: async () => {},
    });
    const size = { width: 1, height: 1 };
    const parts = [{ pages: [size, size], dates: none }, { pages: [size], dates: none }];
    const joined = joinedDocument(parts, new Shelf([async () => doc(0), async () => doc(1)], 2));
    expect(joined.pages.length).toBe(3);
    expect(await joined.render('on', { pageIndex: 2, scale: 1, x: 0, y: 0 }).done).toBe(true);
    expect((await joined.texts(1))[0]!.str).toBe('0:1');
    joined.release(2);
    await Promise.resolve();
    expect(log).toEqual(['on 1:0', 'release 1:0']);
    const job = joined.render('never', { pageIndex: 0, scale: 1, x: 0, y: 0 });
    job.cancel();
    expect(await job.done).toBe(false);
    expect(log.some((line) => line.startsWith('never'))).toBe(false);
  });
});

describe('the sheets on either side of the one shown', () => {
  it('are opened once it is drawn', async () => {
    const opened: number[] = [];
    const size = { width: 1, height: 1 };
    const doc: PdfDocument<string> = { pages: [size], dates: none, render: () => ({ done: Promise.resolve(true), cancel: () => {} }), texts: async () => [], release: () => {}, close: async () => {} };
    const files = Array.from({ length: 5 }, (_, n) => async () => (opened.push(n), doc));
    const joined = joinedDocument(files.map(() => ({ pages: [size], dates: none })), new Shelf(files, 6));
    await joined.render('on', { pageIndex: 2, scale: 1, x: 0, y: 0 }).done;
    await Promise.resolve();
    expect(opened).toEqual([2, 3, 1]);
  });
});

describe('latestDates', () => {
  it('is as new as the newest', () => {
    expect(latestDates([{ dates: none }, { dates: { created: '2026-01-02T00:00:00Z', modified: null } }, { dates: { created: '2025-01-02T00:00:00Z', modified: null } }])).toEqual({ created: '2026-01-02T00:00:00Z', modified: null });
  });
});
