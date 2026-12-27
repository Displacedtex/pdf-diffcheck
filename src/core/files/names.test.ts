import { describe, expect, it } from 'vitest';
import { byName, eachOnce, sheetKey, splitByWords } from './names';

describe('byName', () => {
  it('counts the sheets as people do', () => {
    expect(['A-10.pdf', 'A-2.pdf', 'S-1.pdf', 'A-1.pdf'].sort(byName)).toEqual(['A-1.pdf', 'A-2.pdf', 'A-10.pdf', 'S-1.pdf']);
  });
});

describe('splitByWords', () => {
  it('puts files of both versions on their sides', () => {
    expect(splitByWords(['A-01_旧.pdf', 'A-01_新.pdf', 'A-02_新.pdf', 'A-02_旧.pdf'])).toEqual({ old: [0, 3], new: [1, 2] });
    expect(splitByWords(['plan old.pdf', 'plan new.pdf', 'roof new.pdf'])).toEqual({ old: [0], new: [1, 2] });
  });

  it('goes by no word that is in all the names', () => {
    expect(splitByWords(['新築_A-01_改訂前.pdf', '新築_A-01_改訂後.pdf', '新築_A-02_改訂後.pdf'])).toEqual({ old: [0], new: [1, 2] });
  });

  it('says nothing where a name does not, or only one version is there', () => {
    expect(splitByWords(['A-01_旧.pdf', 'A-01_新.pdf', 'A-02.pdf'])).toBeNull();
    expect(splitByWords(['新A-01.pdf', '新A-02.pdf', '新A-03.pdf'])).toBeNull();
    expect(splitByWords(['A-01.pdf', 'A-02.pdf', 'A-03.pdf'])).toBeNull();
  });
});

describe('sheetKey', () => {
  it.each([
    ['A-01_平面図_第2版.pdf', 'A-01 平面図（改訂後）.pdf'],
    ['A-01_rev1.pdf', 'A-01_rev.B.pdf'],
    ['A-01_20250401.pdf', 'A-01_2026-04-01.pdf'],
    ['bracket v2.pdf', 'Bracket v10.pdf'],
    ['S-03_r1.pdf', 'S-03_r2.pdf'],
    ['plan_old.pdf', 'plan_new.pdf'],
  ])('%s and %s are one sheet', (a, b) => expect(sheetKey(a)).toBe(sheetKey(b)));

  it.each([
    ['A-01.pdf', 'A-02.pdf'],
    ['holder.pdf', 'er.pdf'],
    ['bracket1.pdf', 'bracket2.pdf'],
  ])('%s and %s are two', (a, b) => expect(sheetKey(a)).not.toBe(sheetKey(b)));
});

describe('eachOnce', () => {
  it('numbers the names that are there twice', () => {
    expect(eachOnce(['a.pdf', 'A.pdf', 'b.pdf', 'a.pdf', 'a (2).pdf'])).toEqual(['a.pdf', 'A (2).pdf', 'b.pdf', 'a (3).pdf', 'a (2) (2).pdf']);
  });
});
