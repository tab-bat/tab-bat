import { describe, expect, it } from 'vitest';
import { commandKeys } from './command-keys';

describe('the keys of the commands', () => {
  it('names each command’s key, an empty one where none is set', () => {
    expect(
      commandKeys([
        { name: 'quick-list', shortcut: 'Alt+Shift+F' },
        { name: 'new-tab-other' },
        { shortcut: 'Ctrl+Q' },
        { name: '__proto__', shortcut: 'X' },
      ]),
    ).toEqual({ 'quick-list': 'Alt+Shift+F', 'new-tab-other': '' });
  });
});
