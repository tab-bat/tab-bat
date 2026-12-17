import { describe, expect, it } from 'vitest';
import { MAX_PROFILE_NAME_LENGTH } from './limits';
import { isPortableKey } from './portable-settings';
import {
  cleanProfileName,
  colorOf,
  PROFILE_COLORS,
  PROFILE_DEFAULT,
  profileLetter,
  profileOf,
  sameLook,
  shownProfile,
  treeTitle,
} from './profile';
import { isResettableKey } from './settings';
import { THEME_PRESETS } from './themes';

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return Math.round(((x! + 0.05) / (y! + 0.05)) * 100) / 100;
};
/** `color-mix(in srgb, a p%, b)` as a hex colour. */
const mix = (a: string, p: number, b: string) =>
  `#${rgb(a)
    .map((c, i) => Math.round(c * p + rgb(b)[i]! * (1 - p)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;

/** Toolbars the icon sits on: Chrome and Firefox, light and dark. */
const TOOLBARS = ['#ffffff', '#f9f9fb', '#3c3c3c', '#2b2a33', '#202124'];

describe('the colors keep their contrast', () => {
  it('the name on the strip: 4.5:1 in light and dark', () => {
    const failing = PROFILE_COLORS.flatMap((color) =>
      (['light', 'dark'] as const)
        .map((base) => [`${color.id} ${base}`, contrast(color[base].on, color[base].fill)] as const)
        .filter(([, ratio]) => ratio < 4.5),
    );
    expect(failing).toEqual([]);
  });

  it('the strip against the background of every theme of its kind: 3:1', () => {
    const failing = THEME_PRESETS.flatMap((preset) => {
      const { bg, text } = preset.colors;
      // The window's background, and the toolbar's just below the strip.
      const grounds = [bg, mix(text, 0.05, bg)];
      return PROFILE_COLORS.flatMap((color) =>
        grounds
          .map((ground) => [
            `${color.id} on ${preset.id}`,
            contrast(color[preset.base].fill, ground),
          ])
          .filter(([, ratio]) => (ratio as number) < 3),
      );
    });
    expect(failing).toEqual([]);
  });

  it('the letter in the icon: 4.5:1; the mark against light and dark toolbars: 3:1', () => {
    const failing = PROFILE_COLORS.flatMap((color) => [
      ...(contrast(color.icon.on, color.icon.fill) < 4.5 ? [`${color.id} letter`] : []),
      ...TOOLBARS.filter((toolbar) => contrast(color.icon.fill, toolbar) < 3).map(
        (toolbar) => `${color.id} on ${toolbar}`,
      ),
    ]);
    expect(failing).toEqual([]);
  });

  it('every color has its own id', () => {
    expect(new Set(PROFILE_COLORS.map((c) => c.id)).size).toBe(PROFILE_COLORS.length);
  });
});

describe('profileOf', () => {
  it('takes a stored setting as it is', () => {
    expect(profileOf({ show: true, name: 'Work', color: 'green' })).toEqual({
      show: true,
      name: 'Work',
      color: 'green',
    });
  });

  it('falls back field by field: a damaged color keeps the name', () => {
    expect(profileOf({ show: true, name: 'Work', color: 'chartreuse' })).toEqual({
      show: true,
      name: 'Work',
      color: 'blue',
    });
    expect(profileOf({ show: 'yes', name: 5, color: 'red' })).toEqual({
      show: false,
      name: '',
      color: 'red',
    });
  });

  it('takes nothing from what is not a setting', () => {
    for (const stored of [undefined, null, 'Work', 5, [], ['Work']]) {
      expect(profileOf(stored), String(stored)).toEqual(PROFILE_DEFAULT);
    }
  });

  it('only true switches it on', () => {
    for (const show of [1, 'true', {}, null]) {
      expect(profileOf({ show, name: 'Work' }).show, String(show)).toBe(false);
    }
  });

  it('cuts a long name and a name with line breaks', () => {
    const long = profileOf({ show: true, name: 'x'.repeat(10_000) });
    expect(long.name).toHaveLength(MAX_PROFILE_NAME_LENGTH);
    expect(profileOf({ name: 'Work\nand\tmore\u0007' }).name).toBe('Work and more');
  });

  it('does not take a color from the prototype', () => {
    expect(profileOf({ color: 'toString' }).color).toBe('blue');
    expect(profileOf(JSON.parse('{"__proto__": {"color": "red"}}')).color).toBe('blue');
  });
});

describe('cleanProfileName', () => {
  it('trims and runs spaces together', () => {
    expect(cleanProfileName('  Work   at  home ')).toBe('Work at home');
  });

  it('never cuts a character in half', () => {
    const name = cleanProfileName(`x${'😀'.repeat(MAX_PROFILE_NAME_LENGTH)}`);
    // As long as the name field lets one be, which counts an emoji as two.
    expect(name).toBe(`x${'😀'.repeat(MAX_PROFILE_NAME_LENGTH / 2 - 1)}`);
  });
});

describe('profileLetter', () => {
  it('is the first character as a capital', () => {
    expect(profileLetter('work')).toBe('W');
    expect(profileLetter('  ärger')).toBe('Ä');
    // A capital of two letters keeps the letter as typed.
    expect(profileLetter('ßeta')).toBe('ß');
    expect(profileLetter('ﬁsh')).toBe('ﬁ');
  });

  it('keeps a character of several code points whole', () => {
    expect(profileLetter('école')).toBe('É');
    expect(profileLetter('👩‍💻 Code')).toBe('👩‍💻');
  });

  it('is empty without a name', () => {
    expect(profileLetter('   ')).toBe('');
  });
});

describe('shownProfile', () => {
  it('is nothing while switched off, whatever is stored', () => {
    expect(shownProfile({ show: false, name: 'Work', color: 'red' })).toBeUndefined();
  });

  it('is nothing without a name: the color alone would be the only sign', () => {
    expect(shownProfile({ show: true, name: '', color: 'red' })).toBeUndefined();
    expect(shownProfile({ show: true, name: '  \n ', color: 'red' })).toBeUndefined();
  });

  it('gives the name, its letter and the color', () => {
    expect(shownProfile({ show: true, name: 'work', color: 'red' })).toEqual({
      name: 'work',
      letter: 'W',
      color: colorOf('red'),
    });
  });
});

describe('treeTitle', () => {
  it('is as before without a profile', () => {
    expect(treeTitle('1.5.0', undefined)).toBe('Tab-Bat 1.5.0');
  });

  it('names the profile between Tab-Bat and the version', () => {
    const work = shownProfile({ show: true, name: 'Work', color: 'blue' });
    expect(treeTitle('1.5.0', work)).toBe('Tab-Bat · Work · 1.5.0');
  });
});

describe('sameLook', () => {
  const work = shownProfile({ show: true, name: 'Work', color: 'blue' });
  it('compares name, letter and color', () => {
    expect(sameLook(undefined, undefined)).toBe(true);
    expect(sameLook(work, undefined)).toBe(false);
    expect(sameLook(undefined, work)).toBe(false);
    expect(sameLook(work, shownProfile({ show: true, name: 'Work', color: 'blue' }))).toBe(true);
    expect(sameLook(work, shownProfile({ show: true, name: 'Work', color: 'red' }))).toBe(false);
    expect(sameLook(work, shownProfile({ show: true, name: 'Wörk', color: 'blue' }))).toBe(false);
  });
});

describe('a setting of this profile only', () => {
  it('does not travel and is not reset with the settings that do', () => {
    expect(isPortableKey('profile')).toBe(false);
    expect(isResettableKey('profile')).toBe(false);
  });
});

it('colorOf gives the first color for an id it does not know', () => {
  expect(colorOf('nope' as never)).toBe(PROFILE_COLORS[0]);
});
