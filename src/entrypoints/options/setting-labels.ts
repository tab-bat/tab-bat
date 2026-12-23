import { t } from '@/lib/i18n';
import { LANGUAGE_NAMES, localeFor, uiLanguage } from '@/lib/i18n/locale';
import { own } from '@/lib/guards';
import { sameSetting } from '@/lib/portable-settings';
import type { ResetChange } from '@/lib/section-reset';
import { defaultOf, type ResettableKey } from '@/lib/settings';
import { presetLabel } from '@/lib/themes';

/**
 * The settings a reset sets back, by the names and values the settings page shows them
 * with: for the question that lists what goes back ("Animations: Off → As the system says").
 */

/** How often the automatic backup is made, as its list names it. */
export const intervalLabel = (minutes: number) =>
  minutes < 60
    ? t.options.everyMinutes(minutes)
    : minutes === 60
      ? t.options.hourly
      : minutes === 1440
        ? t.options.daily
        : t.options.everyHours(minutes / 60);

const onOff = (on: boolean) => (on ? t.options.defaultOn : t.options.defaultOff);
const yesIf = (value: unknown) => onOff(value === true);
/** A value with no name of its own: whether it is the default or was changed. */
const changedOr = (key: ResettableKey) => (value: unknown) =>
  sameSetting(value, defaultOf(key)) ? t.options.defaultMark : t.options.changed;
/** A choice named by a table of the page, the value itself where the table has none. */
const named = (names: Readonly<Record<string, string>>) => (value: unknown) =>
  own(names, String(value)) ?? String(value);
const number = (value: unknown) => String(value);

interface Label {
  name: () => string;
  value: (value: unknown) => string;
}

const LABELS: Record<ResettableKey, Label> = {
  clickMode: {
    name: () => t.options.openLegend,
    value: (mode) => (mode === 'single' ? t.options.singleClick : t.options.doubleClick),
  },
  partialWindow: {
    name: () => t.options.partialLegend,
    value: (mode) => (mode === 'focus' ? t.options.focusOnly : t.options.openAll),
  },
  openLoad: {
    name: () => t.options.openLoadLegend,
    value: (mode) => (mode === 'unloaded' ? t.options.openUnloaded : t.options.openLoadAll),
  },
  openLoadMarked: { name: () => t.options.openLoadMarked, value: yesIf },
  openWarningTabs: { name: () => t.options.openWarningLabel, value: number },
  newTabBelow: {
    name: () => t.options.newTabLegend,
    value: (below) => (below === true ? t.options.newTabBelowChoice : t.options.newTabEndChoice),
  },
  arrangeTabStrip: { name: () => t.options.arrangeTabStrip, value: yesIf },
  moveIntoSaved: {
    name: () => t.options.moveIntoSavedLegend,
    value: (mode) =>
      named({
        'open-moved': t.options.moveIntoSavedOpenMoved,
        'open-all': t.options.moveIntoSavedOpenAll,
        close: t.options.moveIntoSavedClose,
      })(mode),
  },
  linkMenu: { name: () => t.linkMenu.optionOn, value: yesIf },
  linkMenuRecent: { name: () => t.linkMenu.recentLabel, value: number },
  pageMenu: { name: () => t.linkMenu.pageOptionOn, value: yesIf },
  moveMenu: { name: () => t.linkMenu.moveOptionOn, value: yesIf },
  autostart: { name: () => t.options.autostart, value: yesIf },
  closeStartWindow: { name: () => t.options.closeStartWindow, value: yesIf },
  quickListPopup: { name: () => t.options.quickListPopup, value: yesIf },
  badgeSync: { name: () => t.options.badgeSync, value: yesIf },
  badgeTabs: { name: () => t.options.badgeTabs, value: yesIf },
  quickSort: { name: () => t.options.quickSortName, value: changedOr('quickSort') },
  dockMode: {
    name: () => t.options.dockHeading,
    value: (mode) => named(t.options.dockModes)(mode),
  },
  theme: {
    name: () => t.options.colors,
    value: (theme) => (theme === 'system' ? t.options.likeSystem : presetLabel(String(theme))),
  },
  themeColors: { name: () => t.options.themeColorsName, value: changedOr('themeColors') },
  language: {
    name: () => t.options.language,
    value: (choice) =>
      choice === 'browser'
        ? t.options.languageBrowser(LANGUAGE_NAMES[localeFor(uiLanguage())])
        : named(LANGUAGE_NAMES)(choice),
  },
  motion: {
    name: () => t.options.motion,
    value: (motion) => named(t.options.motionChoices)(motion),
  },
  windowLabel: {
    name: () => t.options.windowLabel,
    value: (mode) => named(t.options.windowLabelChoices)(mode),
  },
  dropPreview: {
    name: () => t.options.dropPreview,
    value: (mode) => named(t.options.dropPreviewChoices)(mode),
  },
  dropBlock: {
    name: () => t.options.dropBlock,
    value: (mode) => named(t.options.dropBlockChoices)(mode),
  },
  searchMode: { name: () => t.tree.searchMode, value: (mode) => onOff(mode === 'context') },
  searchWords: { name: () => t.options.searchWords, value: yesIf },
  searchPageText: { name: () => t.options.searchPageText, value: yesIf },
  cleanupInterval: {
    name: () => t.options.cleanupSuggest,
    value: (days) => t.options.cleanupInterval(Number(days)),
  },
  cleanupAge: {
    name: () => t.options.cleanupOldAfter,
    value: (days) => t.options.cleanupAge(Number(days)),
  },
  // The switches ask "ask?": on where the stored value keeps the question.
  privateClose: { name: () => t.options.privateAsk, value: (mode) => onOff(mode === 'ask') },
  privateMoveNoAsk: {
    name: () => t.options.privateMoveAsk,
    value: (noAsk) => onOff(noAsk !== true),
  },
  privateLeaveNoAsk: {
    name: () => t.options.privateLeaveAsk,
    value: (noAsk) => onOff(noAsk !== true),
  },
  backupInterval: {
    name: () => t.options.backUp,
    value: (minutes) => intervalLabel(Number(minutes)),
  },
  backupsKept: { name: () => t.options.keepBackupsLabel, value: number },
  downloadBackup: {
    name: () => t.options.downloadBackup,
    value: (often) => named(t.options.downloadBackupChoices)(often),
  },
  downloadBackupKeep: { name: () => t.options.downloadBackupKeep, value: number },
};

/** A setting, as the page names it. */
export const settingName = (key: ResettableKey): string => LABELS[key].name();

/** One setting that goes back: "Animations: Off → As the system says". */
export function changeLine({ key, from, to }: ResetChange): string {
  const { value } = LABELS[key];
  return t.options.resetSectionLine(settingName(key), value(from), value(to));
}
