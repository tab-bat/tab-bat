import { describe, expect, it } from 'vitest';
import { isListId, type ListId } from '../tree/types';
import { planImportLists, type ImportListInput } from './import-lists';
import { listId } from '../tree/test-tree';

const base: ImportListInput = {
  used: [listId('main'), listId('work'), listId('secret')],
  sealed: new Set([listId('secret')]),
  privateHere: new Set([listId('secret')]),
  known: new Set([listId('main'), listId('work'), listId('secret')]),
  parked: new Set(),
  target: undefined,
  fallback: listId('main'),
};

describe('where imported entries go', () => {
  it('a private list goes into itself, whatever the target', () => {
    for (const target of [undefined, 'keep' as const, ...['work', 'main', 'gone'].map(listId)]) {
      expect(planImportLists({ ...base, target }).into.get(listId('secret'))).toBe('secret');
    }
  });

  it('a list private here, in the clear in the file (from before): into itself or nowhere', () => {
    const clear = { ...base, sealed: new Set<ListId>() };
    for (const target of [undefined, 'keep' as const, listId('work')]) {
      expect(planImportLists({ ...clear, target }).into.get(listId('secret'))).toBe('secret');
      const away = planImportLists({ ...clear, parked: new Set([listId('secret')]), target });
      expect(away.into.get(listId('secret'))).toBeNull();
    }
  });

  it('a private list not loaded here: its entries stay out', () => {
    const plan = planImportLists({ ...base, parked: new Set([listId('secret')]), target: 'keep' });
    expect(plan.into.get(listId('secret'))).toBeNull();
    expect(plan.create).toEqual([]);
    // Private: not to be named.
    expect(plan.notActive).toEqual([]);
  });

  it('a private list missing here is made again, never mapped elsewhere', () => {
    const plan = planImportLists({
      ...base,
      known: new Set([listId('main')]),
      target: listId('main'),
    });
    expect(plan.create).toEqual([{ id: 'secret', from: 'secret' }]);
    expect(plan.into.get(listId('secret'))).toBe('secret');
    expect(plan.into.get(listId('work'))).toBe('main');
  });

  it('keep: each into its own; missing lists made, lists not active here left out and named', () => {
    const plan = planImportLists({
      ...base,
      known: new Set([listId('main'), listId('secret'), listId('other')]),
      parked: new Set([listId('other')]),
      used: [listId('main'), listId('work'), listId('other')],
      target: 'keep',
    });
    expect([...plan.into]).toEqual([
      ['main', 'main'],
      ['work', 'work'],
      ['other', null],
    ]);
    expect(plan.notActive).toEqual(['other']);
    expect(plan.create).toEqual([{ id: 'work', from: 'work' }]);
  });

  it('a chosen list takes the normal entries; no target: where new windows go', () => {
    expect(planImportLists({ ...base, target: listId('work') }).into.get(listId('main'))).toBe(
      'work',
    );
    expect(planImportLists(base).into.get(listId('work'))).toBe('main');
    // A chosen list that is not here counts as no choice.
    expect(planImportLists({ ...base, target: listId('nope') }).into.get(listId('work'))).toBe(
      'main',
    );
  });
});

describe('list ids of an imported file', () => {
  const bad = ['private', 'root', '..', 'other/x/..', 'x'.repeat(65), '__proto__'].map(listId);

  it('keep: a list whose id cannot be taken comes in as a new list with a new id', () => {
    let n = 0;
    const plan = planImportLists({
      ...base,
      used: [listId('main'), ...bad],
      sealed: new Set(),
      target: 'keep',
      newId: () => listId(`new-${++n}`),
    });
    expect(plan.create).toEqual(bad.map((from, i) => ({ id: `new-${i + 1}`, from })));
    for (const [i, source] of bad.entries()) expect(plan.into.get(source)).toBe(`new-${i + 1}`);
    expect(plan.into.get(listId('main'))).toBe('main');
  });

  it('new ids by default are list ids', () => {
    const plan = planImportLists({ ...base, used: bad, sealed: new Set(), target: 'keep' });
    expect(plan.create).toHaveLength(bad.length);
    for (const { id } of plan.create) expect(isListId(id)).toBe(true);
  });

  it('a sealed list with such an id: also a new id, never the private windows', () => {
    const plan = planImportLists({
      ...base,
      used: [listId('private')],
      sealed: new Set([listId('private')]),
      known: new Set([listId('main')]),
      target: undefined,
      newId: () => listId('fresh'),
    });
    expect(plan.create).toEqual([{ id: 'fresh', from: 'private' }]);
    expect(plan.into.get(listId('private'))).toBe('fresh');
  });

  it('without keep, such a list goes where the others go', () => {
    const plan = planImportLists({ ...base, used: bad, sealed: new Set(), target: listId('work') });
    expect(plan.create).toEqual([]);
    for (const source of bad) expect(plan.into.get(source)).toBe('work');
  });
});
