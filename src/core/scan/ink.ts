import type { RasterGrid } from '../residual';

// A scan is a picture of paper: grey or yellow, darker towards the binding,
// lit from one side. What is on the page is what is darker than the paper
// around it, in any colour.

/** One number a pixel, row by row. */
export interface Plane {
  width: number;
  height: number;
  data: Float32Array;
}

type Pixels = Uint8Array | Uint8ClampedArray;

/** The side of the squares the paper is looked for in, in pixels. */
const SQUARE = 24;
/** The paper of a square is as light as this share of its pixels at least. */
const LIGHTEST = 0.1;
/** Where a photograph covers the paper, the paper is as light as this many squares around it show. */
const AROUND = 2;

/** How light the paper is, channel by channel, square by square. */
function paperOf(pixels: Pixels, width: number, height: number, channel: number): { across: number; down: number; light: Float32Array } {
  const across = Math.ceil(width / SQUARE);
  const down = Math.ceil(height / SQUARE);
  const lightest = new Float32Array(across * down);
  const counts = new Uint32Array(256);
  for (let v = 0; v < down; v++) {
    for (let u = 0; u < across; u++) {
      counts.fill(0);
      let all = 0;
      for (let y = v * SQUARE; y < Math.min(height, (v + 1) * SQUARE); y += 2) {
        for (let x = u * SQUARE; x < Math.min(width, (u + 1) * SQUARE); x += 2) {
          counts[pixels[(y * width + x) * 4 + channel]!]!++;
          all++;
        }
      }
      let light = 255;
      for (let seen = 0; light > 0; light--) {
        seen += counts[light]!;
        if (seen >= all * LIGHTEST) break;
      }
      lightest[v * across + u] = light;
    }
  }
  // No square is much darker than most of the page: that would be ink all over.
  const usual = [...lightest].sort((a, b) => a - b)[Math.floor(lightest.length * 0.6)]!;
  const light = new Float32Array(across * down);
  for (let v = 0; v < down; v++) {
    for (let u = 0; u < across; u++) {
      let most = Math.max(usual * 0.75, 40);
      for (let b = Math.max(0, v - AROUND); b <= Math.min(down - 1, v + AROUND); b++) {
        for (let a = Math.max(0, u - AROUND); a <= Math.min(across - 1, u + AROUND); a++) most = Math.max(most, lightest[b * across + a]!);
      }
      light[v * across + u] = most;
    }
  }
  return { across, down, light };
}

/** How much darker than the paper around it each pixel is, 0…1, in the channel where it is the most: red and blue ink are ink as well. */
export function inkOf(pixels: Pixels, { width, height }: Pick<RasterGrid, 'width' | 'height'>): Plane {
  const papers = [0, 1, 2].map((channel) => paperOf(pixels, width, height, channel));
  const { across, down } = papers[0]!;
  const data = new Float32Array(width * height);
  // Between the middles of four squares, the light of the paper goes over from one to the next.
  const between = (at: number, count: number) => {
    const place = Math.min(count - 1, Math.max(0, (at + 0.5) / SQUARE - 0.5));
    const from = Math.floor(place);
    return { from, to: Math.min(count - 1, from + 1), part: place - from };
  };
  const columns = Array.from({ length: width }, (_, x) => between(x, across));
  for (let y = 0; y < height; y++) {
    const row = between(y, down);
    for (let x = 0; x < width; x++) {
      const column = columns[x]!;
      let least = 1;
      for (let channel = 0; channel < 3; channel++) {
        const { light } = papers[channel]!;
        const above = light[row.from * across + column.from]! * (1 - column.part) + light[row.from * across + column.to]! * column.part;
        const below = light[row.to * across + column.from]! * (1 - column.part) + light[row.to * across + column.to]! * column.part;
        least = Math.min(least, pixels[(y * width + x) * 4 + channel]! / (above * (1 - row.part) + below * row.part));
      }
      data[y * width + x] = Math.max(0, 1 - least);
    }
  }
  return { width, height, data };
}

/** The same picture with each `by` × `by` pixels as one. */
export function smaller(plane: Plane, by: number): Plane {
  if (by === 1) return plane;
  const width = Math.ceil(plane.width / by);
  const height = Math.ceil(plane.height / by);
  const data = new Float32Array(width * height);
  for (let y = 0, i = 0; y < plane.height; y++) {
    const row = Math.floor(y / by) * width;
    for (let x = 0; x < plane.width; x++, i++) data[row + Math.floor(x / by)]! += plane.data[i]!;
  }
  for (let i = 0; i < data.length; i++) data[i]! /= by * by;
  return { width, height, data };
}

/** The most there is within `reach` pixels of each pixel. */
export function mostAround({ width, height, data }: Plane, reach: number): Float32Array {
  const across = new Float32Array(data.length);
  const out = new Float32Array(data.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let most = 0;
      for (let i = row + Math.max(0, x - reach); i <= row + Math.min(width - 1, x + reach); i++) if (data[i]! > most) most = data[i]!;
      across[row + x] = most;
    }
  }
  for (let y = 0; y < height; y++) {
    const from = Math.max(0, y - reach);
    const to = Math.min(height - 1, y + reach);
    for (let x = 0; x < width; x++) {
      let most = 0;
      for (let i = from * width + x; i <= to * width + x; i += width) if (across[i]! > most) most = across[i]!;
      out[y * width + x] = most;
    }
  }
  return out;
}
