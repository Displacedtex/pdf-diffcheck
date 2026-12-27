import { describe, expect, it } from 'vitest';
import { messages } from '../i18n';
import { exportName, fileOfPage, fileOfPair, filesOfPair, versionFiles, versionName } from './fileText';

const t = messages.ja;
const parts = [{ name: 'A-01.pdf', pageCount: 1 }, { name: 'A-02.pdf', pageCount: 2 }];
const folder = { name: '旧図面', parts };
const loose = { name: 'A-01.pdf', parts };
const one = { name: 'set.pdf' };

describe('versions that are several files', () => {
  it('go by their folder, or by the first of them', () => {
    expect([versionName(folder, t), versionName(loose, t), versionName(one, t)]).toEqual(['旧図面（2 ファイル）', 'A-01.pdf ほか 1 ファイル', 'set.pdf']);
    expect([exportName(folder, t), exportName(loose, t), exportName(one, t)]).toEqual(['旧図面', 'A-01ほか1件', 'set.pdf']);
    expect(versionFiles(folder, t)).toBe('旧図面（2 ファイル）\nA-01.pdf\nA-02.pdf');
    expect(versionFiles(one, t)).toBe('set.pdf');
  });

  it('name the file of a page, and its number there where it has others', () => {
    expect([0, 1, 2].map((page) => fileOfPage(folder, page, t))).toEqual(['A-01', 'A-02　1 ページ目', 'A-02　2 ページ目']);
    expect(fileOfPage(one, 1, t)).toBe('');
  });

  it('name a pair of pages by the new file, both where they differ', () => {
    const renamed = { name: '新図面', parts: [{ name: 'B-01.pdf', pageCount: 1 }] };
    expect(fileOfPair({ old: folder, new: renamed }, { old: 0, new: 0 }, t)).toBe('B-01');
    expect(filesOfPair({ old: folder, new: renamed }, { old: 0, new: 0 }, t)).toBe('旧　A-01\n新　B-01');
    expect(filesOfPair({ old: folder, new: folder }, { old: 0, new: 0 }, t)).toBe('A-01');
    expect(fileOfPair({ old: folder, new: renamed }, { old: 2, new: null }, t)).toBe('A-02　2 ページ目');
    expect(fileOfPair({ old: folder, new: one }, { old: 0, new: 3 }, t)).toBe('set　4 ページ目');
    expect(fileOfPair({ old: one, new: one }, { old: 0, new: 0 }, t)).toBe('');
  });
});
