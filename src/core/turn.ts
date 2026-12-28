import { alignTexts, anchorsOf } from './align';
import type { ExtractionDocument, PageContent, PageSize, PdfDocument } from './engine';
import type { Point, Size } from './geometry';
import { imageShare } from './imageShare';
import { normalizeTexts, type TextEntity } from './normalize';
import type { AlignParams, PipelineParams, TurnParams } from './params';
import { inkOf } from './scan/ink';
import { A_PICTURE } from './where/sheets';

// A sheet can lie the other way in the new file: plotted upright on a paper
// that was landscape before, or put on the glass of the scanner sideways. All
// that is compared by its place would then be somewhere else. So before two
// pages are compared it is found out how one is turned against the other, and
// the one that lies on its side is taken as it reads upright: from there on it
// is a page of that size, and nothing after this knows that it was turned.

/** So many quarters of a turn, clockwise. */
export type Quarters = 0 | 1 | 2 | 3;

/** How the pages of a pair are turned to face the same way. */
export interface Turned {
  old: Quarters;
  new: Quarters;
}

const ALL: readonly Quarters[] = [0, 1, 2, 3];
const quarters = (n: number) => (((n % 4) + 4) % 4) as Quarters;

export const turnedSize = ({ width, height }: Size, by: Quarters): Size => (by % 2 === 0 ? { width, height } : { width: height, height: width });

/** Where a point of a page is once the page is turned. */
export function turnedPoint({ x, y }: Point, { width, height }: Size, by: Quarters): Point {
  if (by === 1) return { x: height - y, y: x };
  if (by === 2) return { x: width - x, y: height - y };
  if (by === 3) return { x: y, y: width - x };
  return { x, y };
}

/** Which way a text runs, in quarters clockwise; null where it runs aslant. */
function wayOf(angle: number, slack: number): Quarters | null {
  const n = Math.round(angle / 90);
  return Math.abs(angle - n * 90) <= slack ? quarters(n) : null;
}

/**
 * How the old page is to be turned to lie as the new one does, by the texts
 * that both have once: most of them run another way by the same, and no fewer
 * stand where they would after that turn than without it. Null: too few texts
 * to tell.
 */
export function turnOfTexts(older: readonly TextEntity[], newer: readonly TextEntity[], page: Size, params: TurnParams, align: AlignParams): Quarters | null {
  const anchors = anchorsOf(older, newer);
  if (anchors.length < params.minTexts) return null;
  const votes = [0, 0, 0, 0];
  for (const { angles } of anchors) {
    const by = wayOf(angles[1] - angles[0], params.slack);
    if (by !== null) votes[by]!++;
  }
  const by = ALL.reduce((best, n) => (votes[n]! > votes[best]! ? n : best), 0 as Quarters);
  if (by === 0 || votes[by]! < Math.max(params.minTexts, anchors.length * params.textShare)) return 0;
  const inPlace = (n: Quarters) => alignTexts(n === 0 ? older : older.map((text) => ({ ...text, ...turnedPoint(text, page, n) })), newer, align).inliers;
  return inPlace(by) >= inPlace(0) ? by : 0;
}

/** What is on a page, as so many squares across and down whatever its size. */
export type Squares = Float64Array;

/** Each square with some of what is around it: a page is not put on the glass twice at the same place. */
function spread(sums: Float64Array, n: number): Squares {
  const at = (u: number, v: number) => sums[Math.min(n - 1, Math.max(0, v)) * n + Math.min(n - 1, Math.max(0, u))]!;
  return sums.map((_, i) => {
    const [u, v] = [i % n, Math.floor(i / n)];
    let sum = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) sum += at(u + a, v + b) * (2 - Math.abs(a)) * (2 - Math.abs(b));
    // A black area says no more than lines do.
    return Math.sqrt(sum);
  });
}

/** The ink of a picture in squares. */
export function squaresOfPicture(pixels: Uint8ClampedArray, { width, height }: Size, { squares: n }: TurnParams): Squares {
  const { data } = inkOf(pixels, { width, height });
  const sums = new Float64Array(n * n);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor((y * n) / height) * n;
    for (let x = 0; x < width; x++, i++) sums[row + Math.floor((x * n) / width)]! += data[i]!;
  }
  return spread(sums, n);
}

/** The lines of a page in squares: how much of them is in each. A sheet full of lines is read sooner than it is drawn. */
export function squaresOfLines(paths: PageContent['paths'], { width, height }: Size, { squares: n }: TurnParams): Squares {
  const sums = new Float64Array(n * n);
  for (const { subpaths, layerOn } of paths) {
    if (!layerOn) continue;
    for (const subpath of subpaths) {
      for (const piece of subpath) {
        const [x0, y0, x1, y1] = [piece[0]! / width, piece[1]! / height, piece[piece.length - 2]! / width, piece[piece.length - 1]! / height].map((at) => at * n) as [number, number, number, number];
        const length = Math.hypot(x1 - x0, y1 - y0);
        // What runs on far beyond the paper is not followed there.
        const steps = Math.min(Math.ceil(length * 2), 8 * n);
        for (let k = 0; k < steps; k++) {
          const part = (k + 0.5) / steps;
          const [u, v] = [Math.floor(x0 + (x1 - x0) * part), Math.floor(y0 + (y1 - y0) * part)];
          if (u >= 0 && u < n && v >= 0 && v < n) sums[v * n + u]! += length / steps;
        }
      }
    }
  }
  return spread(sums, n);
}

/** How alike two pages are, −1…1, if the old one is turned by that much. */
export function likeness(older: Squares, newer: Squares, by: Quarters): number {
  const n = Math.sqrt(older.length);
  const last = n - 1;
  const mean = (values: Squares) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [a, b] = [mean(older), mean(newer)];
  let [ab, aa, bb] = [0, 0, 0];
  for (let v = 0; v < n; v++) {
    for (let u = 0; u < n; u++) {
      const { x, y } = turnedPoint({ x: u, y: v }, { width: last, height: last }, by);
      const [p, q] = [older[v * n + u]! - a, newer[y * n + x]! - b];
      ab += p * q;
      aa += p * p;
      bb += q * q;
    }
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
}

/** The same by all that is drawn on the two pages, where they have too few texts: how much of it falls together. */
export function turnOfSquares(older: Squares, newer: Squares, params: TurnParams): Quarters {
  const found = ALL.map((by) => likeness(older, newer, by));
  const by = ALL.reduce((best, n) => (found[n]! > found[best]! ? n : best), 0 as Quarters);
  const next = Math.max(...found.filter((_, n) => n !== by));
  return found[by]! >= params.alike && found[by]! - next >= params.clearly ? by : 0;
}

/**
 * Which page to turn, and how, so that the old one lies turned by `by` against
 * how it does in its file: so that what is written on both reads upright, as
 * far as it can; the new one stays as it is where that makes no difference.
 */
export function uprightBy(by: Quarters, older: readonly TextEntity[], newer: readonly TextEntity[], params: TurnParams): Turned {
  const reading = (texts: readonly TextEntity[]) => {
    const ways = [0, 0, 0, 0];
    for (const { text, angle } of texts) {
      const way = wayOf(angle, params.slack);
      if (way !== null) ways[way]! += [...text].length;
    }
    return ways;
  };
  const [was, now] = [reading(older), reading(newer)];
  const upright = ({ old, new: own }: Turned) => was[quarters(-old)]! + now[quarters(-own)]!;
  const count = (turned: Turned) => (turned.old === 0 ? 0 : 1) + (turned.new === 0 ? 0 : 1);
  return ALL.map((own): Turned => ({ old: quarters(by + own), new: own })).reduce((best, next) => {
    const gain = upright(next) - upright(best);
    return gain > 0 || (gain === 0 && count(next) < count(best)) ? next : best;
  });
}

interface Side {
  doc: ExtractionDocument;
  page: number;
  content: PageContent;
}

async function squaresOf({ doc, page, content }: Side, params: TurnParams, isPicture: boolean): Promise<Squares> {
  const size = doc.pages[page]!;
  if (!isPicture) return squaresOfLines(content.paths, size, params);
  const scale = params.pixels / Math.max(size.width, size.height);
  const [width, height] = [size.width, size.height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
  return squaresOfPicture(await doc.rasterize({ pageIndex: page, scale, x: 0, y: 0 }, width, height), { width, height }, params);
}

/** How the pages of a pair are to be turned to face the same way, and to be read; null where they do already. */
export async function turnBetween(older: Side, newer: Side, params: PipelineParams): Promise<Turned | null> {
  const [was, now] = [older, newer].map(({ content }) => normalizeTexts(content.texts, params.normalize)) as [TextEntity[], TextEntity[]];
  const drawn = () => {
    // Where one is a picture, or has hardly a line, there is nothing to hold the lines of the other against.
    const isPicture = [older, newer].some(({ doc, page, content }) => content.paths.length < params.turn.minPaths || imageShare(content.images, doc.pages[page]!) >= A_PICTURE);
    return Promise.all([squaresOf(older, params.turn, isPicture), squaresOf(newer, params.turn, isPicture)]);
  };
  const by = turnOfTexts(was, now, older.doc.pages[older.page]!, params.turn, params.align) ?? turnOfSquares(...(await drawn()), params.turn);
  return by === 0 ? null : uprightBy(by, was, now, params.turn);
}

/** The pages of a document as they are once those of `turns` are turned. */
const turnedPages = (pages: readonly PageSize[], turns: ReadonlyMap<number, Quarters>) => pages.map((size, n) => turnedSize(size, turns.get(n) ?? 0));

/** A document with some of its pages turned, to read from. */
export const turnedExtraction = (doc: ExtractionDocument, turns: ReadonlyMap<number, Quarters>): ExtractionDocument => ({
  pages: turnedPages(doc.pages, turns),
  dates: doc.dates,
  extract: (page) => doc.extract(page, turns.get(page)),
  rasterize: (region, width, height) => doc.rasterize({ ...region, turn: turns.get(region.pageIndex) }, width, height),
  close: () => doc.close(),
});

/** The same of one that is shown. */
export const turnedDocument = <TSurface>(doc: PdfDocument<TSurface>, turns: ReadonlyMap<number, Quarters>): PdfDocument<TSurface> => ({
  pages: turnedPages(doc.pages, turns),
  dates: doc.dates,
  render: (surface, region) => doc.render(surface, { ...region, turn: turns.get(region.pageIndex) }),
  texts: (page) => doc.texts(page, turns.get(page)),
  release: (page) => doc.release(page),
  close: () => doc.close(),
});
