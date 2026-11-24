import { describe, expect, it } from 'vitest';
import { isListId } from '../tree/types';
import { planImportLists, type ImportListInput } from './import-lists';

const base: ImportListInput = {
  used: ['main', 'work', 'secret'],
  sealed: new Set(['secret']),
  privateHere: new Set(['secret']),
  known: new Set(['main', 'work', 'secret']),
  parked: new Set(),
  target: undefined,
  fallback: 'main',
};

describe('where imported entries go', () => {
  it('a private list goes into itself, whatever the target', () => {
    for (const target of [undefined, 'keep', 'work', 'main', 'gone']) {
      expect(planImportLists({ ...base, target }).into.get('secret')).toBe('secret');
    }
  });

  it('a list private here, in the clear in the file (from before): into itself or nowhere', () => {
    const clear = { ...base, sealed: new Set<string>() };
    for (const target of [undefined, 'keep', 'work']) {
      expect(planImportLists({ ...clear, target }).into.get('secret')).toBe('secret');
      const away = planImportLists({ ...clear, parked: new Set(['secret']), target });
      expect(away.into.get('secret')).toBeNull();
    }
  });

  it('a private list not loaded here: its entries stay out', () => {
    const plan = planImportLists({ ...base, parked: new Set(['secret']), target: 'keep' });
    expect(plan.into.get('secret')).toBeNull();
    expect(plan.create).toEqual([]);
  });

  it('a private list missing here is made again, never mapped elsewhere', () => {
    const plan = planImportLists({ ...base, known: new Set(['main']), target: 'main' });
    expect(plan.create).toEqual([{ id: 'secret', from: 'secret' }]);
    expect(plan.into.get('secret')).toBe('secret');
    expect(plan.into.get('work')).toBe('main');
  });

  it('keep: each into its own; missing lists made, lists not loaded here to the fallback', () => {
    const plan = planImportLists({
      ...base,
      known: new Set(['main', 'secret', 'other']),
      parked: new Set(['other']),
      used: ['main', 'work', 'other'],
      target: 'keep',
    });
    expect([...plan.into]).toEqual([
      ['main', 'main'],
      ['work', 'work'],
      ['other', 'main'],
    ]);
    expect(plan.create).toEqual([{ id: 'work', from: 'work' }]);
  });

  it('a chosen list takes the normal entries; no target: where new windows go', () => {
    expect(planImportLists({ ...base, target: 'work' }).into.get('main')).toBe('work');
    expect(planImportLists(base).into.get('work')).toBe('main');
    // A chosen list that is not here counts as no choice.
    expect(planImportLists({ ...base, target: 'nope' }).into.get('work')).toBe('main');
  });
});

describe('list ids of an imported file', () => {
  const bad = ['private', 'root', '..', 'other/x/..', 'x'.repeat(65), '__proto__'];

  it('keep: a list whose id cannot be taken comes in as a new list with a new id', () => {
    let n = 0;
    const plan = planImportLists({
      ...base,
      used: ['main', ...bad],
      sealed: new Set(),
      target: 'keep',
      newId: () => `new-${++n}`,
    });
    expect(plan.create).toEqual(bad.map((from, i) => ({ id: `new-${i + 1}`, from })));
    for (const [i, source] of bad.entries()) expect(plan.into.get(source)).toBe(`new-${i + 1}`);
    expect(plan.into.get('main')).toBe('main');
  });

  it('new ids by default are list ids', () => {
    const plan = planImportLists({ ...base, used: bad, sealed: new Set(), target: 'keep' });
    expect(plan.create).toHaveLength(bad.length);
    for (const { id } of plan.create) expect(isListId(id)).toBe(true);
  });

  it('a sealed list with such an id: also a new id, never the private windows', () => {
    const plan = planImportLists({
      ...base,
      used: ['private'],
      sealed: new Set(['private']),
      known: new Set(['main']),
      target: undefined,
      newId: () => 'fresh',
    });
    expect(plan.create).toEqual([{ id: 'fresh', from: 'private' }]);
    expect(plan.into.get('private')).toBe('fresh');
  });

  it('without keep, such a list goes where the others go', () => {
    const plan = planImportLists({ ...base, used: bad, sealed: new Set(), target: 'work' });
    expect(plan.create).toEqual([]);
    for (const source of bad) expect(plan.into.get(source)).toBe('work');
  });
});
