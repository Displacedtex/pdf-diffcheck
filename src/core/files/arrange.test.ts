import { describe, expect, it } from 'vitest';
import type { PageSignature } from '../pagePairing';
import { arrangeFiles, mayBeSameSheet, type FileInSet } from './arrange';
import { byFile, inFile, placeOf } from './place';

const params = { minSimilarity: 0.2 };
/** A sheet: what every sheet has, and labels of its own. */
const sheet = (...own: string[]): PageSignature => new Map(['HEADER', 'SCALE', ...own.flatMap((name) => [name, `${name}-a`, `${name}-b`, `${name}-c`])].map((token) => [`t:${token}`, 1]));
const file = (name: string, ...pages: PageSignature[]): FileInSet => ({ name, pages });
const names = (files: readonly FileInSet[], order: readonly number[]) => order.map((n) => files[n]!.name);
const arranged = (older: FileInSet[], newer: FileInSet[]) => {
  const { old, new: now } = arrangeFiles(older, newer, params);
  return { old: names(older, old), new: names(newer, now) };
};

describe('arrangeFiles', () => {
  it('has the new files by name and the old ones as those they are, whatever they are called', () => {
    const older = [file('x3', sheet('roof')), file('x1', sheet('plan')), file('x2', sheet('section'))];
    const newer = [file('A-10', sheet('roof')), file('A-2', sheet('section', 'more')), file('A-1', sheet('plan'))];
    expect(arranged(older, newer)).toEqual({ old: ['x1', 'x2', 'x3'], new: ['A-1', 'A-2', 'A-10'] });
  });

  it('goes by what is in them after a sheet was put in and all were numbered anew', () => {
    const older = [file('1', sheet('plan')), file('2', sheet('section')), file('3', sheet('roof'))];
    const newer = [file('1', sheet('cover')), file('2', sheet('plan')), file('3', sheet('section')), file('4', sheet('roof'))];
    const may = mayBeSameSheet(older, newer, params);
    expect([0, 1, 2].map((old) => [0, 1, 2, 3].filter((now) => may(old, now)))).toEqual([[1], [2], [3]]);
  });

  it('goes by the names, but for the version, where nothing in them is recognised', () => {
    const nothing: PageSignature = new Map();
    const older = [file('B_rev1', nothing), file('A_rev1', sheet('what it was')), file('C', sheet('gone'))];
    const newer = [file('A_rev2', sheet('drawn anew')), file('B_rev2', nothing), file('D', sheet('come'))];
    expect(arranged(older, newer).old).toEqual(['A_rev1', 'B_rev1', 'C']);
    const may = mayBeSameSheet([older[1]!, older[0]!, older[2]!], newer, params);
    expect([may(0, 0), may(1, 1), may(2, 2), may(0, 1)]).toEqual([true, true, false, false]);
  });

  it('puts the files of a split version in the order of the pages of the whole one', () => {
    const whole = [file('set', sheet('roof'), sheet('plan'), sheet('section'))];
    const split = [file('a plan', sheet('plan')), file('b roof', sheet('roof')), file('c section', sheet('section'))];
    expect(arranged(whole, split).new).toEqual(['b roof', 'a plan', 'c section']);
    expect(arranged(split, whole).old).toEqual(['b roof', 'a plan', 'c section']);
  });

  it('leaves a file that belongs to none behind the one before it by name', () => {
    const older = [file('1', sheet('plan')), file('2', sheet('gone')), file('3', sheet('roof'))];
    const newer = [file('a', sheet('roof')), file('b', sheet('plan'))];
    expect(arranged(older, newer).old).toEqual(['3', '1', '2']);
    expect(arranged([file('0', sheet('gone')), older[0]!], newer).old).toEqual(['0', '1']);
  });
});

describe('places in files', () => {
  const version = { name: 'set', parts: [{ name: 'a', pageCount: 2 }, { name: 'b', pageCount: 1 }, { name: 'c', pageCount: 3 }] };

  it('finds the file of a page and its number there', () => {
    expect([0, 1, 2, 3, 5].map((page) => placeOf([2, 1, 3], page))).toEqual([
      { file: 0, page: 0 },
      { file: 0, page: 1 },
      { file: 1, page: 0 },
      { file: 2, page: 0 },
      { file: 2, page: 2 },
    ]);
    expect(inFile(version, 2)).toEqual({ name: 'b', page: 0, only: true });
    expect(inFile({ name: 'one' }, 2)).toEqual({ name: 'one', page: 2, only: false });
  });

  it('says the pages of each file', () => {
    expect(byFile(version, [0, 1, 2, 4, 5])).toEqual([
      { name: 'a', pages: [0, 1], only: false },
      { name: 'b', pages: [0], only: true },
      { name: 'c', pages: [1, 2], only: false },
    ]);
  });
});
