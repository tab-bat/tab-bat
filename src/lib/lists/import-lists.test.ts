import { describe, expect, it } from 'vitest';
import { planImportLists, type ImportListInput } from './import-lists';

const base: ImportListInput = {
  used: ['main', 'work', 'secret'],
  sealed: new Set(['secret']),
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

  it('a private list not loaded here: its entries stay out', () => {
    const plan = planImportLists({ ...base, parked: new Set(['secret']), target: 'keep' });
    expect(plan.into.get('secret')).toBeNull();
    expect(plan.create).toEqual([]);
  });

  it('a private list missing here is made again, never mapped elsewhere', () => {
    const plan = planImportLists({ ...base, known: new Set(['main']), target: 'main' });
    expect(plan.create).toEqual(['secret']);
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
    expect(plan.create).toEqual(['work']);
  });

  it('a chosen list takes the normal entries; no target: where new windows go', () => {
    expect(planImportLists({ ...base, target: 'work' }).into.get('main')).toBe('work');
    expect(planImportLists(base).into.get('work')).toBe('main');
    // A chosen list that is not here counts as no choice.
    expect(planImportLists({ ...base, target: 'nope' }).into.get('work')).toBe('main');
  });
});
