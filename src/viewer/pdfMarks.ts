import { type Point, type Rect, type Size } from '../core/geometry';
import type { PdfMark } from '../core/engine';
import { isOtherScan, turnedPagesOf, type ChangeItem, type ChangeKind, type PageReport, type Report } from '../core/report';
import { flowMarkers } from './flowMarkers';
import { largestFirst, markersFor, type Marker, type Side } from './markers';

// The marks of the pages as they go into a PDF of their own: the places are
// those of the viewer (markers.ts, flowMarkers.ts), the shapes those of
// MarkerLayer, as areas to be filled. Pure; they are written into the file by
// engine/pdfjsMarks.ts.

/** '#rrggbb': what is there is coloured over (`wash`); what is not has a line round its place (`line`). */
export interface MarkColours {
  wash: Record<ChangeKind, string>;
  line: Record<'added' | 'removed' | 'moved', string>;
}

/** What is marked is coloured a little beyond its box, in points… */
const PAD = 2;
/**
 * …and on a large sheet further, as it is seen, or printed, smaller: by this
 * share of its longer side. On the screen those are pixels, whatever the zoom.
 */
const BEYOND = 1 / 800;
/** Lines, and the dashes and gaps of a broken one, as shares of the longer side. */
const LINE = 1 / 1200;
const DASH = 3;
const GAP = 2;
/** How far from the edge of the paper what is said of a whole page is drawn: printers leave that much out. */
const MARGIN = 12;

const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;
const grown = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + 2 * by, height: r.height + 2 * by });
const within = (r: Rect, { width, height }: Size): Rect => {
  const [x, y] = [Math.max(0, r.x), Math.max(0, r.y)];
  return { x, y, width: Math.max(0, Math.min(width, right(r)) - x), height: Math.max(0, Math.min(height, bottom(r)) - y) };
};
const corners = (r: Rect): Point[] => [
  { x: r.x, y: r.y },
  { x: right(r), y: r.y },
  { x: right(r), y: bottom(r) },
  { x: r.x, y: bottom(r) },
];

/**
 * The same area in boxes that do not overlap: one colour laid twice over a
 * place is darker there, and filled as one path it leaves a hole.
 */
export function apart(boxes: readonly Rect[]): Rect[] {
  const levels = [...new Set(boxes.flatMap((box) => [box.y, bottom(box)]))].sort((a, b) => a - b);
  const out: Rect[] = [];
  /** Those that reach down to the level gone to, to go on with. */
  let open: Rect[] = [];
  for (let n = 0; n + 1 < levels.length; n++) {
    const [top, foot] = [levels[n]!, levels[n + 1]!];
    const runs: { from: number; to: number }[] = [];
    for (const box of boxes.filter((box) => box.y <= top && bottom(box) >= foot).sort((a, b) => a.x - b.x)) {
      const last = runs[runs.length - 1];
      if (last && box.x <= last.to) last.to = Math.max(last.to, right(box));
      else runs.push({ from: box.x, to: right(box) });
    }
    open = runs.map(({ from, to }) => {
      const above = open.find((box) => box.x === from && right(box) === to);
      if (above) {
        above.height = foot - above.y;
        return above;
      }
      const box = { x: from, y: top, width: to - from, height: foot - top };
      out.push(box);
      return box;
    });
  }
  return out;
}

/** What is left of some boxes outside of others. */
export function without(boxes: readonly Rect[], others: readonly Rect[]): Rect[] {
  let left = [...boxes];
  for (const other of others) {
    left = left.flatMap((box) => {
      const [x, y] = [Math.max(box.x, other.x), Math.max(box.y, other.y)];
      const [end, foot] = [Math.min(right(box), right(other)), Math.min(bottom(box), bottom(other))];
      if (end <= x || foot <= y) return [box];
      return [
        { x: box.x, y: box.y, width: box.width, height: y - box.y },
        { x: box.x, y: foot, width: box.width, height: bottom(box) - foot },
        { x: box.x, y, width: x - box.x, height: foot - y },
        { x: end, y, width: right(box) - end, height: foot - y },
      ].filter(({ width, height }) => width > 0 && height > 0);
    });
  }
  return left;
}

/** A broken line, `thick` across, as the areas of its dashes. */
function dashes(from: Point, to: Point, thick: number): Point[][] {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length === 0) return [];
  const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
  const [nx, ny] = [(-uy * thick) / 2, (ux * thick) / 2];
  const out: Point[][] = [];
  for (let at = 0; at < length; at += (DASH + GAP) * thick) {
    const end = Math.min(length, at + DASH * thick);
    const [a, b] = [
      { x: from.x + ux * at, y: from.y + uy * at },
      { x: from.x + ux * end, y: from.y + uy * end },
    ];
    out.push([
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny },
    ]);
  }
  return out;
}

/** A broken line round a box. Its corners are left to the lines across. */
function frame(box: Rect, thick: number): Point[][] {
  const [a, b, c, d] = corners(box) as [Point, Point, Point, Point];
  const down = (p: Point, by: number) => ({ x: p.x, y: p.y + by });
  const tall = box.height > 2 * thick;
  return [
    ...dashes(a, b, thick),
    ...dashes(d, c, thick),
    ...(tall ? [...dashes(down(a, thick), down(d, -thick), thick), ...dashes(down(b, thick), down(c, -thick), thick)] : []),
  ];
}

/** The edge of a box, `thick` across, on both sides of it. */
function edge(box: Rect, thick: number): Rect[] {
  const [out, inner] = [grown(box, thick / 2), grown(box, -thick / 2)];
  if (inner.width <= 0 || inner.height <= 0) return [out];
  return [
    { x: out.x, y: out.y, width: out.width, height: thick },
    { x: out.x, y: bottom(inner), width: out.width, height: thick },
    { x: out.x, y: inner.y, width: thick, height: inner.height },
    { x: right(inner), y: inner.y, width: thick, height: inner.height },
  ];
}

/** An upright bar as tall as the line, on a small wedge: something goes in, or was, here (see caretPath). */
function caret(at: Rect, thick: number): Point[][] {
  const foot = bottom(at) + 1;
  const wedge = Math.max(2 * thick, Math.min(3.5, at.height * 0.35));
  return [
    corners({ x: at.x - thick / 2, y: at.y - 1, width: thick, height: foot - at.y + 1 }),
    [
      { x: at.x, y: foot },
      { x: at.x + wedge, y: foot + wedge * 1.4 },
      { x: at.x - wedge, y: foot + wedge * 1.4 },
    ],
  ];
}

/**
 * The marks of one page: for each item one, with all its places, or one for
 * each colour where a text that moved has changes in it. `commentOf`: what is
 * to be read on opening one, by the id of the item.
 */
export function pageMarks(
  markers: readonly Marker[],
  pageIndex: number,
  size: Size,
  colours: MarkColours,
  commentOf: (id: string) => string | null,
): PdfMark[] {
  const long = Math.max(size.width, size.height);
  const thick = Math.max(0.75, long * LINE);
  interface Group {
    color: string;
    comment: string | null;
    washes: Rect[];
    shapes: Point[][];
    at: Rect[];
  }
  const groups = new Map<string, Group>();
  const groupOf = (id: string, of: string, color: string, comment: string | null): Group => {
    const key = `${id} ${of}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { color, comment, washes: [], shapes: [], at: [] }));
    return group;
  };
  const lineOf = (kind: ChangeKind) => colours.line[kind === 'added' || kind === 'removed' ? kind : 'moved'];

  for (const marker of largestFirst(markers)) {
    const { id, kind } = marker;
    if (marker.ghost || marker.link) {
      // Where it was, and the way from there.
      const group = groupOf(id, 'from', colours.line.moved, null);
      if (marker.ghost) {
        const box = grown(marker.ghost, PAD);
        group.shapes.push(...frame(box, thick));
        group.at.push(box);
      }
      if (marker.link) group.shapes.push(...dashes(marker.link.from, marker.link.to, thick));
    }
    if (marker.caret) {
      const group = groupOf(id, `line ${kind}`, lineOf(kind), commentOf(id));
      group.shapes.push(...caret(marker.box, thick * 1.5));
      group.at.push(grown(marker.box, PAD));
    } else if (marker.absent) {
      const box = grown(marker.box, PAD);
      const group = groupOf(id, `line ${kind}`, lineOf(kind), commentOf(id));
      group.shapes.push(...frame(box, thick));
      group.at.push(box);
    } else {
      const beyond = long * BEYOND;
      const group = groupOf(id, `wash ${kind}`, colours.wash[kind], commentOf(id));
      const boxes = marker.round
        ? edge(marker.box, 2 * (PAD + beyond))
        : [grown(marker.box, marker.flowing || marker.cell ? PAD : PAD + beyond)];
      group.washes.push(...boxes.map((box) => within(box, size)).filter((box) => box.width > 0 && box.height > 0));
    }
  }

  // From the top one down: where a smaller one lies on a larger, that place
  // has the colour of the smaller only. Each would be multiplied with what is
  // under it, and green on yellow is as dark as neither.
  const marks: PdfMark[] = [];
  const taken: Rect[] = [];
  for (const { color, comment, washes, shapes, at } of [...groups.values()].reverse()) {
    const boxes = apart(washes);
    const all = [...without(boxes, taken).map(corners), ...shapes];
    taken.push(...boxes);
    // One that is under others all over can still be opened from the comments.
    if (boxes.length + shapes.length > 0) marks.push({ pageIndex, color, comment, shapes: all, at: [...boxes, ...at] });
  }
  return marks.reverse();
}

/** Round the page, inside of what a printer leaves out. */
const roundPage = (item: ChangeItem, { width, height }: Size): Marker => ({
  id: item.id,
  kind: item.kind,
  box: { x: MARGIN, y: MARGIN, width: width - 2 * MARGIN, height: height - 2 * MARGIN },
  label: null,
  link: null,
  ghost: null,
  round: true,
});

/**
 * Where a page that this file has none of would be: a broken line at the foot
 * of the page before it, or at the head of the first one.
 */
function missingPage(item: ChangeItem, pages: readonly PageReport[], side: Side, sizes: readonly Size[]): { page: number; marker: Marker } | null {
  let page: number | null = null;
  for (let index = item.page - 1; index >= 0 && page === null; index--) page = pages[index]?.[side] ?? null;
  const size = sizes[page ?? 0];
  if (!size) return null;
  const y = page === null ? MARGIN : size.height - MARGIN;
  const box = { x: MARGIN, y, width: size.width - 2 * MARGIN, height: 0 };
  return { page: page ?? 0, marker: { id: item.id, kind: item.kind, box, label: null, link: null, ghost: null, absent: true } };
}

/**
 * All the marks of one of the two files, for the items given: a page at a
 * time, the larger ones first, so that a small one on a large one can be
 * opened. `sizes`: of every page of that file, as it was compared.
 */
export function pdfMarks(
  report: Pick<Report, 'mode' | 'pages'>,
  items: readonly ChangeItem[],
  side: Side,
  sizes: readonly Size[],
  colours: MarkColours,
  commentOf: (item: ChangeItem) => string,
): PdfMark[] {
  const byPage = new Map<number, Marker[]>();
  const add = (page: number, markers: readonly Marker[]) => {
    const there = byPage.get(page);
    if (there) there.push(...markers);
    else byPage.set(page, [...markers]);
  };
  if (report.mode === 'flow') {
    for (const [page, markers] of flowMarkers(items, side, { labels: false })) add(page, markers);
  } else {
    const onPage = items.filter((item) => item.target !== 'page');
    for (const page of report.pages) {
      const at = page[side];
      if (at !== null) add(at, markersFor(onPage, page, side, { showMoved: true }));
    }
    for (const item of items) {
      if (item.target !== 'page') continue;
      const at = report.pages[item.page]?.[side] ?? null;
      if (at !== null && sizes[at]) add(at, [roundPage(item, sizes[at])]);
      else if (!isOtherScan(item)) {
        const missing = missingPage(item, report.pages, side, sizes);
        if (missing) add(missing.page, [missing.marker]);
      }
    }
  }
  const comments = new Map(items.map((item) => [item.id, item] as const));
  const said = (id: string) => {
    const item = comments.get(id);
    return item ? commentOf(item) : null;
  };
  const turns = turnedPagesOf(report)[side];
  return [...byPage]
    .sort(([a], [b]) => a - b)
    .flatMap(([page, markers]) => {
      const size = sizes[page];
      if (!size) return [];
      const turn = turns.get(page);
      const marks = pageMarks(markers, page, size, colours, said);
      return turn === undefined ? marks : marks.map((mark) => ({ ...mark, turn }));
    });
}
