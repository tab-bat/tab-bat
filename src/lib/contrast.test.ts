import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveTheme, THEME_PRESETS } from './themes';
import { FAINTEST } from './tree/drop-place';

/**
 * Contrast in every theme: the pairs the interface really shows, with the colours
 * mixed as app.css mixes them. 4.5:1 for text, 3:1 for symbols and large bold text.
 */
const css = readFileSync('src/entrypoints/tree/app.css', 'utf8');
const block = (selector: string) => css.slice(css.indexOf(selector)).split('}')[0]!;
const BASE = {
  light: block(':root {\n  color-scheme: light'),
  dark: block(":root[data-theme='dark']"),
};
const variable = (text: string, name: string) =>
  new RegExp(`${name}: (#[0-9a-f]{6});`).exec(text)?.[1];

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
/** `color-mix(in srgb, a p%, b)`: per channel, in sRGB. */
const mix = (a: Rgb, p: number, b: Rgb): Rgb => a.map((c, i) => c * p + b[i]! * (1 - p)) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};

const COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];

function themeColors(id: string) {
  const preset = THEME_PRESETS.find((p) => p.id === id)!;
  const base = BASE[preset.base];
  const vars = resolveTheme(id, {}, preset.base === 'dark').variables;
  const get = (name: string) => rgb(vars[name] ?? variable(base, name)!);
  const bg = get('--bg');
  const text = get('--text');
  const accent = get('--accent');
  const on = (name: string) =>
    rgb(
      vars[`--on-color-${name}`] ??
        variable(base, `--on-color-${name}`) ??
        vars['--bg'] ??
        variable(base, '--bg')!,
    );
  return {
    bg,
    text,
    saved: get('--text-saved'),
    accent,
    accentText: mix(accent, ACCENT_TEXT, text),
    danger: get('--danger'),
    favorite: get('--favorite'),
    raised: mix(text, 0.05, bg),
    archive: mix(text, 0.06, bg),
    hover: mix(text, 0.09, bg),
    muted: mix(text, MUTED, bg),
    selected: mix(accent, 0.18, bg),
    open: mix(accent, 0.04, bg),
    selectedInOpen: mix(accent, 0.18, mix(accent, 0.04, bg)),
    ghostLine: mix(text, GHOST_LINE, bg),
    faint: mix(accent, FAINT, bg),
    block: mix(accent, BLOCK, bg),
    blockInOpen: mix(accent, BLOCK, mix(accent, 0.04, bg)),
    blockLight: mix(accent, BLOCK_LIGHT, mix(accent, 0.04, bg)),
    slot: mix(accent, SLOT, bg),
    slotInOpen: mix(accent, SLOT, mix(accent, 0.04, bg)),
    slotText: mix(accent, SLOT_TEXT, text),
    color: (name: string) => get(`--color-${name}`),
    onColor: on,
  };
}

/** How much of the text colour the frame of a window from the archive has (`--ghost-line`). */
const GHOST_LINE =
  Number(/--ghost-line: color-mix\(in srgb, var\(--text\) (\d+)%/.exec(css)![1]) / 100;

/** How much of the accent small text in it has (`--accent-text`). */
const ACCENT_TEXT =
  Number(/--accent-text: color-mix\(in srgb, var\(--accent\) (\d+)%/.exec(css)![1]) / 100;

/** How much of the accent the faint drop places have (app.css `--drop-faint`). */
const FAINT =
  Number(/--drop-faint: color-mix\(in srgb, var\(--accent\) (\d+)%/.exec(css)![1]) / 100;

/** How much of the accent the tint of the block the entries land in has (`--drop-block`). */
const BLOCK =
  Number(/--drop-block: color-mix\(in srgb, var\(--accent\) (\d+)%/.exec(css)![1]) / 100;

/** The lighter tint beside the bar at the block's indent (`--drop-block-light`). */
const BLOCK_LIGHT =
  Number(/--drop-block-light: color-mix\(in srgb, var\(--accent\) (\d+)%/.exec(css)![1]) / 100;

/** The slot where the dragged entries would land (`--drop-slot`), and its text. */
const SLOT = Number(/--drop-slot: color-mix\(in srgb, var\(--accent\) (\d+)%/.exec(css)![1]) / 100;
const SLOT_TEXT =
  Number(/--drop-slot-text: color-mix\(in srgb, var\(--accent\) (\d+)%/.exec(css)![1]) / 100;

/** How much of the text colour the muted text has (app.css `--text-muted`). */
const MUTED = Number(/--text-muted: color-mix\(in srgb, var\(--text\) (\d+)%/.exec(css)![1]) / 100;

describe('contrast in every theme', () => {
  for (const preset of THEME_PRESETS) {
    it(preset.id, () => {
      const c = themeColors(preset.id);
      const pairs: [string, Rgb, Rgb, number][] = [
        ['text on bg', c.text, c.bg, 4.5],
        ['saved on bg', c.saved, c.bg, 4.5],
        ['saved on hover', c.saved, c.hover, 4.5],
        // Archived windows are saved entries on the archive's ground.
        ['saved on archive', c.saved, c.archive, 4.5],
        ['muted on archive', c.muted, c.archive, 4.5],
        ['muted on bg', c.muted, c.bg, 4.5],
        ['muted on raised', c.muted, c.raised, 4.5],
        ['muted on hover', c.muted, c.hover, 4.5],
        ['muted on selected', c.muted, c.selected, 4.5],
        ['on-accent on accent', c.bg, c.accent, 4.5],
        ['on-accent on danger', c.bg, c.danger, 4.5],
        ['danger on bg', c.danger, c.bg, 4.5],
        ['danger on raised', c.danger, c.raised, 4.5],
        ['danger on hover', c.danger, c.hover, 4.5],
        // Words in the accent: the reading mark and the queue in a row, a mark under the
        // pointer, "Now" in the history of undo. Their frame and icon have the accent itself.
        ['accent text on bg', c.accentText, c.bg, 4.5],
        ['accent text on raised', c.accentText, c.raised, 4.5],
        ['accent text on open', c.accentText, c.open, 4.5],
        ['accent text on hover', c.accentText, c.hover, 4.5],
        ['accent text on selected', c.accentText, c.selected, 4.5],
        ['accent text on selected in open', c.accentText, c.selectedInOpen, 4.5],
        ['accent on hover', c.accent, c.hover, 3],
        ['accent on selected in open', c.accent, c.selectedInOpen, 3],
        // The dashed frame and mark of a window opened from the archive, on its open tint.
        ['ghost line on bg', c.ghostLine, c.bg, 3],
        ['ghost line on open', c.ghostLine, c.open, 3],
        ['ghost line on selected', c.ghostLine, c.selectedInOpen, 3],
        ['ghost line on hover', c.ghostLine, mix(c.text, 0.09, c.open), 3],
        // The drop mark while dragging, and the label at the pointer (Labs) with its gray
        // "not allowed" variant.
        ['drop mark on bg', c.accent, c.bg, 3],
        ['drop mark on open', c.accent, c.open, 3],
        ['drop mark on selected', c.accent, c.selected, 3],
        ['refused label', c.bg, c.muted, 4.5],
        // The faint drop places (Labs): decoration, the chosen mark carries the information;
        // still visible, the farthest included.
        ['faint place near', c.faint, c.bg, 2.5],
        ['faint place farthest', mix(c.faint, FAINTEST, c.bg), c.bg, 1.3],
        // The tinted block the entries would land in (Labs): its text stays readable.
        ['text on block', c.text, c.block, 4.5],
        ['saved on block', c.saved, c.block, 4.5],
        ['muted on block', c.muted, c.block, 4.5],
        ['saved on block in open', c.saved, c.blockInOpen, 4.5],
        ['muted on block in open', c.muted, c.blockInOpen, 4.5],
        ['drop mark on block', c.accent, c.blockInOpen, 3],
        // The lighter tint beside the bar, and the bar itself (experiment 8).
        ['text on light block', c.text, c.blockLight, 4.5],
        ['saved on light block', c.saved, c.blockLight, 4.5],
        ['muted on light block', c.muted, c.blockLight, 4.5],
        ['bar on block', c.accent, c.blockLight, 3],
        // The slot where the entries would land (1.7): its name in the accent, its bar.
        ['slot text on slot', c.slotText, c.slot, 4.5],
        ['slot text on slot in open', c.slotText, c.slotInOpen, 4.5],
        ['slot bar on slot', c.accent, c.slotInOpen, 3],
        ['favorite on bg', c.favorite, c.bg, 3],
        ['favorite on selected', c.favorite, c.selected, 3],
        ...COLORS.map(
          (name) =>
            [`chip ${name}`, c.onColor(name), c.color(name), 4.5] as [string, Rgb, Rgb, number],
        ),
      ];
      const failing = pairs
        .map(([name, a, b, min]) => [name, Math.round(contrast(a, b) * 100) / 100, min] as const)
        .filter(([, ratio, min]) => ratio < min);
      expect(failing).toEqual([]);
    });
  }
});
