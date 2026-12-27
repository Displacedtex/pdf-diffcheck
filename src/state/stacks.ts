import type { FileDates, OpenFailure, PageSize } from '../core/engine';
import { newerByName } from '../core/fileOrder';
import { byName, splitByWords } from '../core/files/names';
import { latestDates } from '../core/files/shelf';
import { swappedDates } from '../core/report';

// Each version as several files: two piles, filled in any number of goes and
// compared when their user says so. For one file a version, see slots.ts.

export type Side = 'old' | 'new';
export const SIDES = ['old', 'new'] as const;

/** `F`: a File; the tests have something simpler. */
export type StackFile<F> = { id: number; name: string; file: F } & (
  | { status: 'loading' }
  | { status: 'ready'; pages: readonly PageSize[]; dates: FileDates }
  /** It stays in the pile, and is not compared. */
  | { status: 'error'; reason: OpenFailure }
);

export interface Stack<F> {
  /** The folder all of them came in, if they came in one. */
  folder: string | null;
  /** By name. */
  files: readonly StackFile<F>[];
}

export interface Stacks<F> {
  old: Stack<F>;
  new: Stack<F>;
  /** Two folders came together, and their names do not say which is the old one: the dates in the files are asked once all are open. */
  undecided?: true;
}

export const EMPTY_STACKS: Stacks<never> = { old: { folder: null, files: [] }, new: { folder: null, files: [] } };

/** Files that came together: loose ones, or those of a folder. */
export interface Group<F> {
  folder: string | null;
  files: readonly F[];
}

/** Which files go on which pile. */
export interface Placed<F> {
  side: Side;
  folder: string | null;
  files: readonly F[];
}

/**
 * Where files go that were dropped: on the pile they were dropped on
 * (`onto`); else, with nothing there yet, two folders are the two versions,
 * and so are files whose names all say which they are of; else all of them
 * go on the pile that is still empty, the old one first. Null where both
 * have files: which one is meant is not guessed.
 */
export function placeGroups<F extends { name: string }>(groups: readonly Group<F>[], stacks: Stacks<unknown>, onto: Side | null): { placed: Placed<F>[]; undecided: boolean } | null {
  const files = groups.flatMap((group) => group.files);
  const whole = (side: Side) => ({ placed: [{ side, folder: groups.length === 1 ? groups[0]!.folder : null, files }], undecided: false });
  if (onto) return whole(onto);
  const free = SIDES.filter((side) => stacks[side].files.length === 0);
  if (free.length === 2) {
    const [a, b] = groups;
    if (groups.length === 2 && a!.folder !== null && b!.folder !== null) {
      const aIsNewer = newerByName(a!.folder, b!.folder);
      const [older, newer] = aIsNewer === true ? [b!, a!] : [a!, b!];
      return { placed: [{ side: 'old', ...older }, { side: 'new', ...newer }], undecided: aIsNewer === null };
    }
    const split = splitByWords(files.map(({ name }) => name));
    if (split) return { placed: SIDES.map((side) => ({ side, folder: null, files: split[side].map((n) => files[n]!) })), undecided: false };
  }
  return free[0] ? whole(free[0]) : null;
}

export type StacksAction<F> =
  | { type: 'add'; side: Side; folder: string | null; files: readonly { id: number; name: string; file: F }[] }
  | { type: 'undecided' }
  | { type: 'opened'; id: number; pages: readonly PageSize[]; dates: FileDates; swappedAfter: number }
  | { type: 'failed'; id: number; reason: OpenFailure; swappedAfter: number }
  | { type: 'remove'; id: number }
  | { type: 'empty'; side: Side }
  | { type: 'swap' };

const swap = <F,>(stacks: Stacks<F>): Stacks<F> => ({ old: stacks.new, new: stacks.old });

/** The files of a pile that can be compared. */
export const readyFiles = <F,>({ files }: Stack<F>) => files.filter((file) => file.status === 'ready');

export const isLoading = (stacks: Stacks<unknown>) => SIDES.some((side) => stacks[side].files.some(({ status }) => status === 'loading'));

/** Both piles have something to compare, and nothing is still being read. */
export const canStart = (stacks: Stacks<unknown>) => !isLoading(stacks) && SIDES.every((side) => readyFiles(stacks[side]).length > 0);

export function stacksReducer<F>(stacks: Stacks<F>, action: StacksAction<F>): Stacks<F> {
  /** Every pile with its files as `change` makes them. */
  const each = (change: (file: StackFile<F>) => StackFile<F> | null): Stacks<F> => {
    const pile = (side: Side): Stack<F> => {
      const files = stacks[side].files.flatMap((file) => change(file) ?? []);
      return { folder: files.length === 0 ? null : stacks[side].folder, files };
    };
    return { ...stacks, old: pile('old'), new: pile('new') };
  };
  const settled = (next: Stacks<F>, after: number): Stacks<F> => {
    if (!next.undecided || isLoading(next)) return next;
    const { undecided: _, ...rest } = next;
    const dates = (side: Side) => latestDates(readyFiles(rest[side]));
    return swappedDates({ old: dates('old'), new: dates('new') }, after) ? swap(rest) : rest;
  };
  switch (action.type) {
    case 'add': {
      const { side, files } = action;
      const before = stacks[side];
      const added = files.map((file): StackFile<F> => ({ ...file, status: 'loading' }));
      return {
        ...stacks,
        [side]: {
          folder: before.files.length === 0 ? action.folder : null,
          files: [...before.files, ...added].sort((a, b) => byName(a.name, b.name)),
        },
      };
    }
    case 'undecided':
      return { ...stacks, undecided: true };
    case 'opened':
      return settled(each((file) => (file.id === action.id ? { id: file.id, name: file.name, file: file.file, status: 'ready', pages: action.pages, dates: action.dates } : file)), action.swappedAfter);
    case 'failed':
      return settled(each((file) => (file.id === action.id ? { id: file.id, name: file.name, file: file.file, status: 'error', reason: action.reason } : file)), action.swappedAfter);
    case 'remove':
      return each((file) => (file.id === action.id ? null : file));
    case 'empty':
      return { ...stacks, [action.side]: EMPTY_STACKS[action.side] };
    case 'swap':
      return swap(stacks);
  }
}
