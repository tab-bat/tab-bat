import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from './i18n';
import { browserShortcuts, shortcutKeys, shortcuts } from './shortcuts';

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

describe('keys as the browser writes them', () => {
  const { ctrl, shift, home } = t.shortcuts.keys;

  it('none set is no keys', () => {
    expect(shortcutKeys(undefined, false)).toEqual([]);
    expect(shortcutKeys('', false)).toEqual([]);
    expect(shortcutKeys('  ', true)).toEqual([]);
  });

  it('Chrome and Firefox on Windows and Linux: names joined by a plus', () => {
    expect(shortcutKeys('Alt+Shift+F', false)).toEqual(['Alt', shift, 'F']);
    expect(shortcutKeys('Ctrl+Shift+Home', false)).toEqual([ctrl, shift, home]);
    expect(shortcutKeys('Alt+Up', false)).toEqual(['Alt', '↑']);
    expect(shortcutKeys('Ctrl+Comma', false)).toEqual([ctrl, ',']);
  });

  it('a German Chrome: its key names become the ones of the interface', () => {
    expect(shortcutKeys('Alt+Umschalttaste+Q', false)).toEqual(['Alt', shift, 'Q']);
    expect(shortcutKeys('Strg+Umschalttaste+Y', false)).toEqual([ctrl, shift, 'Y']);
  });

  it('Chrome on a Mac: symbols written together', () => {
    expect(shortcutKeys('⇧⌥F', true)).toEqual(['⇧', '⌥', 'F']);
    expect(shortcutKeys('⌘⇧F10', true)).toEqual(['⌘', '⇧', 'F10']);
  });

  it('Firefox on a Mac: Alt is ⌥, MacCtrl the Control key', () => {
    expect(shortcutKeys('Alt+Shift+F', true)).toEqual(['⌥', shift, 'F']);
    expect(shortcutKeys('MacCtrl+Shift+F', true)).toEqual(['⌃', shift, 'F']);
  });

  it('a key it does not know stays as written', () => {
    expect(shortcutKeys('Ctrl+MediaPlayPause', false)).toEqual([ctrl, 'MediaPlayPause']);
    // Names every object inherits are no key names.
    expect(shortcutKeys('Alt+constructor', false)).toEqual(['Alt', 'constructor']);
  });
});

describe('shortcuts anywhere in the browser', () => {
  const texts = t.shortcuts.commands;
  const { ctrl, shift } = t.shortcuts.keys;

  it('shows what is set, "not set" as no keys, in the order of the texts', () => {
    const list = browserShortcuts(
      [
        { name: 'new-tab-other', shortcut: '', description: 'New tab' },
        { name: 'quick-list', shortcut: 'Alt+Shift+F' },
        { name: 'open-tree', shortcut: 'Ctrl+Shift+Y' },
      ],
      false,
    );
    expect(list).toEqual([
      { name: 'open-tree', keys: [ctrl, shift, 'Y'], action: texts['open-tree'] },
      { name: 'quick-list', keys: ['Alt', shift, 'F'], action: texts['quick-list'] },
      { name: 'new-tab-other', keys: [], action: texts['new-tab-other'] },
    ]);
  });

  it('names the side panel in Chrome and the sidebar in Firefox', () => {
    const command = [{ name: 'side-panel', shortcut: 'Alt+Shift+S' }];
    expect(browserShortcuts(command, false, false)[0]!.action).toBe(texts['side-panel']);
    expect(browserShortcuts(command, false, true)[0]!.action).toBe(t.shortcuts.sidebarCommand);
    expect(t.shortcuts.sidebarCommand).not.toMatch(/side panel/i);
  });

  it('every command of the manifest has a text', () => {
    const config = readFileSync('wxt.config.ts', 'utf8');
    const section = config.slice(config.indexOf('commands: {'));
    const names = [...section.matchAll(/^ {6}'([a-z-]+)': /gm)].map(([, name]) => name!);
    expect(names.length).toBeGreaterThan(5);
    expect(names.toSorted()).toEqual(Object.keys(texts).toSorted());
  });

  it("the browser's own command shows only with a key, with its description or a name of ours", () => {
    expect(browserShortcuts([{ name: '_execute_action', shortcut: '' }], false)).toEqual([]);
    expect(browserShortcuts([{ name: '_execute_action', shortcut: 'Alt+T' }], false)).toEqual([
      { name: '_execute_action', keys: ['Alt', 'T'], action: t.shortcuts.toolbarButton },
    ]);
    expect(
      browserShortcuts([{ name: 'other', shortcut: 'Alt+T', description: ' Something ' }], false),
    ).toEqual([{ name: 'other', keys: ['Alt', 'T'], action: 'Something' }]);
    expect(browserShortcuts([{ shortcut: 'Alt+T' }, { name: 'toString' }], false)).toEqual([
      { name: '', keys: ['Alt', 'T'], action: t.shortcuts.toolbarButton },
    ]);
  });
});
