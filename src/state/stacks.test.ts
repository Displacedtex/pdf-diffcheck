import { describe, expect, it } from 'vitest';
import { EMPTY_STACKS, canStart, placeGroups, stacksReducer, type Group, type Stacks, type StacksAction } from './stacks';

type F = { name: string };
const files = (...names: string[]): F[] => names.map((name) => ({ name }));
const loose = (...names: string[]): Group<F> => ({ folder: null, files: files(...names) });
const folder = (name: string, ...inside: string[]): Group<F> => ({ folder: name, files: files(...inside) });
const after = 1000;
const run = (...actions: StacksAction<F>[]) => actions.reduce<Stacks<F>>(stacksReducer, EMPTY_STACKS);
let id = 0;
const add = (side: 'old' | 'new', names: string[], from: string | null = null): StacksAction<F> => ({ type: 'add', side, folder: from, files: names.map((name) => ({ id: ++id, name, file: { name } })) });
const at = (stacks: Stacks<F>, side: 'old' | 'new') => stacks[side].files.map(({ name }) => name);
const placed = (groups: Group<F>[], stacks: Stacks<F> = EMPTY_STACKS, onto: 'old' | 'new' | null = null) =>
  placeGroups(groups, stacks, onto)?.placed.map(({ side, folder: from, files: put }) => [side, from, put.map(({ name }) => name)]);

describe('placeGroups', () => {
  it('puts files on the pile they are dropped on', () => {
    expect(placed([loose('a_new.pdf', 'b_old.pdf')], EMPTY_STACKS, 'new')).toEqual([['new', null, ['a_new.pdf', 'b_old.pdf']]]);
  });

  it('takes two folders for the two versions, by their names', () => {
    expect(placed([folder('新', 'a.pdf'), folder('旧', 'b.pdf')])).toEqual([['old', '旧', ['b.pdf']], ['new', '新', ['a.pdf']]]);
    expect(placeGroups([folder('x', 'a.pdf'), folder('y', 'b.pdf')], EMPTY_STACKS, null)!.undecided).toBe(true);
  });

  it('tells files of both versions apart by the words in their names', () => {
    expect(placed([loose('1_旧.pdf', '1_新.pdf', '2_旧.pdf', '2_新.pdf')])).toEqual([
      ['old', null, ['1_旧.pdf', '2_旧.pdf']],
      ['new', null, ['1_新.pdf', '2_新.pdf']],
    ]);
  });

  it('fills the old pile first, then the new one, and guesses no more', () => {
    expect(placed([folder('set', '1.pdf', '2.pdf', '3.pdf')])).toEqual([['old', 'set', ['1.pdf', '2.pdf', '3.pdf']]]);
    const one = run(add('old', ['1.pdf']));
    expect(placed([loose('1.pdf', '2.pdf')], one)).toEqual([['new', null, ['1.pdf', '2.pdf']]]);
    expect(placed([loose('3.pdf')], stacksReducer(one, add('new', ['1.pdf'])))).toBeUndefined();
  });
});

describe('stacksReducer', () => {
  const dates = (modified: string | null) => ({ created: null, modified });
  const opened = (n: number, modified: string | null = null): StacksAction<F> => ({ type: 'opened', id: n, pages: [{ width: 1, height: 1 }], dates: dates(modified), swappedAfter: after });

  it('keeps each pile by name, in the order sheets are numbered in', () => {
    expect(at(run(add('old', ['A-10.pdf', 'A-2.pdf']), add('old', ['A-1.pdf'])), 'old')).toEqual(['A-1.pdf', 'A-2.pdf', 'A-10.pdf']);
  });

  it('is called by the folder only while it is that folder', () => {
    const one = run(add('old', ['1.pdf'], '旧図面'));
    const only = one.old.files[0]!.id;
    expect(one.old.folder).toBe('旧図面');
    expect(stacksReducer(one, add('old', ['2.pdf'])).old.folder).toBeNull();
    expect(stacksReducer(one, { type: 'remove', id: only }).old.folder).toBeNull();
  });

  it('can start once all are read and each pile has one that opened', () => {
    id = 0;
    let stacks = run(add('old', ['1.pdf']), add('new', ['1.pdf', '2.pdf']), opened(1), opened(2));
    expect(canStart(stacks)).toBe(false);
    stacks = stacksReducer(stacks, { type: 'failed', id: 3, reason: 'encrypted', swappedAfter: after });
    expect(canStart(stacks)).toBe(true);
    expect(canStart(stacksReducer(stacks, { type: 'remove', id: 2 }))).toBe(false);
  });

  it('turns two folders round once the dates in them say so', () => {
    id = 0;
    const both = run(add('old', ['a.pdf'], 'x'), add('new', ['b.pdf'], 'y'), { type: 'undecided' }, opened(1, '2026-02-01T00:00:00Z'));
    expect(at(both, 'old')).toEqual(['a.pdf']);
    const known = stacksReducer(both, opened(2, '2026-01-01T00:00:00Z'));
    expect([at(known, 'old'), at(known, 'new'), known.undecided]).toEqual([['b.pdf'], ['a.pdf'], undefined]);
  });
});
