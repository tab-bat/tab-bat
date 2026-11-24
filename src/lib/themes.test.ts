import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { setLocale } from '@/lib/i18n';
import {
  activePreset,
  colorLabel,
  presetLabel,
  presetOf,
  resolveTheme,
  THEME_COLORS,
  THEME_PRESETS,
  toHex,
  withColor,
} from './themes';

describe('colour themes', () => {
  beforeAll(() => setLocale('en'));

  it('uses light or dark for "like the system"', () => {
    expect(activePreset('system', true).id).toBe('dark');
    expect(activePreset('system', false).id).toBe('light');
    expect(activePreset('sepia', true).id).toBe('sepia');
    // An unknown preset (from a newer or older version) falls back to the system.
    expect(activePreset('gone', false).id).toBe('light');
  });

  it('puts the user’s colours on top of the preset and drops invalid ones', () => {
    const { base, variables } = resolveTheme(
      'slate',
      { slate: { bg: '#123456', text: 'red' }, light: { bg: '#ffffff' } },
      false,
    );
    expect(base).toBe('dark');
    expect(variables['--bg']).toBe('#123456');
    expect(variables['--text']).toBe(presetOf('slate')!.colors.text);
  });

  it('forgets a colour set back to the preset’s own value', () => {
    const light = presetOf('light')!;
    const changed = withColor({}, light, 'accent', '#FF0000');
    expect(changed).toEqual({ light: { accent: '#ff0000' } });
    expect(withColor(changed, light, 'accent', light.colors.accent)).toEqual({});
  });

  it('gives every preset every colour', () => {
    for (const preset of THEME_PRESETS) {
      for (const { key } of THEME_COLORS) expect(preset.colors[key]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('matches the light and dark colours in app.css', () => {
    const css = readFileSync('src/entrypoints/tree/app.css', 'utf8');
    const block = (selector: string) => css.slice(css.indexOf(selector)).split('}')[0]!;
    const value = (text: string, variable: string) =>
      new RegExp(`${variable}: (#[0-9a-f]{6});`).exec(text)?.[1];
    for (const [id, selector] of [
      ['light', ':root {\n  color-scheme: light'],
      ['dark', ":root[data-theme='dark']"],
    ] as const) {
      const text = block(selector);
      for (const { key, variable } of THEME_COLORS) {
        expect(value(text, variable), `${id} ${variable}`).toBe(presetOf(id)!.colors[key]);
      }
    }
  });

  it('names every colour and preset', () => {
    expect(colorLabel('bg')).toBe('Background');
    expect(presetLabel('contrast-dark')).toBe('High contrast dark');
    for (const { key } of THEME_COLORS) expect(colorLabel(key)).toBeTruthy();
    for (const { id } of THEME_PRESETS) expect(presetLabel(id)).not.toBe(id);
  });

  it('reads colours for a colour field', () => {
    expect(toHex('#ABC')).toBe('#aabbcc');
    expect(toHex(' rgb(1, 2, 255) ')).toBe('#0102ff');
    expect(toHex('red')).toBeUndefined();
  });
});
