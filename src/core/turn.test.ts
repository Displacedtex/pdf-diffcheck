import { describe, expect, it } from 'vitest';
import type { PageContent } from './engine';
import type { TextEntity } from './normalize';
import { DEFAULT_PARAMS } from './params';
import { likeness, squaresOfLines, turnedPoint, turnedSize, turnOfSquares, turnOfTexts, uprightBy, type Quarters } from './turn';

const { turn, align } = DEFAULT_PARAMS;
const PAGE = { width: 800, height: 500 };
const ALL: Quarters[] = [0, 1, 2, 3];

const text = (word: string, x: number, y: number, angle = 0) => ({ text: word, x, y, angle, size: 10, bbox: { x, y: y - 8, width: 40, height: 10 } }) as unknown as TextEntity;
const texts = [text('X1', 100, 60), text('X2', 300, 60), text('居間', 200, 250), text('S-101', 700, 470), text('2,730', 90, 300, -90)];
const turnedTexts = (all: readonly TextEntity[], by: Quarters) =>
  all.map((one) => {
    const angle = one.angle + by * 90;
    return { ...one, ...turnedPoint(one, PAGE, by), angle: angle > 180 ? angle - 360 : angle };
  });

describe('turnedPoint', () => {
  it('turns a page clockwise, its upper left corner to the upper right first', () => {
    expect(ALL.map((by) => turnedPoint({ x: 0, y: 0 }, PAGE, by))).toEqual([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 800, y: 500 }, { x: 0, y: 800 }]);
    expect(turnedSize(PAGE, 1)).toEqual({ width: 500, height: 800 });
  });
});

describe('turnOfTexts', () => {
  it('finds how the old page is to be turned to lie as the new one', () => {
    for (const by of ALL) expect(turnOfTexts(texts, turnedTexts(texts, by), PAGE, turn, align)).toBe(by);
  });

  it('lets the sheet be where only some of its texts were set the other way', () => {
    const newer = [...texts.slice(0, 3), ...turnedTexts(texts.slice(3), 1)];
    expect(turnOfTexts(texts, newer, PAGE, turn, align)).toBe(0);
  });

  it('cannot tell from texts that are not on both', () => {
    expect(turnOfTexts(texts, [text('X1', 1, 1), text('A', 5, 5)], PAGE, turn, align)).toBeNull();
  });
});

describe('uprightBy', () => {
  it('turns the page that lies on its side, whichever it is', () => {
    expect(uprightBy(1, texts, turnedTexts(texts, 1), turn)).toEqual({ old: 0, new: 3 });
    expect(uprightBy(3, turnedTexts(texts, 1), texts, turn)).toEqual({ old: 3, new: 0 });
    // One on its left side, the other on its right.
    expect(uprightBy(2, turnedTexts(texts, 1), turnedTexts(texts, 3), turn)).toEqual({ old: 3, new: 1 });
  });

  it('leaves the new page as it is where nothing says how to read them', () => {
    expect(uprightBy(1, [], [], turn)).toEqual({ old: 1, new: 0 });
  });
});

describe('turnOfSquares', () => {
  const lines = (by: Quarters, all: number[][]) =>
    all.map(([x0, y0, x1, y1]) => {
      const [a, b] = [turnedPoint({ x: x0!, y: y0! }, PAGE, by), turnedPoint({ x: x1!, y: y1! }, PAGE, by)];
      return { subpaths: [[[a.x, a.y, b.x, b.y]]], layerOn: true };
    }) as unknown as PageContent['paths'];
  const frame = [[20, 20, 780, 20], [780, 20, 780, 480], [780, 480, 20, 480], [20, 480, 20, 20]];
  const room = [[100, 100, 400, 100], [400, 100, 400, 300], [100, 300, 400, 300], [100, 100, 100, 300], [250, 100, 250, 300], [500, 400, 760, 400], [500, 440, 760, 440]];
  const squares = (by: Quarters, all: number[][]) => squaresOfLines(lines(by, all), turnedSize(PAGE, by), turn);

  it('finds the turn of a sheet without texts, also where something was added', () => {
    for (const by of ALL) expect(turnOfSquares(squares(0, [...frame, ...room]), squares(by, [...frame, ...room, [600, 100, 700, 200]]), turn)).toBe(by);
  });

  it('turns nothing where a page is alike whichever way it lies, or like nothing', () => {
    expect(turnOfSquares(squares(0, frame), squares(1, frame), turn)).toBe(0);
    expect(turnOfSquares(squares(0, room), squares(0, []), turn)).toBe(0);
    expect(likeness(squares(0, []), squares(0, []), 0)).toBe(0);
  });
});
