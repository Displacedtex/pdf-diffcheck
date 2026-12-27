import type { Size } from '../geometry';
import type { Plane } from './ink';
import { smaller } from './ink';

// Two scans of one page never lie alike: the paper was put down a little
// askew, a little further over, by another machine at another size, and it was
// not flat. Before they are compared, the old one is laid on the new one: first
// as a whole (every size and turn a scanner makes, and where it fits best),
// then square by square, each looking for its own ink nearby.

/** Where a pixel (x, y) of the new page is in the old one: (a x + b y + c, d x + e y + f). */
export type Laying = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export const AS_IT_IS: Laying = [1, 0, 0, 0, 1, 0];

/** A square of the new page that has ink in it, and where the old one has the same ink. */
interface Square {
  /** Its middle. */
  x: number;
  y: number;
  /** How far off the same ink is in the old page as laid so far. */
  dx: number;
  dy: number;
  /** How much alike they are there, up to 1. */
  alike: number;
  /** Whether it tells how far across, and how far down: along a line, one place is like the next. */
  tells: { across: boolean; down: boolean };
}

export interface Laid {
  laying: Laying;
  /** The old page as it lies on the new one, bent with the paper. */
  old: Plane;
  /** The share of the squares with ink in which both pages have the same. */
  share: number;
  /** How many squares had ink. */
  squares: number;
  /** Bounds of the squares that are the same, in pixels: where the two pages are one page. Null for none. */
  same: { x0: number; y0: number; x1: number; y1: number } | null;
}

/** The value between four pixels; nothing beyond the picture. */
function valueAt({ width, height, data }: Plane, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= width || y0 + 1 >= height) return 0;
  const u = x - x0;
  const v = y - y0;
  const i = y0 * width + x0;
  return (data[i]! * (1 - u) + data[i + 1]! * u) * (1 - v) + (data[i + width]! * (1 - u) + data[i + width + 1]! * u) * v;
}

/** The old page as it lies on a sheet of the given size. */
function laidOut(old: Plane, [a, b, c, d, e, f]: Laying, width: number, height: number): Plane {
  const data = new Float32Array(width * height);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) data[i] = valueAt(old, a * x + b * y + c, d * x + e * y + f);
  return { width, height, data };
}

/** First `then`, a small correction on the new page, and from there `laying`. */
const corrected = ([a, b, c, d, e, f]: Laying, [p, q, r, s, t, u]: Laying): Laying => [
  a * p + b * s,
  a * q + b * t,
  a * r + b * u + c,
  d * p + e * s,
  d * q + e * t,
  d * r + e * u + f,
];

/** The same laying for pictures `by` times smaller. */
const inSmaller = ([a, b, c, d, e, f]: Laying, by: number): Laying => [a, b, c / by, d, e, f / by];

// --- as a whole ---------------------------------------------------------------

/** The two small pictures are compared at every offset at once, by their spectra on a field of this side. */
const FIELD = 256;
/** …each no larger than this, so that one can lie well off the other. */
const SMALL = 124;
/** The sizes tried: each this much larger than the last, so many up and down. */
const SIZE_STEP = 1.025;
const SIZES = 9;
/** …but first those up to this many: most scans of a page are nearly the same size, and where one of these fits, no other is tried. */
const NEARLY = 1;
/** The turns tried, in degrees. The squares find what is between them. */
const TURNS = [-1.2, 0, 1.2];
/** The old page lies no further off than this share of the page. */
const FURTHEST = 0.35;

const COS = Float64Array.from({ length: FIELD / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FIELD));
const SIN = Float64Array.from({ length: FIELD / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / FIELD));

/** A fast Fourier transform in place of FIELD numbers, `step` apart from `from` on. */
function transform(re: Float64Array, im: Float64Array, from: number, step: number, back: boolean) {
  for (let i = 1, j = 0; i < FIELD; i++) {
    let bit = FIELD >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i >= j) continue;
    const p = from + i * step;
    const q = from + j * step;
    [re[p], re[q]] = [re[q]!, re[p]!];
    [im[p], im[q]] = [im[q]!, im[p]!];
  }
  for (let length = 2; length <= FIELD; length <<= 1) {
    const half = length >> 1;
    const turn = FIELD / length;
    for (let i = 0; i < FIELD; i += length) {
      for (let k = 0; k < half; k++) {
        const wr = COS[k * turn]!;
        const wi = back ? SIN[k * turn]! : -SIN[k * turn]!;
        const p = from + (i + k) * step;
        const q = p + half * step;
        const xr = re[q]! * wr - im[q]! * wi;
        const xi = re[q]! * wi + im[q]! * wr;
        re[q] = re[p]! - xr;
        im[q] = im[p]! - xi;
        re[p]! += xr;
        im[p]! += xi;
      }
    }
  }
}

function transformField(re: Float64Array, im: Float64Array, back: boolean) {
  for (let y = 0; y < FIELD; y++) transform(re, im, y * FIELD, 1, back);
  for (let x = 0; x < FIELD; x++) transform(re, im, x, FIELD, back);
}

/** A picture about its mean on the field, and how much there is in it. */
function onField({ width, height, data }: Plane, field: Float64Array): number {
  let mean = 0;
  for (const value of data) mean += value;
  mean /= data.length;
  let power = 0;
  for (let y = 0; y < Math.min(FIELD, height); y++) {
    for (let x = 0; x < Math.min(FIELD, width); x++) {
      const value = data[y * width + x]! - mean;
      field[y * FIELD + x] = value;
      power += value * value;
    }
  }
  return Math.sqrt(power);
}

/** A size (steps from the same) and a turn (degrees) to try. */
type Try = readonly [size: number, degrees: number];

const triesOf = (sizes: (n: number) => boolean): Try[] =>
  Array.from({ length: 2 * SIZES + 1 }, (_, i) => i - SIZES)
    .filter(sizes)
    .flatMap((n) => TURNS.map((degrees) => [n, degrees] as const));

/** Every size and turn asked for, each where the pages are most alike under it; the best first. */
function layingsAsAWhole(old: Plane, now: Plane, tries: readonly Try[]): { laying: Laying; alike: number }[] {
  const by = Math.ceil(Math.max(old.width, old.height, now.width, now.height) / SMALL);
  const small = { old: smaller(old, by), now: smaller(now, by) };
  const target = { re: new Float64Array(FIELD * FIELD), im: new Float64Array(FIELD * FIELD) };
  const power = onField(small.now, target.re);
  transformField(target.re, target.im, false);
  const abouts = tries.map(([n, degrees]) => {
    const size = SIZE_STEP ** n;
    const cos = Math.cos((degrees * Math.PI) / 180) * size;
    const sin = Math.sin((degrees * Math.PI) / 180) * size;
    const { width, height } = small.old;
    const w = Math.min(FIELD, Math.ceil(width / size));
    const h = Math.min(FIELD, Math.ceil(height / size));
    // About its middle, so that all of it stays in the picture.
    const about: Laying = [cos, -sin, width / 2 - (cos * w) / 2 + (sin * h) / 2, sin, cos, height / 2 - (sin * w) / 2 - (cos * h) / 2];
    return { about, w, h };
  });
  const found: { laying: Laying; alike: number }[] = [];
  const [far, down] = [Math.floor(small.now.width * FURTHEST), Math.floor(small.now.height * FURTHEST)];
  // Two at a time: what is compared are real numbers, and one of the two goes as the imaginary part.
  for (let i = 0; i < abouts.length; i += 2) {
    const two = abouts.slice(i, i + 2);
    const re = new Float64Array(FIELD * FIELD);
    const im = new Float64Array(FIELD * FIELD);
    const powers = two.map(({ about, w, h }, k) => onField(laidOut(small.old, about, w, h), k === 0 ? re : im));
    transformField(re, im, false);
    for (let k = 0; k < re.length; k++) {
      const [a, b] = [re[k]!, im[k]!];
      re[k] = target.re[k]! * a + target.im[k]! * b;
      im[k] = target.im[k]! * a - target.re[k]! * b;
    }
    transformField(re, im, true);
    two.forEach(({ about: [a, b, c, d, e, f] }, k) => {
      const [field, sign] = k === 0 ? [re, 1] : [im, -1];
      let most = -Infinity;
      let at = { x: 0, y: 0 };
      for (let y = -down; y <= down; y++) {
        for (let x = -far; x <= far; x++) {
          const value = sign * field[((y + FIELD) % FIELD) * FIELD + ((x + FIELD) % FIELD)]!;
          if (value <= most) continue;
          most = value;
          at = { x, y };
        }
      }
      found.push({
        laying: [a, b, (c - a * at.x - b * at.y) * by, d, e, (f - d * at.x - e * at.y) * by],
        alike: most / (FIELD * FIELD) / (power * powers[k]! || 1),
      });
    });
  }
  return found.sort((a, b) => b.alike - a.alike);
}

// --- square by square ---------------------------------------------------------

/** A square with less in it than this (variance) is paper. */
const PAPER = 0.004;

/** This many pixels to the side, a square that tells how far off it is is this much less alike. */
const ASIDE = 3;
const TELLING = 0.12;

/** The squares of the new page with ink in them, each where the old page has the same within `reach` pixels. */
function squaresOf(old: Plane, now: Plane, side: number, reach: number, paper = PAPER): Square[] {
  const { width, height } = now;
  const found: Square[] = [];
  for (let top = 0; top === 0 || top + side / 2 < height; top += side) {
    for (let left = 0; left === 0 || left + side / 2 < width; left += side) {
      const right = Math.min(width, left + side);
      const bottom = Math.min(height, top + side);
      const count = (right - left) * (bottom - top);
      let sum = 0;
      let squares = 0;
      for (let y = top; y < bottom; y++) {
        for (let i = y * width + left; i < y * width + right; i++) {
          const value = now.data[i]!;
          sum += value;
          squares += value * value;
        }
      }
      const spread = squares - (sum * sum) / count;
      if (spread / count <= paper) continue;
      const alikeAt = (dx: number, dy: number) => {
        let theirs = 0;
        let theirSquares = 0;
        let both = 0;
        for (let y = Math.max(top, -dy); y < Math.min(bottom, height - dy); y++) {
          const other = (y + dy) * width + dx;
          const own = y * width;
          for (let x = Math.max(left, -dx); x < Math.min(right, width - dx); x++) {
            const value = old.data[other + x]!;
            theirs += value;
            theirSquares += value * value;
            both += value * now.data[own + x]!;
          }
        }
        const theirSpread = theirSquares - (theirs * theirs) / count;
        return theirSpread <= 1e-9 ? -1 : (both - (theirs * sum) / count) / Math.sqrt(theirSpread * spread);
      };
      let best = { dx: 0, dy: 0, alike: -1 };
      const look = (x: number, y: number, far: number, step: number) => {
        for (let dy = y - far; dy <= y + far; dy += step) {
          for (let dx = x - far; dx <= x + far; dx += step) {
            const alike = alikeAt(dx, dy);
            if (alike > best.alike) best = { dx, dy, alike };
          }
        }
      };
      // Far around, every other pixel first, and then those beside the best.
      look(0, 0, reach, reach > 4 ? 2 : 1);
      if (reach > 4) look(best.dx, best.dy, 1, 1);
      // A little to either side they are less alike, or the square does not tell.
      const tells = (x: number, y: number) => reach === 0 || Math.max(alikeAt(best.dx - x, best.dy - y), alikeAt(best.dx + x, best.dy + y)) < best.alike - TELLING;
      found.push({ x: (left + right) / 2, y: (top + bottom) / 2, ...best, tells: { across: tells(ASIDE, 0), down: tells(0, ASIDE) } });
    }
  }
  return found;
}

/** Three equations with three unknowns; null where they do not say. */
function solve(rows: readonly (readonly number[])[], values: readonly number[]): [number, number, number] | null {
  const m = rows.map((row, i) => [...row, values[i]!]);
  for (let i = 0; i < 3; i++) {
    const pivot = m.slice(i).reduce((best, row, k) => (Math.abs(row[i]!) > Math.abs(m[best]![i]!) ? i + k : best), i);
    [m[i], m[pivot]] = [m[pivot]!, m[i]!];
    if (Math.abs(m[i]![i]!) < 1e-9) return null;
    for (let j = 0; j < 3; j++) {
      if (j === i) continue;
      const times = m[j]![i]! / m[i]![i]!;
      for (let k = i; k < 4; k++) m[j]![k]! -= times * m[i]![k]!;
    }
  }
  return [m[0]![3]! / m[0]![0]!, m[1]![3]! / m[1]![1]!, m[2]![3]! / m[2]![2]!];
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

/** A square is listened to from here on. */
const HEARD = 0.3;
/** One step turns, stretches or shears the page no further than this. */
const MOST_BENT = 0.08;

/**
 * The correction most squares agree on, to within `close` pixels, and how much
 * alike those that do are, all together. Squares that found something else (what is new on the page) have no say.
 */
function agreed(squares: readonly Square[], close: number): { correction: Laying; alike: number } | null {
  const heard = squares.filter(({ alike }) => alike > HEARD);
  const across = heard.filter(({ tells }) => tells.across);
  const down = heard.filter(({ tells }) => tells.down);
  if (across.length < 4 || down.length < 4) return null;
  let correction: Laying = [1, 0, median(across.map(({ dx }) => dx)), 0, 1, median(down.map(({ dy }) => dy))];
  let alike = 0;
  for (let round = 0, within = close * 3; round < 12; round++, within = Math.max(close, within * 0.8)) {
    const [a, b, c, d, e, f] = correction;
    // How far a square is from where the correction puts it, in the directions it tells of.
    const offOf = ({ x, y, dx, dy, tells }: Square) =>
      ((tells.across ? (a * x + b * y + c - x - dx) ** 2 : 0) + (tells.down ? (d * x + e * y + f - y - dy) ** 2 : 0)) / within ** 2;
    const fitted = (from: readonly Square[], to: (square: Square) => number) => {
      const rows = [
        [1e-3, 0, 0],
        [0, 1e-3, 0],
        [0, 0, 0],
      ];
      const values = [0, 0, 0];
      let agreeing = 0;
      for (const square of from) {
        const off = offOf(square);
        if (off >= 1) continue;
        agreeing++;
        const weight = square.alike * (1 - off) ** 2;
        const at = [square.x, square.y, 1];
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) rows[i]![j]! += weight * at[i]! * at[j]!;
          values[i]! += weight * at[i]! * to(square);
        }
      }
      return agreeing < 4 ? null : solve(rows, values);
    };
    const x = fitted(across, (square) => square.x + square.dx);
    const y = fitted(down, (square) => square.y + square.dy);
    if (!x || !y) return null;
    if (Math.max(Math.abs(x[0] - 1), Math.abs(x[1]), Math.abs(y[0]), Math.abs(y[1] - 1)) > MOST_BENT) return null;
    alike = heard.reduce((sum, square) => sum + ((square.tells.across || square.tells.down) && offOf(square) < 1 ? square.alike : 0), 0);
    correction = [...x, ...y];
  }
  return { correction, alike };
}

/** The squares' sides, in pixels of the picture they are looked at in. */
const SIDE = { quarter: 36, half: 48, close: 32 };
/** Both pages have the same in a square from here on. */
const SAME = 0.5;
/** All over the page they are this much alike: no other place is tried. */
const CERTAIN = 0.7;
/** Of so many places as a whole, the best is taken on. */
const TRIED = 6;
/** The paper's own bend is asked for at points this many pixels apart. */
const BEND = 64;

/** How far off the old page is at points BEND pixels apart, row by row: across, and down. */
type Bend = readonly (readonly [across: number, down: number])[];

/** How the paper was bent: each place went where most of the `nearest` squares around it did. */
function bendOf(squares: readonly Square[], { width, height }: Size, nearest: number): Bend {
  const alike = squares.filter((square) => square.alike > 0.45);
  const sure = { across: alike.filter(({ tells }) => tells.across), down: alike.filter(({ tells }) => tells.down) };
  const columns = Math.ceil(width / BEND) + 1;
  const rows = Math.ceil(height / BEND) + 1;
  return Array.from({ length: columns * rows }, (_, i) => {
    const x = ((i % columns) * BEND) / 2;
    const y = (Math.floor(i / columns) * BEND) / 2;
    const around = (from: readonly Square[], of: (square: Square) => number) => {
      const near = from
        .map((square) => ({ square, far: Math.hypot(square.x - x, square.y - y) }))
        .sort((a, b) => a.far - b.far)
        .slice(0, nearest);
      return near.length < 3 ? 0 : 2 * median(near.map(({ square }) => of(square)));
    };
    return [around(sure.across, ({ dx }) => dx), around(sure.down, ({ dy }) => dy)] as const;
  });
}

/** The old page as it lies on the new one, bent as the paper was. */
function bent(old: Plane, laying: Laying, now: Plane, shifts: Bend): Plane {
  const { width, height } = now;
  const across = Math.ceil(width / BEND) + 1;
  const [a, b, c, d, e, f] = laying;
  const data = new Float32Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(y / BEND);
    const v = y / BEND - row;
    for (let x = 0; x < width; x++, i++) {
      const column = Math.floor(x / BEND);
      const u = x / BEND - column;
      const at = row * across + column;
      const shift = (n: 0 | 1) =>
        (shifts[at]![n] * (1 - u) + shifts[at + 1]![n] * u) * (1 - v) + (shifts[at + across]![n] * (1 - u) + shifts[at + across + 1]![n] * u) * v;
      const px = x + shift(0);
      const py = y + shift(1);
      data[i] = valueAt(old, a * px + b * py + c, d * px + e * py + f);
    }
  }
  return { width, height, data };
}

/** Grain and stains of the paper are no darker than this. */
const FAINT = 0.3;
/** Beside the page, this share of the picture shows the edge of the paper and what it lay on. */
const BORDER = 0.06;

/** How many squares of a page have ink in them, but for those at its edges: next to none on a blank page, whatever dust there is. */
export function inkySquares(page: Plane, sheet: Size): number {
  const { width: across, data } = smaller(page, 4);
  const width = Math.min(across, Math.ceil(sheet.width / 4));
  const height = Math.ceil(sheet.height / 4);
  const border = Math.ceil(Math.max(width, height) * BORDER);
  let inky = 0;
  for (let top = border; top < height - border; top += SIDE.quarter) {
    for (let left = border; left < width - border; left += SIDE.quarter) {
      let count = 0;
      let sum = 0;
      let squares = 0;
      for (let y = top; y < Math.min(height - border, top + SIDE.quarter); y++) {
        for (let x = left; x < Math.min(width - border, left + SIDE.quarter); x++) {
          const value = data[y * across + x]!;
          count++;
          sum += value;
          squares += value * value;
        }
      }
      if (squares / count - (sum / count) ** 2 >= PAPER) inky++;
    }
  }
  return inky;
}

/**
 * Lays a page on another that both have next to nothing on them (a number, a
 * heading): too little to go by square by square, so it is put where that lies
 * alike, neither turned nor made larger. Left as it is where nothing does.
 */
export function layNearlyBlank(old: Plane, now: Plane): Laid {
  // On so empty a page the grain of the paper is more than all that is on it: only what is dark is looked at.
  const [oldInk, nowInk] = [old, now].map(({ data, ...size }) => ({ ...size, data: data.map((value) => (value > FAINT ? value : 0)) })) as [Plane, Plane];
  const by = Math.ceil(Math.max(now.width, now.height) / SMALL);
  let laying = AS_IT_IS;
  let alike = 0;
  const [first] = layingsAsAWhole(oldInk, nowInk, [[0, 0]]);
  if (first && first.alike > HEARD) {
    laying = first.laying;
    for (const size of [4, 2, 1]) {
      const small = smaller(nowInk, size);
      const at = inSmaller(laying, size);
      const [square] = squaresOf(laidOut(smaller(oldInk, size), at, small.width, small.height), small, 2 * Math.max(small.width, small.height), size === 4 ? Math.ceil(by / 4) + 1 : 2, 0);
      if (!square) break;
      laying = inSmaller(corrected(at, [1, 0, square.dx, 0, 1, square.dy]), 1 / size);
      alike = square.alike;
        }
  }
  if (alike < HEARD) laying = AS_IT_IS;
  return { laying, old: laidOut(old, laying, now.width, now.height), share: 1, squares: 0, same: null };
}

/** Lays the old page on the new one; null where they have nothing in common to go by. */
export function layOn(old: Plane, now: Plane): Laid | null {
  const quarter = { old: smaller(old, 4), now: smaller(now, 4) };
  let best: { laying: Laying; part: number } | null = null;
  for (const tries of [triesOf((n) => Math.abs(n) <= NEARLY), triesOf((n) => Math.abs(n) > NEARLY)]) {
    if (best && best.part > CERTAIN) break;
    for (const { laying } of layingsAsAWhole(old, now, tries).slice(0, TRIED)) {
      let at = inSmaller(laying, 4);
      let part = 0;
      for (const [reach, close] of [[10, 3], [5, 1.5], [3, 1]] as const) {
        const squares = squaresOf(laidOut(quarter.old, at, quarter.now.width, quarter.now.height), quarter.now, SIDE.quarter, reach);
        const found = agreed(squares, close);
        part = found ? found.alike / squares.length : 0;
        if (!found) break;
        at = corrected(at, found.correction);
      }
      if (part > (best?.part ?? 0)) best = { laying: inSmaller(at, 1 / 4), part };
      // One line of text off, the lines of a page are somewhat alike as well: only where they are the same is there nothing to look for.
      if (part > CERTAIN) break;
    }
  }
  if (!best) return null;

  const half = { old: smaller(old, 2), now: smaller(now, 2) };
  let at = inSmaller(best.laying, 2);
  const lie = () => laidOut(half.old, at, half.now.width, half.now.height);
  for (const [reach, close] of [[5, 2], [3, 1.2]] as const) {
    const found = agreed(squaresOf(lie(), half.now, SIDE.half, reach), close);
    if (found) at = corrected(at, found.correction);
  }
  const laying = inSmaller(at, 1 / 2);
  // By the squares around first; then once more by those next to each place: towards the binding the paper turns down quickly.
  let bend = bendOf(squaresOf(lie(), half.now, SIDE.half, 5), now, 7);
  let laid = bent(old, laying, now, bend);
  const closer = bendOf(squaresOf(smaller(laid, 2), half.now, SIDE.close, 4), now, 3);
  bend = bend.map(([x, y], i) => [x + closer[i]![0], y + closer[i]![1]]);
  laid = bent(old, laying, now, bend);
  const squares = squaresOf(smaller(laid, 2), half.now, SIDE.half, 2);
  const same = squares.filter(({ alike }) => alike > SAME);
  const xs = same.map(({ x }) => x * 2);
  const ys = same.map(({ y }) => y * 2);
  return {
    laying,
    old: laid,
    share: same.length / Math.max(1, squares.length),
    squares: squares.length,
    same:
      same.length === 0
        ? null
        : { x0: Math.min(...xs) - SIDE.half, y0: Math.min(...ys) - SIDE.half, x1: Math.max(...xs) + SIDE.half, y1: Math.max(...ys) + SIDE.half },
  };
}
