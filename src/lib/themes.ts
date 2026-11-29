/**
 * Colour themes: presets on top of the light and dark colours in app.css, and colours the
 * user changed on top of a preset. Everything else (hover, borders, lines, the tint of
 * the selection) is mixed from these few colours in app.css, so it follows along.
 */

import { t } from '@/lib/i18n';

/** The colours one can change, with their CSS variable. */
export const THEME_COLORS = [
  { key: 'bg', variable: '--bg' },
  { key: 'text', variable: '--text' },
  { key: 'saved', variable: '--text-saved' },
  { key: 'open', variable: '--open' },
  { key: 'accent', variable: '--accent' },
  { key: 'named', variable: '--named-window' },
  { key: 'note', variable: '--note' },
  { key: 'notice', variable: '--notice-bg' },
] as const;

export type ThemeColor = (typeof THEME_COLORS)[number]['key'];
export type ThemeColors = Partial<Record<ThemeColor, string>>;

export interface ThemePreset {
  id: string;
  /** Light or dark: the colours from app.css the preset starts from. */
  base: 'light' | 'dark';
  colors: Record<ThemeColor, string>;
  /**
   * Colours one cannot change but that must suit the preset: red for what deletes,
   * the star of favourites. Without them, those of light or dark in app.css.
   */
  fixed?: { danger?: string; favorite?: string };
}

export const THEME_PRESETS = [
  // The same colours as in app.css (a test checks that).
  {
    id: 'light',
    base: 'light',
    colors: {
      bg: '#fafafa',
      text: '#1c1c1f',
      saved: '#5b5b63',
      open: '#16884a',
      accent: '#2563eb',
      named: '#3d5ae6',
      note: '#7a5b00',
      notice: '#fff4d6',
    },
  },
  {
    id: 'dark',
    base: 'dark',
    colors: {
      bg: '#0a0a0a',
      text: '#e6e6ea',
      saved: '#b0b0b8',
      open: '#4cc38a',
      accent: '#60a5fa',
      named: '#8ab4f8',
      note: '#e3c46b',
      notice: '#4a3f1f',
    },
  },
  {
    id: 'contrast-light',
    base: 'light',
    colors: {
      bg: '#ffffff',
      text: '#000000',
      saved: '#474747',
      open: '#00692c',
      accent: '#0047c2',
      named: '#0036a3',
      note: '#5c3f00',
      notice: '#ffe9a8',
    },
    fixed: { favorite: '#6e4a00' },
  },
  {
    id: 'contrast-dark',
    base: 'dark',
    colors: {
      bg: '#000000',
      text: '#ffffff',
      saved: '#cfcfcf',
      open: '#5ee39a',
      accent: '#70b5ff',
      named: '#a3c6ff',
      note: '#ffd966',
      notice: '#4d3d00',
    },
  },
  {
    id: 'sepia',
    base: 'light',
    colors: {
      bg: '#f5efe3',
      text: '#3b3428',
      saved: '#625844',
      open: '#5a8a3a',
      accent: '#9a5f1f',
      named: '#8a5426',
      note: '#7d5200',
      notice: '#ecdcb4',
    },
    fixed: { danger: '#9b1c1c', favorite: '#6e4a00' },
  },
  {
    id: 'slate',
    base: 'dark',
    colors: {
      bg: '#2b303b',
      text: '#e5e9f0',
      saved: '#b4bccb',
      open: '#a3be8c',
      accent: '#88c0d0',
      named: '#81a1c1',
      note: '#ebcb8b',
      notice: '#4c4836',
    },
    fixed: { danger: '#ff9a9a' },
  },
  {
    id: 'black',
    base: 'dark',
    colors: {
      bg: '#000000',
      text: '#d4d4d9',
      saved: '#8e8e96',
      open: '#3fae77',
      accent: '#5b8def',
      named: '#7ea4f0',
      note: '#c9a94f',
      notice: '#3a3218',
    },
  },
] as const satisfies readonly ThemePreset[];

export type ThemePresetId = (typeof THEME_PRESETS)[number]['id'];

/** A preset, or `system`: light or dark (with their changed colours) as the system says. */
export type Theme = 'system' | ThemePresetId;

/** Colours the user changed, per preset. */
export type CustomColors = Partial<Record<ThemePresetId, ThemeColors>>;

/**
 * The presets the settings show at once, in the order shown: light and its high contrast
 * side by side, below them dark and its high contrast. The others are folded under
 * "More colors".
 */
const MAIN_PRESET_IDS: readonly string[] = ['light', 'contrast-light', 'dark', 'contrast-dark'];

export const isMainPreset = (preset: ThemePreset): boolean => MAIN_PRESET_IDS.includes(preset.id);

/** The presets shown at once, in the order of `MAIN_PRESET_IDS`. */
export const MAIN_PRESETS: readonly ThemePreset[] = THEME_PRESETS.filter(isMainPreset).sort(
  (a, b) => MAIN_PRESET_IDS.indexOf(a.id) - MAIN_PRESET_IDS.indexOf(b.id),
);

/**
 * Whether "More colors" starts open: the theme in use is one of the folded presets, or
 * colours were changed, so that the choice in effect is never hidden.
 */
export function moreColorsInUse(theme: string, custom: CustomColors): boolean {
  const changed = Object.values(custom).some(
    (colors) => colors !== undefined && Object.keys(colors).length > 0,
  );
  const preset = presetOf(theme);
  return changed || (preset !== undefined && !isMainPreset(preset));
}

/** The name of a colour, in the interface language. */
export function colorLabel(key: ThemeColor): string {
  const texts = t.options;
  const labels: Record<ThemeColor, string> = {
    bg: texts.colorBg,
    text: texts.colorText,
    saved: texts.colorSaved,
    open: texts.colorOpen,
    accent: texts.colorAccent,
    named: texts.colorNamed,
    note: texts.colorNote,
    notice: texts.colorNotice,
  };
  return labels[key];
}

/** The name of a preset, in the interface language; an unknown id stays as it is. */
export function presetLabel(id: string): string {
  const texts = t.options;
  const labels: Record<ThemePresetId, string> = {
    light: texts.presetLight,
    dark: texts.presetDark,
    'contrast-light': texts.presetContrastLight,
    'contrast-dark': texts.presetContrastDark,
    sepia: texts.presetSepia,
    slate: texts.presetSlate,
    black: texts.presetBlack,
  };
  return labels[id as ThemePresetId] ?? id;
}

const HEX = /^#[0-9a-f]{6}$/i;

export function presetOf(id: string): ThemePreset | undefined {
  return THEME_PRESETS.find((preset) => preset.id === id);
}

/** The preset a theme stands for right now; `system` becomes light or dark. */
export function activePreset(theme: string, systemDark: boolean): ThemePreset {
  if (theme === 'system' || !presetOf(theme)) return presetOf(systemDark ? 'dark' : 'light')!;
  return presetOf(theme)!;
}

/**
 * What a page needs to show a theme: light or dark as the base, and the CSS variables
 * that differ from it. Invalid colours are left out.
 */
export function resolveTheme(
  theme: string,
  custom: CustomColors,
  systemDark: boolean,
): { base: 'light' | 'dark'; variables: Record<string, string> } {
  const preset = activePreset(theme, systemDark);
  const colors = colorsOf(preset, custom);
  const variables: Record<string, string> = {};
  for (const { key, variable } of THEME_COLORS) {
    const color = colors[key];
    if (color && HEX.test(color)) variables[variable] = color.toLowerCase();
  }
  const fixed: { danger?: string; favorite?: string } =
    ('fixed' in preset ? preset.fixed : undefined) ?? {};
  if (fixed.danger) variables['--danger'] = fixed.danger;
  if (fixed.favorite) variables['--favorite'] = fixed.favorite;
  return { base: preset.base, variables };
}

/** A preset's colours with the user's changes. */
export function colorsOf(preset: ThemePreset, custom: CustomColors): Record<ThemeColor, string> {
  const colors = { ...preset.colors };
  for (const [key, color] of Object.entries(custom[preset.id as ThemePresetId] ?? {})) {
    // Only valid colours; anything else (an old or broken value) keeps the preset's.
    if (Object.hasOwn(colors, key) && HEX.test(color)) {
      colors[key as ThemeColor] = color.toLowerCase();
    }
  }
  return colors;
}

/**
 * Changes one colour of a preset. A colour back at the preset's own value is no longer a
 * change; a preset without changes disappears from the list.
 */
export function withColor(
  custom: CustomColors,
  preset: ThemePreset,
  key: ThemeColor,
  color: string,
): CustomColors {
  const id = preset.id as ThemePresetId;
  const changed: ThemeColors = { ...custom[id] };
  if (color.toLowerCase() === preset.colors[key].toLowerCase()) delete changed[key];
  else changed[key] = color.toLowerCase();
  const next: CustomColors = { ...custom };
  if (Object.keys(changed).length === 0) delete next[id];
  else next[id] = changed;
  return next;
}

/** A colour as `#rrggbb` for a colour field, or undefined. */
export function toHex(color: string): string | undefined {
  const value = color.trim().toLowerCase();
  if (HEX.test(value)) return value;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
  if (rgb) {
    return `#${rgb
      .slice(1, 4)
      .map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return undefined;
}
