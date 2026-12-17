import { describe, expect, it } from 'vitest';
import type { ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST } from '../tree/types';
import { listsAtStart, lostLists } from './lists-at-start';

const [A, B] = [listId('a'), listId('b')];
const list = (id: typeof A, more: Partial<ListInfo> = {}): ListInfo => ({
  id,
  name: id,
  updatedAt: 1,
  ...more,
});
const here = () => true;
const nowhere = () => false;
const never = () => false;

describe('the lists at a start', () => {
  it('are those of the settings before there is a copy', () => {
    expect(listsAtStart([list(A)], undefined, here, never)).toEqual([list(A)]);
  });

  it('a list only the copy has comes back if anything of it is here', () => {
    expect(listsAtStart([list(A)], [list(A), list(B)], here, never)).toEqual([list(A), list(B)]);
    expect(listsAtStart([list(A)], [list(A), list(B)], nowhere, never)).toEqual([list(A)]);
  });

  it('a list only the settings have stays', () => {
    expect(listsAtStart([list(A), list(B)], [list(A)], nowhere, never)).toEqual([list(A), list(B)]);
  });

  it('a list only the settings have is none once it was deleted here', () => {
    const deleted = (id: unknown) => id === B;
    expect(listsAtStart([list(A), list(B)], [list(A)], nowhere, deleted)).toEqual([list(A)]);
    // In the copy again, it was put back after its deletion.
    const both = [list(A), list(B)];
    expect(listsAtStart(both, both, nowhere, deleted)).toEqual(both);
    expect(listsAtStart([list(B)], [], nowhere, deleted)).toEqual([list(B)]);
  });

  it('the newer description counts, and as new as each other the private one', () => {
    const newer = list(A, { name: 'new', updatedAt: 2 });
    expect(listsAtStart([list(A)], [newer], here, never)).toEqual([newer]);
    expect(listsAtStart([newer], [list(A)], here, never)).toEqual([newer]);
    const hidden = list(A, { private: true });
    expect(listsAtStart([list(A)], [hidden], here, never)).toEqual([hidden]);
    expect(listsAtStart([hidden], [list(A)], here, never)).toEqual([hidden]);
    // Made public later, on purpose: newer.
    const open = list(A, { updatedAt: 2 });
    expect(listsAtStart([open], [hidden], here, never)).toEqual([open]);
  });

  it('the first list that empty settings show is none once it got an id of its own', () => {
    const first = list(MAIN_LIST);
    const only = (id: unknown) => id === A;
    expect(listsAtStart([first], [list(A)], only, never)).toEqual([list(A)]);
    // With entries of its own, or nothing else: it stays.
    expect(listsAtStart([first], [list(A)], here, never)).toEqual([first, list(A)]);
    expect(listsAtStart([first], [list(A)], nowhere, never)).toEqual([first]);
    expect(listsAtStart([first], [first], nowhere, never)).toEqual([first]);
  });
});

it('lists with entries that nothing describes, never the private windows or the first list', () => {
  expect(lostLists([A, B, MAIN_LIST, PRIVATE_LIST], [A])).toEqual([B]);
});
