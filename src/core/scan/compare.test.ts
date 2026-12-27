import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../params';
import { compareScans, type ScanComparison } from './compare';

// Pages drawn here and "scanned": turned, a little larger, unevenly lit, with
// grain and dust, each scan its own way. What was done to the page is known.

const WIDTH = 900;
const HEIGHT = 1200;
const grid = { width: WIDTH, height: HEIGHT, scale: 2 };
const size = { width: WIDTH / 2, height: HEIGHT / 2 };
const sheets = { old: size, new: size };

function numbers(seed: number) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}

type Colour = readonly [number, number, number];
const BLACK: Colour = [30, 30, 30];

class Page {
  readonly pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
  fill(x: number, y: number, width: number, height: number, colour: Colour = BLACK) {
    for (let v = Math.round(y); v < y + height; v++) for (let u = Math.round(x); u < x + width; u++) this.pixels.set(colour, (v * WIDTH + u) * 4);
    return this;
  }
  /** A line of words: each letter two or three strokes. */
  words(x: number, y: number, to: number, seed: number) {
    const next = numbers(seed);
    for (let at = x; at < to - 12; ) {
      const letters = 2 + Math.floor(next() * 7);
      for (let n = 0; n < letters && at < to - 12; n++, at += 12) {
        this.fill(at, y, 3, 16);
        if (next() > 0.5) this.fill(at, y + Math.floor(next() * 3) * 6.5, 9, 3);
        if (next() > 0.5) this.fill(at + 6, y + next() * 8, 3, 8);
      }
      at += 10;
    }
    return this;
  }
  ring(x: number, y: number, radius: number, colour: Colour) {
    for (let v = -radius; v <= radius; v++) for (let u = -radius; u <= radius; u++) if (Math.abs(Math.hypot(u, v) - radius + 3) < 3) this.fill(x + u, y + v, 1, 1, colour);
    return this;
  }
}

/** Lines of text down the page, but for those left out. `seed`: another text. */
function textPage(seed = 1, without: readonly number[] = []): Page {
  const page = new Page();
  for (let line = 0; line < 30; line++) if (!without.includes(line)) page.words(120, 120 + line * 32, 780 - ((line * 37) % 5) * 50, seed * 1000 + line);
  return page;
}

function scanned({ pixels }: Page, seed: number, degrees: number, size: number, dx: number, dy: number): Uint8ClampedArray {
  const next = numbers(seed);
  const out = new Uint8ClampedArray(pixels.length).fill(255);
  const cos = Math.cos((degrees * Math.PI) / 180) / size;
  const sin = Math.sin((degrees * Math.PI) / 180) / size;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const [px, py] = [x - WIDTH / 2 - dx, y - HEIGHT / 2 - dy];
      const [u, v] = [cos * px + sin * py + WIDTH / 2, -sin * px + cos * py + HEIGHT / 2];
      const [u0, v0] = [Math.floor(u), Math.floor(v)];
      const light = 0.9 - (0.12 * x) / WIDTH;
      const grain = (next() - 0.5) * 24;
      for (let c = 0; c < 3; c++) {
        const at = (a: number, b: number) => (a < 0 || b < 0 || a >= WIDTH || b >= HEIGHT ? 255 : pixels[(b * WIDTH + a) * 4 + c]!);
        const value = (at(u0, v0) * (1 - u + u0) + at(u0 + 1, v0) * (u - u0)) * (1 - v + v0) + (at(u0, v0 + 1) * (1 - u + u0) + at(u0 + 1, v0 + 1) * (u - u0)) * (v - v0);
        out[(y * WIDTH + x) * 4 + c] = value * light * (c === 2 ? 0.92 : 1) + grain;
      }
    }
  }
  for (let n = 0; n < 60; n++) {
    const [x, y] = [Math.floor(next() * (WIDTH - 4)), Math.floor(next() * (HEIGHT - 4))];
    for (let k = 0; k < 9; k++) out.fill(60, ((y + Math.floor(k / 3)) * WIDTH + x + (k % 3)) * 4, ((y + Math.floor(k / 3)) * WIDTH + x + (k % 3)) * 4 + 3);
  }
  return out;
}

const once = (page: Page) => scanned(page, 11, -0.5, 0.985, 6, -9);
const again = (page: Page) => scanned(page, 23, 0.6, 1.01, -11, 7);
const compare = (old: Page, now: Page) => compareScans(once(old), again(now), grid, sheets, DEFAULT_PARAMS.scan);
const told = (result: ScanComparison) => {
  if (result.same) throw new Error('taken for one picture');
  return result;
};
/** A place on the page before it was scanned, in points; the second scan lies a little off. */
const near = (box: { x: number; y: number; width: number; height: number }, x: number, y: number) =>
  Math.abs(box.x + box.width / 2 - x / 2) < 15 && Math.abs(box.y + box.height / 2 - y / 2) < 15;

describe('two scans of a page', { timeout: 60_000 }, () => {
  it('has nothing to tell of a page that was scanned twice', () => {
    const result = told(compare(textPage(), textPage()));
    expect(result.laid).toBe(true);
    expect(result.share).toBeGreaterThan(0.9);
    expect(result.places).toEqual([]);
  });

  it('tells where the old page lies', () => {
    const [a, b, c, d, e, f] = told(compare(textPage(), textPage())).laying;
    // The middle of the page went 6 pixels right and 9 up in one scan, 11 left and 7 down in the other.
    const [x, y] = [(WIDTH / 2 - 11) / 2, (HEIGHT / 2 + 7) / 2];
    expect(a * x + b * y + c).toBeCloseTo((WIDTH / 2 + 6) / 2, 0);
    expect(d * x + e * y + f).toBeCloseTo((HEIGHT / 2 - 9) / 2, 0);
    expect(a).toBeCloseTo(0.985 / 1.01, 2);
  });

  it('finds a red stamp put over the text', () => {
    const result = told(compare(textPage(), textPage().ring(600, 500, 50, [205, 60, 60])));
    expect(result.places).toHaveLength(1);
    expect(result.places[0]!.kind).toBe('added');
    expect(near(result.places[0]!.box, 600, 500)).toBe(true);
  });

  it('finds lines taken out, and lines put in', () => {
    const short = textPage(1, [14, 15, 16]);
    const gone = told(compare(textPage(), short));
    expect(gone.places.map(({ kind }) => kind)).toEqual(['removed']);
    expect(near(gone.places[0]!.box, 450, 120 + 15 * 32 + 8)).toBe(true);
    expect(told(compare(short, textPage())).places.map(({ kind }) => kind)).toEqual(['added']);
  });

  it('says of other lines at the same place that they changed', () => {
    const other = textPage(1, [14, 15, 16, 17]);
    for (const line of [14, 15, 16, 17]) other.words(124, 126 + line * 32, 740, 9000 + line);
    const { places } = told(compare(textPage(), other));
    expect(places.map(({ kind }) => kind)).toEqual(['changed']);
  });

  it('is not a line of text off where the lines are all alike', () => {
    // One scan lies most of a line further down than the other: laid a line off, the lines still cover lines.
    const page = textPage(3);
    const { laid, laying, places } = told(compareScans(scanned(page, 11, 0, 1, 0, -26), scanned(page, 23, 1.1, 1, 0, 6), grid, sheets, DEFAULT_PARAMS.scan));
    expect(laid).toBe(true);
    expect(laying[5] + (laying[3] * WIDTH) / 4 + (laying[4] - 1) * (HEIGHT / 4)).toBeCloseTo(-16, 0);
    expect(places).toEqual([]);
  });

  it('takes a page that bends towards the binding for the same page', () => {
    const flat = once(textPage());
    const curved = new Uint8ClampedArray(flat.length).fill(255);
    // The last tenth goes up to 9 pixels up, as paper does that turns down into the binding.
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
      const from = Math.min(HEIGHT - 1, y + Math.round(9 * Math.max(0, (x - WIDTH * 0.75) / (WIDTH * 0.25)) ** 2));
      for (let c = 0; c < 3; c++) curved[(y * WIDTH + x) * 4 + c] = flat[(from * WIDTH + x) * 4 + c]!;
    }
    expect(told(compareScans(curved, again(textPage()), grid, sheets, DEFAULT_PARAMS.scan)).places).toEqual([]);
  });

  it('takes the shadow of the binding and the edge of the paper for what they are', () => {
    const shadow = textPage().fill(0, 0, 26, HEIGHT, [90, 80, 70]).fill(858, 60, 4, 1000);
    expect(told(compare(textPage(), shadow)).places).toEqual([]);
  });

  it('says no more of another page than that it is another', () => {
    const result = told(compare(textPage(1), textPage(2)));
    expect(result.laid).toBe(false);
    expect(result.places).toEqual([]);
  });

  it('finds what was put on a page that was blank, and nothing on one that is', () => {
    expect(told(compare(new Page(), new Page()))).toMatchObject({ laid: true, places: [] });
    const { laid, places } = told(compare(new Page(), new Page().ring(450, 600, 50, [40, 60, 160])));
    expect(laid).toBe(true);
    expect(places.map(({ kind }) => kind)).toEqual(['added']);
  });

  it('lays a page with a number and no more on the other by that', () => {
    const number = () => new Page().words(420, 1100, 470, 5);
    expect(told(compare(number(), number())).places).toEqual([]);
  });

  it('leaves one picture that was changed at a place to the pixels', () => {
    const page = textPage();
    expect(compareScans(page.pixels, textPage().fill(500, 500, 80, 80, [250, 230, 90]).pixels, grid, sheets, DEFAULT_PARAMS.scan)).toEqual({ same: true });
  });

  it('compares a large sheet at a size it can', () => {
    const large = (pixels: Uint8ClampedArray) => {
      const out = new Uint8ClampedArray(pixels.length * 4);
      for (let y = 0; y < HEIGHT * 2; y++) for (let x = 0; x < WIDTH * 2; x++) for (let c = 0; c < 4; c++) out[(y * WIDTH * 2 + x) * 4 + c] = pixels[((y >> 1) * WIDTH + (x >> 1)) * 4 + c]!;
      return out;
    };
    const result = told(
      compareScans(large(once(textPage())), large(again(textPage().ring(600, 500, 50, [205, 60, 60]))), { width: WIDTH * 2, height: HEIGHT * 2, scale: 4 }, sheets, { ...DEFAULT_PARAMS.scan, maxPixels: 2_000_000 }),
    );
    expect(result.places.map(({ kind }) => kind)).toEqual(['added']);
    expect(near(result.places[0]!.box, 600, 500)).toBe(true);
  });
});
