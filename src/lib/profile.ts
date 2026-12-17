/**
 * This profile's name and color (optional, off by default): with several browser profiles,
 * the Tab-Bat windows of each look the same, and no browser tells an extension the profile's
 * name or color. So the user names the profile here. Shown, the name goes into the Tab-Bat
 * window's title, the color into a strip at the top of the Tab-Bat window and the side panel,
 * and the name's first letter in the color into a corner of the toolbar icon and the page's
 * icon. A setting of this profile only: not synced, not in settings files or backups.
 * Pure; the views and the background apply it.
 */
import { isRecord } from './guards';
import { MAX_PROFILE_NAME_LENGTH } from './limits';

/** A color and the text on it, both with at least 4.5:1 between them. */
export interface ColorPair {
  fill: string;
  on: string;
}

/**
 * The colors to choose from. Each has a pair for light themes (`light`) and dark themes
 * (`dark`), each 3:1 or more against the backgrounds of the themes of its kind, and one for
 * the icons (`icon`), 3:1 or more against light and dark toolbars alike: the icon cannot know
 * which the browser shows. `profile.test.ts` checks every pair.
 */
export const PROFILE_COLORS = [
  {
    id: 'blue',
    light: { fill: '#165bca', on: '#ffffff' },
    dark: { fill: '#8eb4f2', on: '#111111' },
    icon: { fill: '#4e8beb', on: '#000000' },
  },
  {
    id: 'green',
    light: { fill: '#187035', on: '#ffffff' },
    dark: { fill: '#2bcd61', on: '#111111' },
    icon: { fill: '#22a04c', on: '#000000' },
  },
  {
    id: 'red',
    light: { fill: '#bb251b', on: '#ffffff' },
    dark: { fill: '#f09d97', on: '#111111' },
    icon: { fill: '#e76056', on: '#000000' },
  },
  {
    id: 'orange',
    light: { fill: '#9a4c08', on: '#ffffff' },
    dark: { fill: '#f69f53', on: '#111111' },
    icon: { fill: '#db6d0c', on: '#000000' },
  },
  {
    id: 'purple',
    light: { fill: '#8d26d7', on: '#ffffff' },
    dark: { fill: '#cea1ee', on: '#111111' },
    icon: { fill: '#b36ce5', on: '#000000' },
  },
  {
    id: 'pink',
    light: { fill: '#b81a69', on: '#ffffff' },
    dark: { fill: '#f098c4', on: '#111111' },
    icon: { fill: '#e7559e', on: '#000000' },
  },
  {
    id: 'teal',
    light: { fill: '#0d6c71', on: '#ffffff' },
    dark: { fill: '#17c6cf', on: '#111111' },
    icon: { fill: '#129aa2', on: '#000000' },
  },
  {
    id: 'gray',
    light: { fill: '#5c616c', on: '#ffffff' },
    dark: { fill: '#afb3bb', on: '#111111' },
    icon: { fill: '#868c98', on: '#000000' },
  },
] as const satisfies readonly {
  id: string;
  light: ColorPair;
  dark: ColorPair;
  icon: ColorPair;
}[];

export type ProfileColor = (typeof PROFILE_COLORS)[number];
export type ProfileColorId = ProfileColor['id'];

/** The setting as stored. */
export interface ProfileSetting {
  /** Whether the name and color are shown; off, they stay stored. */
  show: boolean;
  name: string;
  color: ProfileColorId;
}

export const PROFILE_DEFAULT: ProfileSetting = { show: false, name: '', color: 'blue' };

const isColorId = (value: unknown): value is ProfileColorId =>
  PROFILE_COLORS.some((color) => color.id === value);

/** The color of an id; the first one for an id this version does not know. */
export const colorOf = (id: ProfileColorId): ProfileColor =>
  PROFILE_COLORS.find((color) => color.id === id) ?? PROFILE_COLORS[0];

const isControl = (char: string): boolean => {
  const code = char.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code < 0xa0);
};

/**
 * A name as it is shown: control characters (line breaks, tabs) as spaces, spaces run
 * together and trimmed, at most `MAX_PROFILE_NAME_LENGTH` long, never with half a character.
 * Counted as the name field counts (`maxlength`): an emoji is two.
 */
export function cleanProfileName(name: string): string {
  const one = Array.from(name, (char) => (isControl(char) ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  let cut = '';
  for (const char of one) {
    if (cut.length + char.length > MAX_PROFILE_NAME_LENGTH) break;
    cut += char;
  }
  return cut.trim();
}

/**
 * The stored setting, checked: written by this or another version, or by hand. What does
 * not fit falls back to its default, field by field, so that a damaged color keeps the name.
 */
export function profileOf(stored: unknown): ProfileSetting {
  if (!isRecord(stored)) return PROFILE_DEFAULT;
  return {
    show: stored.show === true,
    name: typeof stored.name === 'string' ? cleanProfileName(stored.name) : '',
    color: isColorId(stored.color) ? stored.color : PROFILE_DEFAULT.color,
  };
}

/** What is shown: the name, its first letter and the color. */
export interface ShownProfile {
  name: string;
  letter: string;
  color: ProfileColor;
}

const graphemes = (text: string): number =>
  Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)).length;

/**
 * The first letter of a name, as a capital: the first character as the reader sees it, an
 * accent or an emoji of several code points included.
 */
export function profileLetter(name: string): string {
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name.trim());
  for (const { segment } of segments) {
    // A capital that is more than one character ("ß" gives "SS") keeps the letter as typed.
    const capital = segment.toLocaleUpperCase();
    return graphemes(capital) === 1 ? capital : segment;
  }
  return '';
}

/**
 * What the views and the icon show, or undefined: nothing while it is switched off, and
 * nothing without a name, since the color alone would be the only sign.
 */
export function shownProfile(setting: ProfileSetting): ShownProfile | undefined {
  if (!setting.show) return undefined;
  const name = cleanProfileName(setting.name);
  if (!name) return undefined;
  return { name, letter: profileLetter(name), color: colorOf(setting.color) };
}

/** The Tab-Bat window's title: the version behind the name, the profile's name between. */
export function treeTitle(version: string, profile: ShownProfile | undefined): string {
  return profile ? `Tab-Bat · ${profile.name} · ${version}` : `Tab-Bat ${version}`;
}

/** Whether two shown profiles look the same (nothing to draw again). */
export function sameLook(a: ShownProfile | undefined, b: ShownProfile | undefined): boolean {
  if (!a || !b) return a === b;
  return a.name === b.name && a.letter === b.letter && a.color.id === b.color.id;
}
