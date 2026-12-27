import type { Rect, Size } from '../geometry';
import type { ScanParams } from '../params';
import type { RasterGrid } from '../residual';
import { inkOf, mostAround, type Plane } from './ink';
import { AS_IT_IS, inkySquares, layNearlyBlank, layOn, type Laid, type Laying } from './lay';

// Two scans of a page differ at every letter: another machine, another day,
// paper that lay otherwise. Compared pixel by pixel, a page of a book came to
// ten places that were all noise. So the old page is laid on the new one, and
// what is told is only what one of them has a block of and the other has
// nothing of anywhere near: a stamp, a note by hand, a paragraph taken out, a
// figure for another. A letter for a letter is not found this way. Where the
// two cannot be laid on one another, the page as a whole is another, and that
// is all there is to say.
//
// Pure: pixels in, places out.

/** A block that only one of the scans has, or that is another in each. */
export interface ScanPlace {
  kind: 'added' | 'removed' | 'changed';
  /** On the new page, in the raster's frame (points). Of what was taken out: where it was. */
  box: Rect;
}

export type ScanComparison =
  /** The two pictures are one and the same but for some places: not two scans. Their pixels can be compared. */
  | { same: true }
  | {
      same: false;
      /** The old page could be laid on the new one. Else nothing is told but that the page is another. */
      laid: boolean;
      /** The share of what is on the page that both have (0…1). */
      share: number;
      /** Where a point of the new page is in the old one, both in the raster's frame (points). */
      laying: Laying;
      places: ScanPlace[];
    };

type Pixels = Uint8Array | Uint8ClampedArray;

/** Each `by` × `by` pixels as one: the picture of a large sheet at the size a page is compared at. */
function smallerPixels(pixels: Pixels, width: number, height: number, by: number): { pixels: Pixels; width: number; height: number } {
  if (by === 1) return { pixels, width, height };
  const w = Math.floor(width / by);
  const h = Math.floor(height / by);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let v = 0; v < by; v++) for (let u = 0; u < by; u++) sum += pixels[((y * by + v) * width + x * by + u) * 4 + channel]!;
        out[(y * w + x) * 4 + channel] = sum / (by * by);
      }
    }
  }
  return { pixels: out, width: w, height: h };
}

/** Squares of this many pixels are looked at for being the same to the pixel. */
const EXACT_SIDE = 64;
/** …give or take this much in a channel: a picture that was only packed anew. */
const EXACT_WITHIN = 40;

/** The share of the squares with something in them that are the same in both, pixel by pixel. Two scans have none. */
function exactShare(older: Pixels, newer: Pixels, width: number, height: number): number {
  let filled = 0;
  let exact = 0;
  for (let top = 0; top < height; top += EXACT_SIDE) {
    for (let left = 0; left < width; left += EXACT_SIDE) {
      let least = 255;
      let most = 0;
      let same = true;
      for (let y = top; y < Math.min(height, top + EXACT_SIDE); y++) {
        for (let x = left; x < Math.min(width, left + EXACT_SIDE); x++) {
          const i = (y * width + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const value = newer[i + channel]!;
            if (channel === 1) {
              if (value < least) least = value;
              if (value > most) most = value;
            }
            if (Math.abs(value - older[i + channel]!) > EXACT_WITHIN) same = false;
          }
        }
      }
      if (most - least < 100) continue;
      filled++;
      if (same) exact++;
    }
  }
  return filled === 0 ? 0 : exact / filled;
}

/** A block of ink (pixels, ends excluded) and how much of it is on one page only. */
interface Block {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  added: number;
  removed: number;
}

/** The parameters in pixels of the picture that is compared. */
interface Reach {
  near: number;
  slip: number;
  cell: number;
  cellInk: number;
  ink: number;
  side: number;
  join: number;
}

/** So many pixels of a block at the most are looked at to see whether it only slipped. */
const SLIP_SAMPLES = 20_000;
/** What slipped is this much alike where it went. */
const SLIP_ALIKE = 0.5;

/**
 * Whether a block is only in the other page a little further along: a line
 * that runs into the binding, where the paper was not flat. There the two are
 * most alike when one is moved, and so moved the other has nearly all of it.
 * A line drawn under words is no such thing: the words lie best as they are.
 */
function hasSlipped(page: Plane, other: Plane, around: Plane['data'], block: Block, alone: readonly number[], px: Reach, params: ScanParams): boolean {
  const { width, height, data } = page;
  const window = { x0: Math.max(0, block.x0 - px.cell), y0: Math.max(0, block.y0 - px.cell), x1: Math.min(width, block.x1 + px.cell), y1: Math.min(height, block.y1 + px.cell) };
  const step = Math.max(1, Math.ceil(Math.sqrt(((window.x1 - window.x0) * (window.y1 - window.y0)) / SLIP_SAMPLES)));
  const alikeAt = (dx: number, dy: number) => {
    let [n, own, theirs, ownSquares, theirSquares, both] = [0, 0, 0, 0, 0, 0];
    for (let y = window.y0; y < window.y1; y += step) {
      if (y + dy < 0 || y + dy >= height) continue;
      for (let x = window.x0; x < window.x1; x += step) {
        if (x + dx < 0 || x + dx >= width) continue;
        const a = data[y * width + x]!;
        const b = other.data[(y + dy) * width + x + dx]!;
        n++;
        own += a;
        theirs += b;
        ownSquares += a * a;
        theirSquares += b * b;
        both += a * b;
      }
    }
    const spread = (ownSquares - (own * own) / n) * (theirSquares - (theirs * theirs) / n);
    return n === 0 || spread <= 1e-9 ? 0 : (both - (own * theirs) / n) / Math.sqrt(spread);
  };
  let best = { dx: 0, dy: 0, alike: 0 };
  for (let dy = -px.slip; dy <= px.slip; dy++) {
    for (let dx = -px.slip; dx <= px.slip; dx++) {
      const alike = alikeAt(dx, dy);
      if (alike > best.alike) best = { dx, dy, alike };
    }
  }
  // Other words are somewhat alike too, wherever they are put.
  if ((best.dx === 0 && best.dy === 0) || best.alike < SLIP_ALIKE) return false;
  let there = 0;
  for (const i of alone) {
    const [x, y] = [(i % width) + best.dx, Math.floor(i / width) + best.dy];
    const value = x < 0 || y < 0 || x >= width || y >= height ? 0 : around[y * width + x]!;
    if (value >= params.light || data[i]! - value <= params.darker) there++;
  }
  return there >= alone.length * params.slipped;
}

/** The blocks of ink one page has and the other has nothing of near by; and all such ink, pixel by pixel. */
function onlyIn(page: Plane, other: Plane, side: 'added' | 'removed', px: Reach, params: ScanParams): { blocks: Block[]; mask: Uint8Array } {
  const { width, height, data } = page;
  const around = mostAround(other, px.near);
  const across = Math.ceil(width / px.cell);
  const down = Math.ceil(height / px.cell);
  const ink = new Uint32Array(across * down);
  const alone = new Uint32Array(across * down);
  const mask = new Uint8Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(y / px.cell) * across;
    for (let x = 0; x < width; x++, i++) {
      if (data[i]! <= params.dark) continue;
      const cell = row + Math.floor(x / px.cell);
      ink[cell]!++;
      if (around[i]! >= params.light || data[i]! - around[i]! <= params.darker) continue;
      mask[i] = 1;
      alone[cell]!++;
    }
  }
  const open = new Set<number>();
  for (let cell = 0; cell < ink.length; cell++) if (alone[cell]! >= px.cellInk && alone[cell]! >= ink[cell]! * params.cellPart) open.add(cell);
  const blocks: Block[] = [];
  for (const start of open) {
    open.delete(start);
    const block: Block = { x0: width, y0: height, x1: 0, y1: 0, added: 0, removed: 0 };
    const pixels: number[] = [];
    const next = [start];
    for (let cell = next.pop(); cell !== undefined; cell = next.pop()) {
      const column = cell % across;
      const row = (cell - column) / across;
      for (let y = row * px.cell; y < Math.min(height, (row + 1) * px.cell); y++) {
        for (let x = column * px.cell; x < Math.min(width, (column + 1) * px.cell); x++) {
          if (mask[y * width + x] === 0) continue;
          block[side]++;
          pixels.push(y * width + x);
          block.x0 = Math.min(block.x0, x);
          block.x1 = Math.max(block.x1, x + 1);
          block.y0 = Math.min(block.y0, y);
          block.y1 = Math.max(block.y1, y + 1);
        }
      }
      for (let v = Math.max(0, row - 1); v <= Math.min(down - 1, row + 1); v++) {
        for (let u = Math.max(0, column - 1); u <= Math.min(across - 1, column + 1); u++) if (open.delete(v * across + u)) next.push(v * across + u);
      }
    }
    if (block[side] < px.ink || Math.max(block.x1 - block.x0, block.y1 - block.y0) < px.side) continue;
    if (!hasSlipped(page, other, around, block, pixels, px, params)) blocks.push(block);
  }
  return { blocks, mask };
}

/** How many of the pixels of a block are marked. */
function markedIn(mask: Uint8Array, width: number, { x0, y0, x1, y1 }: Block): number {
  let count = 0;
  for (let y = y0; y < y1; y++) for (let i = y * width + x0; i < y * width + x1; i++) count += mask[i]!;
  return count;
}

/** Where a point of the old page comes to lie on the new one. */
function backwards([a, b, c, d, e, f]: Laying, x: number, y: number): { x: number; y: number } {
  const whole = a * e - b * d;
  return { x: (e * (x - c) - b * (y - f)) / whole, y: (a * (y - f) - d * (x - c)) / whole };
}

/**
 * Whether a block is the edge of the paper, the shadow of the binding or the
 * glass beside it, and not something on the page: it reaches the edge of
 * either sheet, or is a long stripe beside all that both pages have.
 */
function isEdge(block: Block, { laying, same }: Pick<Laid, 'laying' | 'same'>, sheets: { old: Size; new: Size }, px: Reach, params: ScanParams): boolean {
  const { width, height } = sheets.new;
  const corner = backwards(laying, 0, 0);
  const opposite = backwards(laying, sheets.old.width, sheets.old.height);
  const sheet = { x0: Math.max(0, corner.x), y0: Math.max(0, corner.y), x1: Math.min(width, opposite.x), y1: Math.min(height, opposite.y) };
  const within = params.edge * Math.max(width, height);
  if (block.x0 < sheet.x0 + within || block.y0 < sheet.y0 + within || block.x1 > sheet.x1 - within || block.y1 > sheet.y1 - within) return true;
  const long = Math.max(block.x1 - block.x0, block.y1 - block.y0);
  const thin = Math.min(block.x1 - block.x0, block.y1 - block.y0);
  if (long <= thin * params.stripe || long <= params.stripeLength * Math.max(width, height)) return false;
  const over = 2 * px.cell;
  return !same || block.x1 < same.x0 + over || block.x0 > same.x1 - over || block.y1 < same.y0 + over || block.y0 > same.y1 - over;
}

/** Blocks near one another are one place; more than a page has room for, and those further apart are too. */
function joined(blocks: readonly Block[], px: Reach, params: ScanParams): Block[] {
  let out = blocks.map((block) => ({ ...block }));
  for (let gap = px.join; ; gap *= 1.6) {
    for (let again = true; again; ) {
      again = false;
      const next: Block[] = [];
      for (const block of out) {
        const near = next.find((other) => block.x0 - gap < other.x1 && other.x0 - gap < block.x1 && block.y0 - gap < other.y1 && other.y0 - gap < block.y1);
        if (!near) {
          next.push(block);
          continue;
        }
        near.x0 = Math.min(near.x0, block.x0);
        near.y0 = Math.min(near.y0, block.y0);
        near.x1 = Math.max(near.x1, block.x1);
        near.y1 = Math.max(near.y1, block.y1);
        near.added += block.added;
        near.removed += block.removed;
        again = true;
      }
      out = next;
    }
    if (out.length <= params.maxPlaces) return out;
  }
}

/** Of so little on both pages, no more is asked than that it lies alike. */
const NEARLY_BLANK = 6;

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Compares two pictures of a page, both drawn in `grid`, as two scans of it.
 * `sheets`: how large each page is from the corner of the raster on (points),
 * which covers the larger of them.
 */
export function compareScans(older: Pixels, newer: Pixels, grid: RasterGrid, sheets: { old: Size; new: Size }, params: ScanParams): ScanComparison {
  const by = Math.max(1, Math.ceil(Math.sqrt((grid.width * grid.height) / params.maxPixels)));
  const was = smallerPixels(older, grid.width, grid.height, by);
  const now = smallerPixels(newer, grid.width, grid.height, by);
  if (exactShare(was.pixels, now.pixels, now.width, now.height) >= params.exact) return { same: true };

  const old = inkOf(was.pixels, was);
  const page = inkOf(now.pixels, now);
  const scale = grid.scale / by;
  const inPixels = ({ width, height }: Size): Size => ({ width: Math.min(page.width, width * scale), height: Math.min(page.height, height * scale) });
  const sheet = { old: inPixels(sheets.old), new: inPixels(sheets.new) };
  const inky = Math.max(inkySquares(old, sheet.old), inkySquares(page, sheet.new));
  const laid = (inky > NEARLY_BLANK ? null : layNearlyBlank(old, page)) ?? layOn(old, page);
  if (!laid || laid.share < params.share) return { same: false, laid: false, share: laid?.share ?? 0, laying: AS_IT_IS, places: [] };

  const px: Reach = {
    near: Math.max(2, Math.round(params.near * scale)),
    slip: Math.max(3, Math.round(params.slip * scale)),
    cell: Math.max(8, Math.round(params.cell * scale)),
    cellInk: 6,
    ink: Math.max(40, params.ink * scale * scale),
    side: Math.max(10, params.side * scale),
    join: params.join * scale,
  };
  const added = onlyIn(page, laid.old, 'added', px, params);
  const removed = onlyIn(laid.old, page, 'removed', px, params);
  // A paragraph for another: what there is of the shorter one alone may be too little for a block, and is counted all the same.
  const kept = joined([...added.blocks, ...removed.blocks].filter((block) => !isEdge(block, laid, sheet, px, params)), px, params).map((block) => ({
    ...block,
    added: markedIn(added.mask, page.width, block),
    removed: markedIn(removed.mask, page.width, block),
  }));
  const [ox, oy] = [grid.x ?? 0, grid.y ?? 0];
  const [a, b, c, d, e, f] = laid.laying;
  return {
    same: false,
    laid: true,
    share: laid.share,
    // From pixels to points, about the corner of the raster.
    laying: [a, b, c / scale + ox - a * ox - b * oy, d, e, f / scale + oy - d * ox - e * oy],
    places: kept
      .sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0)
      .map(({ x0, y0, x1, y1, added, removed }) => ({
        kind: removed < added * params.both ? 'added' : added < removed * params.both ? 'removed' : 'changed',
        box: { x: round(ox + x0 / scale), y: round(oy + y0 / scale), width: round((x1 - x0) / scale), height: round((y1 - y0) / scale) },
      })),
  };
}
