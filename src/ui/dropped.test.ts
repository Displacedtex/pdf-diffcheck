import { describe, expect, it } from 'vitest';
import { groupsIn } from './dropped';

type Tree = { [name: string]: Tree | string };

/** Folders as the browser gives them, a few entries at a time. */
function folder(name: string, tree: Tree): FileSystemDirectoryEntry {
  const entries = Object.entries(tree).map(([own, value]) =>
    typeof value === 'string'
      ? { name: own, isFile: true, isDirectory: false, file: (done: (file: File) => void) => done(new File([value], own)) }
      : folder(own, value),
  );
  return {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      const left = [...entries];
      return { readEntries: (done: (some: unknown[]) => void) => done(left.splice(0, 2)) };
    },
  } as unknown as FileSystemDirectoryEntry;
}

const read = async (tree: Tree) => (await groupsIn(folder('set', tree))).map(({ folder: name, files }) => [name, files.map((file) => file.name).sort()]);

describe('groupsIn', () => {
  it('takes the PDFs of a folder and of those in it, and nothing else', async () => {
    expect(await read({ 'a.pdf': '', '._a.pdf': '', 'a.dwg': '', 'b.PDF': '', more: { 'c.pdf': '', 'x.txt': '' } })).toEqual([['set', ['a.pdf', 'b.PDF', 'c.pdf']]]);
  });

  it('takes a folder of two folders for those two', async () => {
    expect(await read({ 旧: { 'a.pdf': '' }, 新: { 'a.pdf': '', 'b.pdf': '' }, '.DS_Store': '' })).toEqual([['旧', ['a.pdf']], ['新', ['a.pdf', 'b.pdf']]]);
    expect(await read({ 旧: { 'a.pdf': '' }, 新: { 'a.pdf': '' }, 'c.pdf': '' })).toEqual([['set', ['a.pdf', 'a.pdf', 'c.pdf']]]);
    expect(await read({ 構造: { 'a.pdf': '' }, 意匠: { 'b.pdf': '' }, 設備: { 'c.pdf': '' } })).toEqual([['set', ['a.pdf', 'b.pdf', 'c.pdf']]]);
  });
});
