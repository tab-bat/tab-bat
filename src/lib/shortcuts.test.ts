import { describe, expect, it } from 'vitest';
import { t } from './i18n';
import { shortcuts } from './shortcuts';

describe('keyboard shortcuts of the tree', () => {
  for (const mac of [false, true]) {
    describe(mac ? 'on a Mac' : 'on Windows and Linux', () => {
      const list = shortcuts(mac);

      it('every action once, with a text and at least one key', () => {
        const actions = list.map((s) => s.action);
        expect(new Set(actions).size).toBe(actions.length);
        for (const shortcut of list) {
          expect(shortcut.action.trim()).not.toBe('');
          expect(shortcut.keys.length).toBeGreaterThan(0);
          for (const keys of shortcut.keys) {
            expect(keys.length).toBeGreaterThan(0);
            for (const key of keys) expect(key, shortcut.action).toBeTruthy();
          }
        }
      });

      it('no key combination does two things', () => {
        // In the search field, Enter goes through the hits: its own place, not the tree.
        const inTree = list.filter((s) => s.action !== t.shortcuts.hits);
        const seen = new Map<string, string>();
        for (const shortcut of inTree) {
          for (const keys of shortcut.keys) {
            const combo = [...keys].sort().join('+');
            expect(seen.get(combo), `${combo}: ${shortcut.action}`).toBeUndefined();
            seen.set(combo, shortcut.action);
          }
        }
      });
    });
  }

  it('a Mac has no Backspace shortcut of its own: ⌫ is Delete there', () => {
    const keys = (mac: boolean) => shortcuts(mac).flatMap((s) => s.keys.flat());
    expect(keys(true)).not.toContain(t.shortcuts.keys.backspace);
    expect(keys(true)).toContain('⌫');
    expect(keys(false)).toContain(t.shortcuts.keys.backspace);
  });
});
