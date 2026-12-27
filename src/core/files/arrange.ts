import { matchSparse, type Edge } from '../assignment';
import { likenessOf, type PageSignature } from '../pagePairing';
import type { PairingParams } from '../params';
import { byName, sheetKey } from './names';
import { firstPages, placeOf } from './place';

// Where each version is several files: they are put one after the other and
// compared as one. For that the files of the two versions have to stand in
// the same order, and which file is which is told by what is in them: after
// a sheet was put in and all were numbered anew, the names say nothing.

export interface FileInSet {
  name: string;
  /** What each of its pages is recognised by, in order. */
  pages: readonly PageSignature[];
}

/** A file of each version that belong together: sheets of the one are in the other. */
interface Link {
  old: number;
  new: number;
  /** Page by page, where in each version (counted over all its files) they have the same sheet. */
  at: { old: number; new: number }[];
}

/**
 * Which files belong together. By their pages, matched one to one so that
 * they are as alike as possible in total; a file may go with several, where
 * one version has in one file what the other has in many. Files of which no
 * page is recognised (scans, sheets drawn anew) go together where their
 * names are the same but for the version, and no other's is.
 */
function linksOf(older: readonly FileInSet[], newer: readonly FileInSet[], params: PairingParams): Link[] {
  const [oldPages, newPages] = [older, newer].map((files) => files.flatMap(({ pages }) => pages)) as [PageSignature[], PageSignature[]];
  const [oldCounts, newCounts] = [older, newer].map((files) => files.map(({ pages }) => pages.length)) as [number[], number[]];
  const alike = likenessOf(oldPages, newPages, params);
  const edges: Edge[] = [];
  for (const [row, a] of oldPages.entries()) {
    if (a.size === 0) continue;
    for (const [col, b] of newPages.entries()) {
      const likeness = alike[row * newPages.length + col]!;
      if (b.size > 0 && likeness >= params.minSimilarity) edges.push({ row, col, cost: 1 - likeness });
    }
  }
  const links = new Map<string, Link>();
  // A page left alone costs half: any two that are alike are better matched.
  for (const [row, col] of matchSparse(oldPages.length, newPages.length, edges, 0.5).pairs) {
    const [a, b] = [placeOf(oldCounts, row).file, placeOf(newCounts, col).file];
    const key = `${a} ${b}`;
    const link = links.get(key) ?? { old: a, new: b, at: [] };
    link.at.push({ old: row, new: col });
    links.set(key, link);
  }
  const found = [...links.values()];
  const [oldFirst, newFirst] = [firstPages(oldCounts), firstPages(newCounts)];
  const unknown = (files: readonly FileInSet[], side: 'old' | 'new') => {
    const keys = new Map<string, number[]>();
    for (const [n, { name }] of files.entries()) {
      const key = sheetKey(name);
      if (key !== '' && !found.some((link) => link[side] === n)) keys.set(key, [...(keys.get(key) ?? []), n]);
    }
    return keys;
  };
  const named = unknown(newer, 'new');
  for (const [key, [a, ...more]] of unknown(older, 'old')) {
    const [b, ...others] = named.get(key) ?? [];
    if (a === undefined || b === undefined || more.length > 0 || others.length > 0) continue;
    found.push({ old: a, new: b, at: [{ old: oldFirst[a]!, new: newFirst[b]! }] });
  }
  return found;
}

/**
 * The order to put the files of each version in: the new ones by name, and
 * the old ones as those they belong to. Where the old version is one file
 * and the new one several, the new ones as its pages. A file that belongs to
 * none stays behind the one before it by name.
 */
export function arrangeFiles(older: readonly FileInSet[], newer: readonly FileInSet[], params: PairingParams): { old: number[]; new: number[] } {
  const named = (files: readonly FileInSet[]) => files.map((_, n) => n).sort((a, b) => byName(files[a]!.name, files[b]!.name) || a - b);
  const order = { old: named(older), new: named(newer) };
  const [set, by] = older.length === 1 && newer.length > 1 ? (['new', 'old'] as const) : (['old', 'new'] as const);
  // The pages of the version that stays are counted in its order.
  const stays = order[by].map((n) => (by === 'new' ? newer : older)[n]!);
  const links = set === 'old' ? linksOf(older, stays, params) : linksOf(stays, newer, params);
  let last = -1;
  const place = new Map<number, number>();
  for (const n of order[set]) {
    const at = links.filter((link) => link[set] === n).flatMap((link) => link.at.map((pages) => pages[by]));
    if (at.length > 0) last = at.reduce((sum, page) => sum + page, 0) / at.length;
    place.set(n, last);
  }
  order[set].sort((a, b) => place.get(a)! - place.get(b)!);
  return order;
}

/**
 * Whether two pages that are not alike may be the same sheet drawn anew: only
 * where their files belong together. The pages are counted over all files of
 * a version, in the order given.
 */
export function mayBeSameSheet(older: readonly FileInSet[], newer: readonly FileInSet[], params: PairingParams): (old: number, now: number) => boolean {
  const together = new Set(linksOf(older, newer, params).map((link) => `${link.old} ${link.new}`));
  const [oldCounts, newCounts] = [older, newer].map((files) => files.map(({ pages }) => pages.length)) as [number[], number[]];
  return (old, now) => together.has(`${placeOf(oldCounts, old).file} ${placeOf(newCounts, now).file}`);
}
