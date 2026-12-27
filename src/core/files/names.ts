import { CHANGE_WORDS, NEWER_WORDS, OLDER_WORDS, hasWord, stem } from '../fileOrder';

// What the names of files say where each version is several of them: which
// version a file is of, and which sheet it is.

const ORDER = new Intl.Collator('en', { numeric: true });

/** Names in the order people number sheets: A-2 before A-10. */
export const byName = (a: string, b: string): number => ORDER.compare(a, b);

/**
 * Files put in all at once, those of both versions: the older ones and the
 * newer ones, by a word each name has for it (旧／新, old／new, 改訂前／改訂後).
 * Null unless every name says it, and both versions are there. A word that
 * all of them have is part of what they are called (新築工事).
 */
export function splitByWords(names: readonly string[]): { old: number[]; new: number[] } | null {
  const all = names.map(stem);
  const telling = (words: readonly string[]) => words.filter((word) => !all.every((name) => hasWord(name, word)));
  const [older, newer] = [telling(OLDER_WORDS), telling(NEWER_WORDS)];
  const split: { old: number[]; new: number[] } = { old: [], new: [] };
  for (const [n, name] of all.entries()) {
    const isOld = older.some((word) => hasWord(name, word));
    const isNew = newer.some((word) => hasWord(name, word));
    if (isOld === isNew) return null;
    split[isOld ? 'old' : 'new'].push(n);
  }
  return split.old.length > 0 && split.new.length > 0 ? split : null;
}

const DATE = /(?:19|20)\d{2}[-_./年]?\d{1,2}[-_./月]?\d{1,2}日?/gu;
/** Which version it is, said with a number or a letter: 第3版, rev.B, v2, _r1 at the end. */
const VERSION = /第?\d+版|(?<![a-z])(?:rev|revision|ver|version)[\s._-]*(?:\d+(?:\.\d+)*|[a-z](?![a-z]))|(?<![a-z\d])v[\s._-]?\d+(?:\.\d+)*(?!\d)|[\s._(-]r\d+\)?$/gu;
const WORDS = [...OLDER_WORDS, ...NEWER_WORDS, ...CHANGE_WORDS].sort((a, b) => b.length - a.length);

/** The name of a file without what tells its version: the same for the same sheet, as far as names go. */
export function sheetKey(name: string): string {
  let key = stem(name).replace(DATE, ' ').replace(VERSION, ' ');
  for (const word of WORDS) {
    if (!/^[a-z]+$/u.test(word)) key = key.replaceAll(word, ' ');
    else key = key.replace(new RegExp(`(?<![a-z])${word}(?![a-z])`, 'gu'), ' ');
  }
  return key.replace(/[\s._\-()[\]【】「」]+/gu, '');
}

/** Each name once: of those alike, all but the first get a number, 「A-01 (2).pdf」. */
export function eachOnce(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const [head, tail] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let own = name;
    for (let n = 2; taken.has(own.toLowerCase()); n++) own = `${head} (${n})${tail}`;
    taken.add(own.toLowerCase());
    return own;
  });
}
