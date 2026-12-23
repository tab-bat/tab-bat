/**
 * What each portable setting may hold. Settings come from files, setup codes,
 * `settings.json` in a storage and, once, the browser's sync: written by someone else, or
 * by an older or newer Tab-Bat. A value that does not fit is left out (the setting stays as it is here),
 * never stored: `backupInterval: "x"` would stop the backups without a word.
 */
import { isRecord, setOwn } from './guards';
import { LOCALES } from './i18n/locale';
import { PRIVATE_CLOSE_MODES } from './private-windows';
import {
  CLEANUP_AGES,
  CLEANUP_INTERVALS,
  CLICK_MODES,
  DOCK_MODES,
  DROP_BLOCK_MODES,
  DROP_PREVIEW_MODES,
  MOTION_CHOICES,
  MOVE_INTO_SAVED_MODES,
  PARTIAL_WINDOW_MODES,
  OPEN_LOAD_MODES,
  parseBackupsKept,
  parseOpenWarning,
  SEARCH_MODES,
} from './settings';
import { THEME_COLORS, THEME_PRESETS } from './themes';
import { WINDOW_LABEL_MODES } from './tree/labels';
import { parseLinkRecent } from './tree/link-targets';
import { QUICK_SORT_BYS } from './tree/quick-list';

type Check = (value: unknown) => unknown;

const oneOf =
  (...allowed: readonly unknown[]): Check =>
  (value) =>
    allowed.includes(value) ? value : undefined;
const bool: Check = (value) => (typeof value === 'boolean' ? value : undefined);
/** Only numbers, also for the parsers that take text from an input field. */
const number =
  (parse: (value: unknown) => number | undefined): Check =>
  (value) =>
    typeof value === 'number' ? parse(value) : undefined;

const PRESET_IDS = THEME_PRESETS.map((preset) => preset.id);
const COLOR_KEYS = THEME_COLORS.map((color) => color.key as string);
const HEX = /^#[0-9a-f]{6}$/i;

/** Changed colours: known presets and colours, valid values; the rest is left out. */
const themeColors: Check = (value) => {
  if (!isRecord(value)) return undefined;
  const clean: Record<string, Record<string, string>> = {};
  for (const [preset, colors] of Object.entries(value)) {
    if (!PRESET_IDS.includes(preset as never) || !isRecord(colors)) continue;
    const kept = Object.entries(colors).filter(
      ([key, color]) => COLOR_KEYS.includes(key) && typeof color === 'string' && HEX.test(color),
    );
    if (kept.length > 0) setOwn(clean, preset, Object.fromEntries(kept) as Record<string, string>);
  }
  return clean;
};

const quickSort: Check = (value) =>
  isRecord(value) &&
  QUICK_SORT_BYS.includes(value.by as never) &&
  typeof value.reversed === 'boolean' &&
  (value.grouped === undefined || typeof value.grouped === 'boolean')
    ? { by: value.by, reversed: value.reversed, grouped: value.grouped ?? true }
    : undefined;

/** Minutes between automatic backups: a whole number from 1 minute to a week. */
const backupInterval: Check = (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 7 * 24 * 60
    ? Math.floor(value)
    : undefined;

const CHECKS: Record<string, Check> = {
  clickMode: oneOf(...CLICK_MODES),
  quickListPopup: bool,
  newTabBelow: bool,
  arrangeTabStrip: bool,
  linkMenu: bool,
  linkMenuRecent: number(parseLinkRecent),
  pageMenu: bool,
  moveMenu: bool,
  openWarningTabs: number(parseOpenWarning),
  partialWindow: oneOf(...PARTIAL_WINDOW_MODES),
  openLoad: oneOf(...OPEN_LOAD_MODES),
  openLoadMarked: bool,
  quickSort,
  theme: oneOf('system', ...PRESET_IDS),
  themeColors,
  language: oneOf('browser', ...LOCALES),
  motion: oneOf(...MOTION_CHOICES),
  windowLabel: oneOf(...WINDOW_LABEL_MODES),
  dropPreview: oneOf(...DROP_PREVIEW_MODES),
  dropBlock: oneOf(...DROP_BLOCK_MODES),
  autostart: bool,
  closeStartWindow: bool,
  badgeSync: bool,
  badgeTabs: bool,
  searchMode: oneOf(...SEARCH_MODES),
  searchWords: bool,
  searchPageText: bool,
  backupInterval,
  backupsKept: number(parseBackupsKept),
  dockMode: oneOf(...DOCK_MODES),
  privateClose: oneOf(...PRIVATE_CLOSE_MODES),
  privateMoveNoAsk: bool,
  privateLeaveNoAsk: bool,
  moveIntoSaved: oneOf(...MOVE_INTO_SAVED_MODES),
  cleanupInterval: oneOf(...CLEANUP_INTERVALS),
  cleanupAge: oneOf(...CLEANUP_AGES),
};

/** The value as it may be stored, or undefined: an unknown setting, or a value that does not fit. */
export function checkPortable(key: string, value: unknown): unknown {
  return Object.hasOwn(CHECKS, key) ? CHECKS[key]!(value) : undefined;
}
