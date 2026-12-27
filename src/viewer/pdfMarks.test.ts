import { describe, expect, it } from 'vitest';
import type { Point, Rect } from '../core/geometry';
import type { ChangeItem, PageReport } from '../core/report';
import { apart, pdfMarks, without, type MarkColours } from './pdfMarks';

const colours: MarkColours = {
  wash: { added: '#00ff00', removed: '#ff0000', changed: '#ffff00', moved: '#cccccc', unexplained: '#ff8800' },
  line: { added: '#008800', removed: '#880000', moved: '#888888' },
};
const box = (x: number, y: number, width = 30, height = 10): Rect => ({ x, y, width, height });
const size = { width: 800, height: 600 };

const page = (index: number, old: number | null, now: number | null): PageReport => ({
  index,
  old,
  new: now,
  oldSize: old === null ? null : size,
  newSize: now === null ? null : size,
  transform: { scale: 1, dx: 0, dy: 0 },
  registration: { scaleX: 1, scaleY: 1, dx: 0, dy: 0 },
  alignment: { method: 'identity', anchors: 9, inliers: 9 },
  textCount: { old: 1, new: 1 },
  strokeCount: { old: 0, new: 0 },
  hidden: { old: { texts: 0, strokes: 0 }, new: { texts: 0, strokes: 0 } },
  residual: null,
});

const item = (over: Partial<ChangeItem>): ChangeItem => ({
  id: 'p1-1',
  page: 0,
  kind: 'changed',
  target: 'text',
  count: 1,
  oldValue: '910',
  newValue: '1820',
  oldBox: box(100, 100),
  newBox: box(100, 100, 40),
  oldAttrs: null,
  newAttrs: null,
  review: { status: 'unreviewed', note: '' },
  ...over,
});
const added = item({ id: 'a', kind: 'added', oldValue: null, oldBox: null, newBox: box(200, 200) });
const removed = item({ id: 'r', kind: 'removed', newValue: null, oldBox: box(300, 300), newBox: null });

const marks = (items: ChangeItem[], side: 'old' | 'new', pages = [page(0, 0, 0)], mode: 'fixed' | 'flow' = 'fixed') =>
  pdfMarks({ mode, pages }, items, side, [size, size, size, size], colours, ({ id }) => `about ${id}`);

const bounds = (shapes: readonly (readonly Point[])[]) => {
  const [xs, ys] = [shapes.flat().map((p) => p.x), shapes.flat().map((p) => p.y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
};

describe('apart', () => {
  const area = (boxes: readonly Rect[]) => boxes.reduce((sum, b) => sum + b.width * b.height, 0);
  it('leaves boxes that do not touch', () => {
    expect(apart([box(0, 0), box(50, 50)])).toEqual([box(0, 0), box(50, 50)]);
  });
  it('covers the same place once', () => {
    const out = apart([box(0, 0, 20, 20), box(10, 10, 20, 20), box(0, 0, 20, 20)]);
    expect(area(out)).toBe(700);
    for (const [n, a] of out.entries()) {
      for (const b of out.slice(n + 1)) {
        const apartFrom = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apartFrom).toBe(true);
      }
    }
  });
});

describe('without', () => {
  it('leaves what is round a hole, and nothing of what is covered', () => {
    const left = without([box(0, 0, 100, 100)], [box(40, 40, 20, 20), box(90, 90, 50, 50)]);
    expect(left.reduce((sum, b) => sum + b.width * b.height, 0)).toBe(10000 - 400 - 100);
    expect(without([box(10, 10)], [box(0, 0, 100, 100)])).toEqual([]);
  });
});

describe('pdfMarks', () => {
  it('gives a place the colour of the smallest one there only', () => {
    const large = item({ id: 'large', newBox: box(90, 90, 100, 60) });
    const [under, over] = marks([large, { ...added, newBox: box(120, 110) }], 'new');
    const inside = (shapes: readonly (readonly Point[])[], x: number, y: number) =>
      shapes.some((shape) => bounds([shape]).left < x && bounds([shape]).right > x && bounds([shape]).top < y && bounds([shape]).bottom > y);
    expect([under!.comment, over!.comment]).toEqual(['about large', 'about a']);
    expect(inside(over!.shapes, 130, 115)).toBe(true);
    expect(inside(under!.shapes, 130, 115)).toBe(false);
    expect(inside(under!.shapes, 100, 100)).toBe(true);
    // It can be opened there all the same.
    expect(under!.at).toEqual([box(87, 87, 106, 66)]);
  });

  it('colours over what the file has, a little beyond it', () => {
    const [mark, ...more] = marks([item({})], 'new');
    expect(more).toEqual([]);
    expect(mark).toMatchObject({ pageIndex: 0, color: '#ffff00', comment: 'about p1-1' });
    expect(bounds(mark!.shapes)).toEqual({ left: 97, top: 97, right: 143, bottom: 113 });
  });

  it('draws a broken line round what it has not, that can be clicked all over', () => {
    const [mark] = marks([removed], 'new');
    expect(mark!.color).toBe('#880000');
    expect(mark!.shapes.length).toBeGreaterThan(8);
    expect(mark!.at).toEqual([box(298, 298, 34, 14)]);
    expect(marks([removed], 'old')[0]).toMatchObject({ color: '#ff0000' });
    expect(marks([added], 'old')[0]).toMatchObject({ color: '#008800' });
  });

  it('puts the smaller ones last, on top of the larger', () => {
    const large = item({ id: 'large', newBox: box(90, 90, 100, 60) });
    expect(marks([item({}), large], 'new').map((mark) => mark.comment)).toEqual(['about large', 'about p1-1']);
  });

  it('stays on the page', () => {
    const [mark] = marks([item({ newBox: box(-10, 595, 30, 20) })], 'new');
    expect(bounds(mark!.shapes)).toMatchObject({ left: 0, bottom: 600 });
  });

  it('goes round a page that was put in, and round scans that are not alike', () => {
    const pages = [page(0, 0, 0), page(1, null, 1)];
    const whole = item({ id: 'p', page: 1, target: 'page', kind: 'added', oldBox: null, newBox: { x: 0, y: 0, ...size } });
    const [mark] = marks([whole], 'new', pages);
    expect(mark).toMatchObject({ pageIndex: 1, color: '#00ff00' });
    // The middle of it is left as it is.
    expect(mark!.at.some((r) => r.x < 400 && r.x + r.width > 400 && r.y < 300 && r.y + r.height > 300)).toBe(false);
    const other = item({ id: 'o', target: 'page', kind: 'unexplained', oldValue: null, newValue: null });
    expect(marks([other], 'old')).toMatchObject([{ pageIndex: 0, color: '#ff8800', comment: 'about o' }]);
  });

  it('says of a page that was taken out where it was: at the foot of the one before, or the head of the first', () => {
    const gone = (at: number) => item({ id: 'g', page: at, target: 'page', kind: 'removed', oldBox: { x: 0, y: 0, ...size }, newBox: null });
    const after = marks([gone(2)], 'new', [page(0, 0, 0), page(1, 1, 1), page(2, 2, null), page(3, 3, 2)]);
    expect(after).toMatchObject([{ pageIndex: 1, color: '#880000', comment: 'about g' }]);
    expect(bounds(after[0]!.shapes).top).toBeGreaterThan(580);
    const first = marks([gone(0)], 'new', [page(0, 0, null), page(1, 1, 0)]);
    expect(first[0]!.pageIndex).toBe(0);
    expect(bounds(first[0]!.shapes).bottom).toBeLessThan(20);
  });

  it('marks the pages of flowing text by themselves, a caret where there is nothing', () => {
    const put = item({
      id: 't',
      kind: 'added',
      oldValue: null,
      oldBox: null,
      newBox: null,
      oldSpans: [{ page: 2, box: box(50, 60, 0, 12) }],
      newSpans: [{ page: 3, box: box(50, 80, 90, 12) }, { page: 3, box: box(50, 94, 20, 12) }],
    });
    expect(marks([put], 'new', [], 'flow')).toMatchObject([{ pageIndex: 3, color: '#00ff00' }]);
    const [old] = marks([put], 'old', [], 'flow');
    expect(old).toMatchObject({ pageIndex: 2, color: '#008800' });
    expect(old!.shapes).toHaveLength(2);
  });

  it('marks the same change on every page it is on', () => {
    const everywhere = item({ repeats: [1] });
    expect(marks([everywhere], 'new', [page(0, 0, 0), page(1, 1, 1)]).map((mark) => mark.pageIndex)).toEqual([0, 1]);
  });
});
