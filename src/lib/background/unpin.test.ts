import { describe, expect, it } from 'vitest';
import type { BrowserTab } from '../tree/sync';
import { holdsUnpin, unpinApplies } from './unpin';

const tab = (pinned: boolean) =>
  ({ id: 10, windowId: 1, url: 'https://a.example/', pinned }) as BrowserTab;

describe('holdsUnpin', () => {
  it('holds an unpin of a pinned entry where the browser unpins before a close', () => {
    expect(holdsUnpin({ pinned: false }, { pinned: true }, true)).toBe(true);
  });

  it('a pin, another change, an entry not pinned or none count at once', () => {
    expect(holdsUnpin({ pinned: true }, { pinned: false }, true)).toBe(false);
    expect(holdsUnpin({}, { pinned: true }, true)).toBe(false);
    expect(holdsUnpin({ pinned: false }, { pinned: false }, true)).toBe(false);
    expect(holdsUnpin({ pinned: false }, undefined, true)).toBe(false);
  });

  it('Firefox does not unpin before a close: its unpin counts at once', () => {
    expect(holdsUnpin({ pinned: false }, { pinned: true }, false)).toBe(false);
  });
});

describe('unpinApplies', () => {
  it('counts for the same entry, its tab still open and unpinned', () => {
    expect(unpinApplies(tab(false), { heldFor: 'n', linked: 'n' })).toBe(true);
  });

  it('a tab gone (closed or replaced) keeps the pin', () => {
    expect(unpinApplies(undefined, { heldFor: 'n', linked: 'n' })).toBe(false);
  });

  it('a tab pinned again keeps the pin', () => {
    expect(unpinApplies(tab(true), { heldFor: 'n', linked: 'n' })).toBe(false);
  });

  it('an entry deleted, or the tab now linked to another entry: nothing changes', () => {
    expect(unpinApplies(tab(false), { heldFor: 'n', linked: undefined })).toBe(false);
    expect(unpinApplies(tab(false), { heldFor: 'n', linked: 'other' })).toBe(false);
  });
});
