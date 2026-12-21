/**
 * The default of each setting, as the settings page shows it ("Default: hourly", the
 * "Default" mark on a choice). Read from the stored items' own fallbacks, never written
 * into a text, so that the page cannot say another default than the one in effect.
 */
import { settingsSyncConfig } from './background/settings-sync';
import { profileOf } from './profile';
import {
  arrangeTabStripSetting,
  autostartSetting,
  badgeSyncSetting,
  badgeTabsSetting,
  closeStartWindowSetting,
  backupIntervalSetting,
  backupsKeptSetting,
  cleanupAgeSetting,
  cleanupIntervalSetting,
  clickModeSetting,
  dockModeSetting,
  downloadBackupKeepSetting,
  downloadBackupSetting,
  followActiveTabSetting,
  languageSetting,
  linkMenuRecentSetting,
  linkMenuSetting,
  motionSetting,
  moveIntoSavedSetting,
  moveMenuSetting,
  newTabBelowSetting,
  openWarningSetting,
  pageMenuSetting,
  partialWindowSetting,
  openLoadMarkedSetting,
  openLoadSetting,
  privateCloseSetting,
  privateLeaveNoAskSetting,
  privateMoveNoAskSetting,
  profileSetting,
  quickListPopupSetting,
  searchPageTextSetting,
  searchWordsSetting,
  syncSetting,
  themeSetting,
  windowLabelSetting,
  dropPreviewSetting,
  dropBlockSetting,
} from './settings';

/** How a default is shown: a switch on or off, a number, or one of the choices. */
export type DefaultShown =
  | { kind: 'switch'; on: boolean }
  | { kind: 'number'; value: number }
  | { kind: 'choice'; value: string | number | boolean };

interface Entry<T> {
  item: { fallback: T };
  shown: (value: T) => DefaultShown;
}

const entry = <T>(item: { fallback: T }, shown: (value: T) => DefaultShown): Entry<T> => ({
  item,
  shown,
});
const choice = <T extends string | number | boolean>(item: { fallback: T }) =>
  entry(item, (value) => ({ kind: 'choice', value }));
const number = (item: { fallback: number }) => entry(item, (value) => ({ kind: 'number', value }));
const toggle = (item: { fallback: boolean }) => entry(item, (on) => ({ kind: 'switch', on }));

/** The settings with a default to show, by the name the page uses for them. */
export const SETTING_DEFAULTS = {
  clickMode: choice(clickModeSetting),
  partialWindow: choice(partialWindowSetting),
  openLoad: choice(openLoadSetting),
  openLoadMarked: toggle(openLoadMarkedSetting),
  openWarning: number(openWarningSetting),
  newTabBelow: choice(newTabBelowSetting),
  arrangeTabStrip: toggle(arrangeTabStripSetting),
  linkMenu: toggle(linkMenuSetting),
  linkMenuRecent: number(linkMenuRecentSetting),
  pageMenu: toggle(pageMenuSetting),
  moveMenu: toggle(moveMenuSetting),
  quickListPopup: toggle(quickListPopupSetting),
  badgeSync: toggle(badgeSyncSetting),
  badgeTabs: toggle(badgeTabsSetting),
  moveIntoSaved: choice(moveIntoSavedSetting),
  windowLabel: choice(windowLabelSetting),
  dropPreview: choice(dropPreviewSetting),
  dropBlock: choice(dropBlockSetting),
  motion: choice(motionSetting),
  language: choice(languageSetting),
  theme: choice(themeSetting),
  autostart: toggle(autostartSetting),
  closeStartWindow: toggle(closeStartWindowSetting),
  dockMode: choice(dockModeSetting),
  searchWords: toggle(searchWordsSetting),
  searchPageText: toggle(searchPageTextSetting),
  cleanupInterval: choice(cleanupIntervalSetting),
  cleanupAge: choice(cleanupAgeSetting),
  // The switches say "ask" or "offer": on where the stored value keeps the question.
  privateClose: entry(privateCloseSetting, (mode) => ({ kind: 'switch', on: mode === 'ask' })),
  privateMoveAsk: entry(privateMoveNoAskSetting, (noAsk) => ({ kind: 'switch', on: !noAsk })),
  privateLeaveAsk: entry(privateLeaveNoAskSetting, (noAsk) => ({ kind: 'switch', on: !noAsk })),
  backupInterval: choice(backupIntervalSetting),
  backupsKept: number(backupsKeptSetting),
  downloadBackup: choice(downloadBackupSetting),
  downloadBackupKeep: number(downloadBackupKeepSetting),
  followActiveTab: toggle(followActiveTabSetting),
  profileShow: entry(profileSetting, (stored) => ({ kind: 'switch', on: profileOf(stored).show })),
  settingsSyncOwn: entry(settingsSyncConfig, (config) => ({
    kind: 'switch',
    on: config.own ?? false,
  })),
  encryption: entry(syncSetting, (sync) => ({ kind: 'choice', value: sync.encryption })),
} as const;

export type DefaultedSetting = keyof typeof SETTING_DEFAULTS;

/** The default of a setting, as shown on the page. */
export function defaultShown(setting: DefaultedSetting): DefaultShown {
  const { item, shown } = SETTING_DEFAULTS[setting] as Entry<unknown>;
  return shown(item.fallback);
}

/** Whether a choice is the setting's default (the "Default" mark next to it). */
export function isDefaultChoice(setting: DefaultedSetting, value: unknown): boolean {
  const shown = defaultShown(setting);
  return shown.kind === 'choice' && shown.value === value;
}

/**
 * Whether a value is the setting's default, also for a switch (on or off) and a number:
 * the setup offers a switch as two choices and marks the default one.
 */
export function isDefaultValue(setting: DefaultedSetting, value: unknown): boolean {
  const shown = defaultShown(setting);
  return (shown.kind === 'switch' ? shown.on : shown.value) === value;
}
