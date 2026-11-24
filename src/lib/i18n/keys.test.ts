import { describe, expect, it } from 'vitest';
import { macKeyNames, withMacKeys } from './keys';
import { detectMac } from '../platform';

describe('Mac key names', () => {
  it('replaces Ctrl, Alt and Shift in texts', () => {
    expect(macKeyNames('Undo (Ctrl+Z)')).toBe('Undo (⌘Z)');
    expect(macKeyNames('Rückgängig (Strg+Z)')).toBe('Rückgängig (⌘Z)');
    expect(macKeyNames('Previous match (Shift+Enter)')).toBe('Previous match (⇧Enter)');
    expect(macKeyNames('Ctrl+click selects')).toBe('⌘-click selects');
    expect(macKeyNames('Strg+Klick wählt')).toBe('⌘-Klick wählt');
    expect(macKeyNames('with Ctrl or Shift several')).toBe('with ⌘ or ⇧ several');
    expect(macKeyNames('Alte Tabs, Alternativen')).toBe('Alte Tabs, Alternativen');
  });

  it('goes through objects, functions and help pieces', () => {
    const texts = withMacKeys({
      title: (label: string) => `Undo: ${label} (Ctrl+Z)`,
      help: [
        { kbd: 'Ctrl' },
        '+',
        { kbd: 'C' },
        ' copies, ',
        { b: 'Shift' },
        ' + more',
        { kbd: 'Alt' },
        '+arrows',
      ],
      count: 3,
    });
    expect(texts.title('Move')).toBe('Undo: Move (⌘Z)');
    expect(texts.help).toEqual([
      { kbd: '⌘' },
      { kbd: 'C' },
      ' copies, ',
      { b: '⇧' },
      ' + more',
      { kbd: '⌥' },
      '-arrows',
    ]);
    expect(texts.count).toBe(3);
  });

  it('recognizes the Mac', () => {
    expect(detectMac({ platform: 'MacIntel' })).toBe(true);
    expect(detectMac({ userAgentData: { platform: 'macOS' } })).toBe(true);
    expect(detectMac({ platform: 'Win32' })).toBe(false);
    expect(detectMac({ platform: 'Linux x86_64' })).toBe(false);
    expect(detectMac(undefined)).toBe(false);
  });
});
