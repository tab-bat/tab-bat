import { defineMessages } from '../define';

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

/** The menu, the backups and import dialogs, and the archive. */
export default defineMessages({
  en: {
    confirmOpenTitle: (count: number) => `Open ${plural(count, 'tab', 'tabs')} at once?`,
    acrossTitle: (toPrivate: boolean): string =>
      toPrivate ? 'Move into private windows?' : 'Move out of private windows?',
    acrossText: (toPrivate: boolean, ephemeral: boolean) =>
      (toPrivate
        ? 'The browser cannot move tabs into private windows. Open tabs close and open again privately, so they reload.'
        : 'The browser cannot move tabs out of private windows. Open tabs close and open again in normal windows, so they reload. From then on they are in the browser history, and the private session (logins, cookies) does not come along.') +
      (ephemeral
        ? ' The private windows are never saved, so once they close, these entries are gone.'
        : ''),
    keptNowhereTitle: 'Move into the private windows?',
    keptNowhereText:
      'These entries leave a saved list. The private windows are never saved, so once they close, the entries are gone. Open tabs stay open, and nothing reloads.',
    acrossNoAsk: 'Understood, do not ask again',
    acrossButton: 'Move and reload',
    keptNowhereButton: 'Move',
    leaveTitle: (copy: boolean): string =>
      copy ? 'Copy out of a private list?' : 'Move out of a private list?',
    leaveText: (names: readonly string[], copy: boolean) =>
      `${copy ? 'The copies leave' : 'These entries leave'} the private ${names.length === 1 ? 'list' : 'lists'} ${names.map((name) => `“${name}”`).join(', ')}. From then on they are stored and synced with the list they go to, without the key of the private list.`,
    leavePrivateWindowsText: (copy: boolean) =>
      `${copy ? 'The copies leave' : 'These entries leave'} the private windows, which keep nothing. From then on they are stored and synced with the list they go to.`,
    leaveButton: (copy: boolean): string => (copy ? 'Copy' : 'Move'),
    leaveVerbTitle: (verb: 'paste' | 'undo' | 'redo'): string =>
      verb === 'paste'
        ? 'Paste out of a private list?'
        : verb === 'undo'
          ? 'Undo and leave a private list?'
          : 'Redo and leave a private list?',
    leaveVerbButton: (verb: 'paste' | 'undo' | 'redo'): string =>
      verb === 'paste' ? 'Paste' : verb === 'undo' ? 'Undo' : 'Redo',
    confirmOpenText:
      'That many tabs can keep the browser busy for a while. The limit for this question is in the settings.',
    confirmOpenMove: 'The move waits for your answer. If you cancel, nothing moves.',
    confirmOpenButton: 'Open',
    confirmTitlesTitle: (count: number) => `Get the titles of ${count} tabs?`,
    confirmTitlesText:
      'Tab-Bat opens each of these pages for a moment and closes it again, so the websites are visited. The pages are in the browser’s history afterwards, and they push your own tabs out of its list of recently closed tabs, which holds 25.',
    confirmTitlesButton: 'Get titles',
    cleanupMenu: 'Clean up …',
    duplicatesMenu: 'Duplicate tabs …',
    cleanupTitle: 'Clean up',
    cleanupOldTab: 'Old tabs',
    cleanupDuplicatesTab: 'Duplicate tabs',
    duplicatesWithQuery: 'Addresses that differ after “?” are different',
    duplicatesIn: 'Windows',
    duplicatesInAll: 'All windows',
    duplicatesInOne: (window: string, count: number) => `${window} (${count})`,
    duplicatesInSelected: (count: number) => `Selected windows (${count})`,
    duplicatesWithOthers: 'Also compare with other windows',
    duplicatesNothing: 'No address appears twice within a list. Nothing to clean up.',
    duplicatesNothingHere: 'No address appears twice here. Nothing to clean up.',
    duplicatesNoneIn: (window: string) => `No duplicate tabs in “${window}”.`,
    duplicatesNoneInSelected: (count: number) =>
      `No duplicate tabs in the ${count} selected windows.`,
    duplicatesFound: (groups: number, remove: number) =>
      `${groups === 1 ? '1 address occurs' : `${groups} addresses occur`} more than once within a list, and ${remove === 1 ? '1 entry goes' : `${remove} entries go`}. Pick the one to keep.`,
    duplicatesFoundHere: (groups: number, remove: number) =>
      `${groups === 1 ? '1 address occurs' : `${groups} addresses occur`} more than once here, and ${remove === 1 ? '1 entry goes' : `${remove} entries go`}. Pick the one to keep.`,
    duplicatesTimes: (count: number) => `${count}×`,
    duplicatesInWindow: (window: string) => `in ${window}`,
    duplicatesPlace: (place: number) => `tab ${place}`,
    duplicatesInGroup: (group: string) => `in the group “${group}”`,
    duplicatesBelow: (tab: string) => `below “${tab}”`,
    duplicatesChosen: 'chosen window',
    duplicatesOpen: 'open',
    duplicatesSaved: 'saved',
    duplicatesMarked: 'note, favorite or opens with the window: stays',
    duplicatesKeep: (copy: number, copies: number, where: string, state: string) =>
      `Keep copy ${copy} of ${copies}, ${where}, ${state}`,
    duplicatesKeepNone:
      'Keep none: delete all except those with a note or favorite mark and those that open with their window',
    duplicatesUndo: (count: number) =>
      count === 1 ? '1 duplicate tab deleted' : `${count} duplicate tabs deleted`,
    duplicatesHint:
      'Before deleting, Tab-Bat saves a backup, and Undo brings everything back. Open duplicates are closed. Entries with a note or a favorite mark and tabs that open with their window always stay.',
    cleanupAgeBefore: 'Saved tabs not used for',
    cleanupAgeAfter: '',
    cleanupAge: (days: number): string =>
      days < 365
        ? `${Math.round(days / 30)} months`
        : days === 365
          ? '1 year'
          : `${days / 365} years`,
    cleanupNothing: 'No saved tab is that old. Nothing to clean up.',
    cleanupFound: (tabs: number, windows: number) =>
      `${tabs === 1 ? '1 tab' : `${tabs} tabs`} in ${windows === 1 ? '1 window' : `${windows} windows`}. Tabs in named windows are not selected at first.`,
    cleanupWhole: 'whole window',
    cleanupLastUsed: (date: string) => `last used ${date}`,
    cleanupSelectAll: 'Select all',
    cleanupSelectNone: 'Select none',
    cleanupUndatedTitle: (tabs: number) =>
      tabs === 1 ? 'Without a date (1 tab)' : `Without a date (${tabs} tabs)`,
    cleanupUndatedExplain:
      'Tab-Bat does not know when these were last used, for example after an import from an older export. They are not selected at first. “Keep” starts counting from today.',
    cleanupHint:
      '“Keep” leaves the selected tabs saved and suggests them again only when they are this old once more, counted from today. Before deleting, Tab-Bat saves a backup, and Undo brings everything back. Open tabs are never suggested.',
    cleanupKeep: (count: number) => `Keep (${count})`,
    cleanupKeepTitle: 'Not suggested again until they are old once more, counted from today',
    cleanupShowTitle: 'Show in the tree',
    cleanupShowIn: (name: string) => `Show “${name}” in the tree`,
    duplicatesShow: (copy: number, copies: number, where: string) =>
      `Show copy ${copy} of ${copies}, ${where}, in the tree`,
    cleanupAway: 'Clean-up is paused. What you ticked is kept.',
    cleanupAwaySaid:
      'Clean-up is paused. What you ticked is kept. The button “Back to clean-up” in the toolbar brings it back.',
    cleanupBack: 'Back to clean-up',
    cleanupEnd: 'End clean-up',
    cleanupDelete: (count: number) => `Delete (${count})`,
    cleanupUndo: (count: number) => (count === 1 ? '1 tab cleaned up' : `${count} tabs cleaned up`),
    cleanupSuggestion: (count: number) =>
      count === 1
        ? '1 saved tab has not been used for a long time.'
        : `${count} saved tabs have not been used for a long time.`,
    cleanupShow: 'Show …',
    menu: 'Menu',
    export: 'Export',
    exportBookmarks: 'Export as bookmarks',
    exportBookmarksTitle:
      'A bookmark file (HTML) that browsers, OneTab and Session Buddy can import, for moving to another program. It holds only addresses and titles. Private lists, notes outside tabs, nesting, group colors and favorite marks are left out. For a complete copy, use Export.',
    bookmarksFolder: (date: string) => `Tab-Bat ${date}`,
    bookmarksArchive: 'Archive',
    import: 'Import …',
    autoBackupsMenu: 'Automatic backups …',
    backupNow: 'Back up now',
    linkOpenWindowsTitle:
      'Open windows whose tabs clearly match a saved window (at least half of the pages) become that window, for example after an import. When in doubt, they stay as they are',
    linkOpenWindows: 'Link open windows to saved ones',
    saveDiagnostics: 'Save diagnostic log …',
    settingsMenu: 'Settings …',
    autoBackups: 'Automatic backups',
    backupsExplain: (minutes: number) =>
      `Tab-Bat backs up all lists ${
        minutes % 1440 === 0
          ? minutes === 1440
            ? 'once a day'
            : `every ${minutes / 1440} days`
          : minutes % 60 === 0
            ? minutes === 60
              ? 'every hour'
              : `every ${minutes / 60} hours`
            : `every ${minutes} minutes`
      } and at every browser start. Restoring adds the backup’s windows as saved windows, each into the list it was in, and overwrites nothing. Private lists only go back into themselves.`,
    exportFailed:
      'Export failed because the background service did not answer. Nothing was saved. Try again in a moment.',
    exportLeftOut: (count: number) =>
      count === 1
        ? 'Exported without 1 private list, because its key is not on this device. A private list never goes into a file in the clear. Enter its key under “Join a private list” and export again.'
        : `Exported without ${count} private lists, because their keys are not on this device. A private list never goes into a file in the clear. Enter their keys under “Join a private list” and export again.`,
    backupsNoAnswer:
      'No answer from the background service. Is an older version of Tab-Bat running? Restarting the browser helps.',
    loading: 'Loading …',
    noBackups: 'No backups yet.',
    backupBeforeUpdate: (version: string | undefined) =>
      version === undefined ? 'before an update' : `before the update to ${version}`,
    restoreBackup: 'Add',
    downloadBackup: 'Download',
    downloadBackupTitle: 'Save this backup as a file',
    locationBackupsMenu: 'Backup from a storage location …',
    locationBackups: 'Backups in the storage locations',
    locationBackupsExplain: (kept: number) =>
      `Each storage location keeps a backup of every device that uses it, one a day, the last ${kept}. Adding a backup puts its windows back as saved windows, each into the list it was in, and overwrites nothing. Private lists only go back into themselves.`,
    locationNoBackups: 'No backups there yet.',
    locationUnreadable: (reason: string) => `Not everything could be read. ${reason}`,
    locationDevice: (name: string | undefined, self: boolean, id: string) =>
      self
        ? name
          ? `${name} (this device)`
          : 'This device'
        : (name ?? `Device ${id.slice(0, 8)}`),
    /** The same within a sentence, after “of”. */
    locationDeviceOf: (name: string | undefined, self: boolean, id: string) =>
      self
        ? name
          ? `${name} (this device)`
          : 'this device'
        : (name ?? `device ${id.slice(0, 8)}`),
    /** Asked before adding a backup that is not encrypted, from a storage location that is. */
    plainBackupTitle: 'Add a backup that is not encrypted?',
    plainBackupText: (device: string, date: string) =>
      `The backup of ${device} from ${date} is not encrypted, but its storage location is now. That is normal for a backup made before the storage location got its key. But someone without the key may also have put it there, with any name and date, and then the windows in it are not yours. Tab-Bat cannot tell the two apart, so add it only if you know where it comes from. Adding it overwrites nothing, and you can undo it.`,
    plainBackupAdd: 'Add backup',
    locationBackupAdd: (device: string, date: string) => `Add the backup of ${device} from ${date}`,
    locationBackupsFound: (count: number) =>
      count === 0
        ? 'No backups found.'
        : count === 1
          ? '1 backup found.'
          : `${count} backups found.`,

    archive: 'Archive',
    archiveKeepsAll: 'keeps all closed windows',
    archiveOff: 'is turned off',
    archiveKeepsLast: (count: number) =>
      count === 1 ? 'keeps the last closed window' : `keeps the last ${count} closed windows`,
    settings: 'Settings',
    archiveEmptyHint:
      'Unnamed windows closed in the browser end up here, as many as the archive keeps. Named and favorite windows stay at the top of the list. “Move to the archive” in the context menu of a window puts any window here, and so does dragging it here.',
    clearHistory: 'Clear history',
    clearHistoryConfirm: 'Clear the undo history?',
    clearHistoryText:
      'Tab-Bat forgets all steps to undo and to redo. Your windows and tabs stay as they are. This cannot be undone.',
    clearThisHistory: 'Clear this history',
    clearNormalHistoryText:
      'Tab-Bat forgets the steps to undo and to redo, but not those of private windows. Your windows and tabs stay as they are. This cannot be undone.',
    clearPrivateHistoryConfirm: 'Clear the history of private windows?',
    clearPrivateHistoryText:
      'Tab-Bat forgets the steps of private windows to undo and to redo. Your windows and tabs stay as they are, and so do all other steps. This cannot be undone.',

    clearArchive: 'Clear archive',
    clearArchiveConfirm: (count: number) =>
      count === 1 ? 'Delete the archived window?' : `Delete all ${count} archived windows?`,
    /** `kept`: how many of the `count` windows the archive would never delete by itself. */
    clearArchiveUndo: (kept: number, count: number) =>
      (kept === 0
        ? ''
        : kept === 1
          ? `${count === 1 ? 'It' : 'One of them'} has a name, a mark or a note. `
          : `${kept} of them have a name, a mark or a note. `) +
      `Undo (Ctrl+Z) brings ${count === 1 ? 'it' : 'them'} back.`,
    archivePerList: 'keeps as many closed windows as set at each list',

    importTitle: 'Import',
    importFromTabsOutliner: 'Import from Tabs Outliner',
    importFromBookmarks: 'Import bookmarks',
    importFromOneTab: 'Import from OneTab',
    importFromSessionBuddy: 'Import from Session Buddy',
    /** A text file with only addresses, one per line, from no program in particular. */
    importAddresses: 'Import addresses',
    importSkippedLines: (count: number) =>
      `Tab-Bat skips ${plural(count, 'line', 'lines')} it does not import (without an address or with a special address, for example).`,
    importSkippedOneTabHtml: (count: number) =>
      `Tab-Bat skips ${plural(count, 'entry', 'entries')} it does not import (tabs with a special address or of the Tab-Bat window, for example).`,
    importSkippedSessionBuddy: (count: number) =>
      `Tab-Bat skips ${plural(count, 'tab', 'tabs')} it does not import (from private windows, with a special address or of the Tab-Bat window, for example).`,
    importSkippedBookmarks: (count: number) =>
      `Tab-Bat skips ${plural(count, 'bookmarklet or special address', 'bookmarklets or special addresses')}.`,
    importExplain: (fileName: string, windows: number) =>
      `${fileName}: ${plural(windows, 'window', 'windows')}. Selected windows are added as saved windows, and nothing is overwritten. Windows that already exist (same tabs) are not added twice. They only get what is missing, such as the position. A window that is open right now is linked to the open one.`,
    importSkipped: (count: number) =>
      `${plural(count, 'unknown entry without an address is', 'unknown entries without an address are')} skipped. What is inside ${count === 1 ? 'it' : 'them'} is still imported.`,
    filterWindows: 'Filter windows',
    selectAll: 'All',
    selectNone: 'None',
    wasOpen: ', was open',
    noWindowMatches: 'No window matches the filter.',
    replaceAll: 'Delete everything in Tab-Bat first',
    replaceHint: (shared: boolean) =>
      `All windows, tabs, notes and sections are removed and replaced by the import${shared ? ', also on your other devices' : ''}. Open windows stay open and link to the imported ones.`,
    selectedCount: (windows: number, tabs: number) =>
      `${plural(windows, 'window', 'windows')}, ${plural(tabs, 'tab', 'tabs')} selected`,
    replaceAndImport: 'Replace and import',
    importButton: 'Import',
    importKeepLists: 'Each into its list (made if missing)',
    importSealed: (count: number) =>
      `${count === 1 ? '1 private list in this file is' : `${count} private lists in this file are`} encrypted. Enter the keys (TBK-…), one per line, or leave the field empty to use the keys on this device:`,
    importPassphrase:
      'A copy of a private list, sealed with a passphrase when the list was left. The passphrase:',
    importUnseal: 'Open',
    importOnlySealed: (file: string) =>
      `“${file}” holds only private lists. Open them below to choose their windows.`,
    importUnsealHint: 'Opens them so that you can choose their windows like the others.',
    importUnsealFailed: 'Tab-Bat did not answer. Try again.',
    importOpened: (lists: number, windows: number) =>
      `${lists === 1 ? '1 private list' : `${lists} private lists`} opened: ${windows === 1 ? '1 window' : `${windows} windows`}.`,
    importStorageKeyTitle: 'Backup from a storage location',
    importStorageKeyMissing:
      'This backup is encrypted with the key of its storage location, and this device has no key. Enter the key (TBK-…). It is used for this file only.',
    importStorageKeyOther:
      'This backup is encrypted with another key than the one on this device. Enter the key of the storage location it comes from (TBK-…). It is used for this file only.',
    importStorageKeyWrong:
      'That key does not open this backup. Check that it is the key of the storage location the file comes from, and enter it again.',
    importStorageKeyLabel: 'Key of the storage location',
    importStorageKeyPassphrase:
      'If the storage location uses a passphrase, enter the passphrase instead.',
    importStorageKeyOrPassphrase: 'Key or passphrase of the storage location',
    importStillLocked: (count: number) =>
      count === 1
        ? '1 private list could not be opened with what was entered.'
        : `${count} private lists could not be opened with what was entered.`,
    importPrivateList: 'Private list',
    importLockedList: 'Encrypted. Its windows show once its key opens it below.',
    importInto: 'Import into',
    replaceTitle: 'Replace everything with the import?',
    replaceAction: 'Replace everything',
    replaceConfirm: (shared: readonly string[]) =>
      'Everything in Tab-Bat is deleted and replaced with the import. ' +
      (shared.length > 0
        ? `It also goes on your other devices, in ${shared.length === 1 ? 'the list' : 'these lists'}: ${shared.map((name) => `“${name}”`).join(', ')}. `
        : '') +
      'Tab-Bat makes an automatic backup first, and Undo brings everything back.',
  },
  de: {
    confirmOpenTitle: (count: number) => `${plural(count, 'Tab', 'Tabs')} auf einmal öffnen?`,
    acrossTitle: (toPrivate: boolean) =>
      toPrivate ? 'In private Fenster verschieben?' : 'Aus privaten Fenstern verschieben?',
    acrossText: (toPrivate: boolean, ephemeral: boolean) =>
      (toPrivate
        ? 'Der Browser kann Tabs nicht in private Fenster verschieben. Offene Tabs schließen sich und gehen privat neu auf, laden also neu.'
        : 'Der Browser kann Tabs nicht aus privaten Fenstern verschieben. Offene Tabs schließen sich und gehen in normalen Fenstern neu auf, laden also neu. Ab dann stehen sie im Verlauf, und die private Sitzung (Anmeldungen, Cookies) kommt nicht mit.') +
      (ephemeral
        ? ' Die privaten Fenster werden nie gespeichert. Sobald sie zugehen, sind diese Einträge weg.'
        : ''),
    keptNowhereTitle: 'In die privaten Fenster verschieben?',
    keptNowhereText:
      'Diese Einträge verlassen eine gespeicherte Liste. Die privaten Fenster werden nie gespeichert. Sobald sie zugehen, sind die Einträge weg. Offene Tabs bleiben offen, nichts lädt neu.',
    acrossNoAsk: 'Verstanden, nicht mehr fragen',
    acrossButton: 'Verschieben und neu laden',
    keptNowhereButton: 'Verschieben',
    leaveTitle: (copy: boolean): string =>
      copy ? 'Aus einer privaten Liste kopieren?' : 'Aus einer privaten Liste verschieben?',
    leaveText: (names: readonly string[], copy: boolean) =>
      `${copy ? 'Die Kopien verlassen' : 'Diese Einträge verlassen'} die ${names.length === 1 ? 'private Liste' : 'privaten Listen'} ${names.map((name) => `„${name}“`).join(', ')}. Ab dann werden sie mit der Liste gespeichert und abgeglichen, in die sie kommen, ohne den Schlüssel der privaten Liste.`,
    leavePrivateWindowsText: (copy: boolean) =>
      `${copy ? 'Die Kopien verlassen' : 'Diese Einträge verlassen'} die privaten Fenster, die nichts behalten. Ab dann werden sie mit der Liste gespeichert und abgeglichen, in die sie kommen.`,
    leaveButton: (copy: boolean): string => (copy ? 'Kopieren' : 'Verschieben'),
    leaveVerbTitle: (verb: 'paste' | 'undo' | 'redo'): string =>
      verb === 'paste'
        ? 'Aus einer privaten Liste einfügen?'
        : verb === 'undo'
          ? 'Rückgängig machen und eine private Liste verlassen?'
          : 'Wiederholen und eine private Liste verlassen?',
    leaveVerbButton: (verb: 'paste' | 'undo' | 'redo'): string =>
      verb === 'paste' ? 'Einfügen' : verb === 'undo' ? 'Rückgängig machen' : 'Wiederholen',
    confirmOpenText:
      'So viele Tabs können den Browser eine Weile auslasten. Ab wie vielen Tabs Tab-Bat fragt, steht in den Einstellungen.',
    confirmOpenMove:
      'Das Verschieben wartet auf deine Antwort. Wenn du abbrichst, wird nichts verschoben.',
    confirmOpenButton: 'Öffnen',
    confirmTitlesTitle: (count: number) => `Die Titel von ${count} Tabs holen?`,
    confirmTitlesText:
      'Tab-Bat öffnet jede dieser Seiten kurz und schließt sie wieder, die Websites werden also besucht. Danach stehen die Seiten in der Chronik des Browsers, und sie verdrängen deine eigenen Tabs aus seiner Liste der zuletzt geschlossenen Tabs, in die 25 passen.',
    confirmTitlesButton: 'Titel holen',
    cleanupMenu: 'Aufräumen …',
    duplicatesMenu: 'Doppelte Tabs …',
    cleanupTitle: 'Aufräumen',
    cleanupOldTab: 'Alte Tabs',
    cleanupDuplicatesTab: 'Doppelte Tabs',
    duplicatesWithQuery: 'Adressen, die sich nach „?“ unterscheiden, sind verschieden',
    duplicatesIn: 'Fenster',
    duplicatesInAll: 'Alle Fenster',
    duplicatesInOne: (window: string, count: number) => `${window} (${count})`,
    duplicatesInSelected: (count: number) => `Ausgewählte Fenster (${count})`,
    duplicatesWithOthers: 'Auch mit anderen Fenstern vergleichen',
    duplicatesNothing: 'Keine Adresse steht doppelt in derselben Liste. Nichts aufzuräumen.',
    duplicatesNothingHere: 'Hier steht keine Adresse doppelt. Nichts aufzuräumen.',
    duplicatesNoneIn: (window: string) => `Keine doppelten Tabs in „${window}“.`,
    duplicatesNoneInSelected: (count: number) =>
      `Keine doppelten Tabs in den ${count} ausgewählten Fenstern.`,
    duplicatesFound: (groups: number, remove: number) =>
      `${groups === 1 ? '1 Adresse kommt' : `${groups} Adressen kommen`} in derselben Liste mehrfach vor, ${remove === 1 ? '1 Eintrag fällt' : `${remove} Einträge fallen`} weg. Wähle, welcher bleibt.`,
    duplicatesFoundHere: (groups: number, remove: number) =>
      `${groups === 1 ? '1 Adresse kommt' : `${groups} Adressen kommen`} hier mehrfach vor, ${remove === 1 ? '1 Eintrag fällt' : `${remove} Einträge fallen`} weg. Wähle, welcher bleibt.`,
    duplicatesTimes: (count: number) => `${count}×`,
    duplicatesInWindow: (window: string) => `in ${window}`,
    duplicatesPlace: (place: number) => `Tab ${place}`,
    duplicatesInGroup: (group: string) => `in der Gruppe „${group}“`,
    duplicatesBelow: (tab: string) => `unter „${tab}“`,
    duplicatesChosen: 'gewähltes Fenster',
    duplicatesOpen: 'offen',
    duplicatesSaved: 'gespeichert',
    duplicatesMarked: 'Notiz, Favorit oder geht mit dem Fenster auf: bleibt',
    duplicatesKeep: (copy: number, copies: number, where: string, state: string) =>
      `Kopie ${copy} von ${copies} behalten, ${where}, ${state}`,
    duplicatesKeepNone:
      'Keinen behalten: alle löschen außer denen mit Notiz oder Favoritenmarke und denen, die mit ihrem Fenster aufgehen',
    duplicatesUndo: (count: number) =>
      count === 1 ? '1 doppelten Tab gelöscht' : `${count} doppelte Tabs gelöscht`,
    duplicatesHint:
      'Vor dem Löschen legt Tab-Bat ein Backup an, und Rückgängig holt alles zurück. Offene Doppel werden geschlossen. Einträge mit Notiz oder Favoritenmarke und Tabs, die mit ihrem Fenster aufgehen, bleiben immer.',
    cleanupAgeBefore: 'Gespeicherte Tabs, seit',
    cleanupAgeAfter: 'nicht benutzt',
    cleanupAge: (days: number): string =>
      days < 365
        ? `${Math.round(days / 30)} Monaten`
        : days === 365
          ? '1 Jahr'
          : `${days / 365} Jahren`,
    cleanupNothing: 'Kein gespeicherter Tab ist so alt. Nichts aufzuräumen.',
    cleanupFound: (tabs: number, windows: number) =>
      `${tabs === 1 ? '1 Tab' : `${tabs} Tabs`} in ${windows} Fenster${windows === 1 ? '' : 'n'}. Tabs in benannten Fenstern sind zunächst nicht ausgewählt.`,
    cleanupWhole: 'ganzes Fenster',
    cleanupLastUsed: (date: string) => `zuletzt ${date}`,
    cleanupSelectAll: 'Alle auswählen',
    cleanupSelectNone: 'Keine auswählen',
    cleanupUndatedTitle: (tabs: number) =>
      tabs === 1 ? 'Ohne Datum (1 Tab)' : `Ohne Datum (${tabs} Tabs)`,
    cleanupUndatedExplain:
      'Bei diesen weiß Tab-Bat nicht, wann sie zuletzt benutzt wurden, etwa nach einem Import aus einem älteren Export. Sie sind zunächst nicht ausgewählt. „Behalten“ lässt die Zeit ab heute laufen.',
    cleanupHint:
      '„Behalten“ lässt die ausgewählten Tabs gespeichert und schlägt sie erst wieder vor, wenn sie erneut so alt sind, gerechnet ab heute. Vor dem Löschen legt Tab-Bat ein Backup an, und Rückgängig holt alles zurück. Offene Tabs werden nie vorgeschlagen.',
    cleanupKeep: (count: number) => `Behalten (${count})`,
    cleanupKeepTitle: 'Erst wieder vorschlagen, wenn sie erneut so alt sind, gerechnet ab heute',
    cleanupShowTitle: 'Im Baum zeigen',
    cleanupShowIn: (name: string) => `„${name}“ im Baum zeigen`,
    duplicatesShow: (copy: number, copies: number, where: string) =>
      `Kopie ${copy} von ${copies}, ${where}, im Baum zeigen`,
    cleanupAway: 'Das Aufräumen ist unterbrochen. Was du angehakt hast, bleibt.',
    cleanupAwaySaid:
      'Das Aufräumen ist unterbrochen. Was du angehakt hast, bleibt. Der Knopf „Zurück zum Aufräumen“ in der Werkzeugleiste holt es zurück.',
    cleanupBack: 'Zurück zum Aufräumen',
    cleanupEnd: 'Aufräumen beenden',
    cleanupDelete: (count: number) => `Löschen (${count})`,
    cleanupUndo: (count: number) => (count === 1 ? '1 Tab aufgeräumt' : `${count} Tabs aufgeräumt`),
    cleanupSuggestion: (count: number) =>
      count === 1
        ? '1 gespeicherter Tab wurde lange nicht benutzt.'
        : `${count} gespeicherte Tabs wurden lange nicht benutzt.`,
    cleanupShow: 'Ansehen …',
    menu: 'Menü',
    export: 'Exportieren',
    exportBookmarks: 'Als Lesezeichen exportieren',
    exportBookmarksTitle:
      'Eine Lesezeichen-Datei (HTML), die Browser, OneTab und Session Buddy importieren können, für den Umzug in ein anderes Programm. Sie enthält nur Adressen und Titel. Private Listen, Notizen außerhalb von Tabs, Verschachtelung, Gruppenfarben und Favoritenmarken fehlen darin. Für eine vollständige Kopie nimm Exportieren.',
    bookmarksFolder: (date: string) => `Tab-Bat ${date}`,
    bookmarksArchive: 'Archiv',
    import: 'Importieren …',
    autoBackupsMenu: 'Automatische Backups …',
    backupNow: 'Jetzt sichern',
    linkOpenWindowsTitle:
      'Offene Fenster, deren Tabs eindeutig zu einem gespeicherten Fenster passen (mindestens die Hälfte der Seiten), werden zu diesem, zum Beispiel nach einem Import. Im Zweifel bleiben sie, wie sie sind',
    linkOpenWindows: 'Offene Fenster mit gespeicherten verknüpfen',
    saveDiagnostics: 'Diagnose-Protokoll speichern …',
    settingsMenu: 'Einstellungen …',
    autoBackups: 'Automatische Backups',
    backupsExplain: (minutes: number) =>
      `Tab-Bat sichert alle Listen ${
        minutes % 1440 === 0
          ? minutes === 1440
            ? 'einmal am Tag'
            : `alle ${minutes / 1440} Tage`
          : minutes % 60 === 0
            ? minutes === 60
              ? 'stündlich'
              : `alle ${minutes / 60} Stunden`
            : `alle ${minutes} Minuten`
      } und bei jedem Browser-Start. Wiederherstellen fügt die Fenster des Backups als gespeicherte Fenster hinzu, jedes in die Liste, in der es war, und überschreibt nichts. Private Listen gehen nur in sich selbst zurück.`,
    exportFailed:
      'Export fehlgeschlagen, weil der Hintergrunddienst nicht geantwortet hat. Es wurde nichts gespeichert. Versuch es gleich noch einmal.',
    exportLeftOut: (count: number) =>
      count === 1
        ? 'Ohne 1 private Liste exportiert, weil ihr Schlüssel nicht auf diesem Gerät ist. Eine private Liste kommt nie unverschlüsselt in eine Datei. Gib ihren Schlüssel unter „Einer privaten Liste beitreten“ ein und exportiere noch einmal.'
        : `Ohne ${count} private Listen exportiert, weil ihre Schlüssel nicht auf diesem Gerät sind. Eine private Liste kommt nie unverschlüsselt in eine Datei. Gib ihre Schlüssel unter „Einer privaten Liste beitreten“ ein und exportiere noch einmal.`,
    backupsNoAnswer:
      'Keine Antwort vom Hintergrunddienst. Läuft eine ältere Version von Tab-Bat? Dann hilft ein Neustart des Browsers.',
    loading: 'Lade …',
    noBackups: 'Noch keine Backups.',
    backupBeforeUpdate: (version: string | undefined) =>
      version === undefined ? 'vor einem Update' : `vor dem Update auf ${version}`,
    restoreBackup: 'Hinzufügen',
    downloadBackup: 'Herunterladen',
    downloadBackupTitle: 'Dieses Backup als Datei speichern',
    locationBackupsMenu: 'Backup aus einem Speicherort …',
    locationBackups: 'Backups in den Speicherorten',
    locationBackupsExplain: (kept: number) =>
      `Jeder Speicherort hebt von jedem Gerät, das ihn nutzt, ein Backup am Tag auf, die letzten ${kept}. Hinzufügen holt die Fenster eines Backups als gespeicherte Fenster zurück, jedes in die Liste, in der es war, und überschreibt nichts. Private Listen gehen nur in sich selbst zurück.`,
    locationNoBackups: 'Dort gibt es noch keine Backups.',
    locationUnreadable: (reason: string) => `Nicht alles ließ sich lesen. ${reason}`,
    locationDevice: (name: string | undefined, self: boolean, id: string) =>
      self
        ? name
          ? `${name} (dieses Gerät)`
          : 'Dieses Gerät'
        : (name ?? `Gerät ${id.slice(0, 8)}`),
    locationDeviceOf: (name: string | undefined, self: boolean, id: string) =>
      self
        ? name
          ? `${name} (dieses Gerät)`
          : 'diesem Gerät'
        : (name ?? `Gerät ${id.slice(0, 8)}`),
    plainBackupTitle: 'Ein Backup hinzufügen, das nicht verschlüsselt ist?',
    plainBackupText: (device: string, date: string) =>
      `Das Backup von ${device} vom ${date} ist nicht verschlüsselt, sein Speicherort inzwischen aber schon. Das ist normal bei einem Backup aus der Zeit, bevor der Speicherort seinen Schlüssel bekam. Jemand ohne den Schlüssel kann es aber auch dort abgelegt haben, mit beliebigem Namen und Datum, und dann sind die Fenster darin nicht deine. Tab-Bat kann das nicht unterscheiden. Füge es also nur hinzu, wenn du weißt, woher es stammt. Hinzufügen überschreibt nichts, und du kannst es rückgängig machen.`,
    plainBackupAdd: 'Backup hinzufügen',
    locationBackupAdd: (device: string, date: string) =>
      `Hinzufügen: das Backup von ${device} vom ${date}`,
    locationBackupsFound: (count: number) =>
      count === 0
        ? 'Keine Backups gefunden.'
        : count === 1
          ? '1 Backup gefunden.'
          : `${count} Backups gefunden.`,

    archive: 'Archiv',
    archiveKeepsAll: 'behält alle geschlossenen Fenster',
    archiveOff: 'ist abgeschaltet',
    archiveKeepsLast: (count: number) =>
      count === 1
        ? 'behält das letzte geschlossene Fenster'
        : `behält die letzten ${count} geschlossenen Fenster`,
    settings: 'Einstellungen',
    archiveEmptyHint:
      'Unbenannte Fenster, die im Browser geschlossen werden, landen hier, so viele, wie das Archiv behält. Benannte Fenster und Favoriten bleiben oben in der Liste. „Ins Archiv verschieben“ im Kontextmenü eines Fensters legt jedes Fenster hier ab. Du kannst es auch hierher ziehen.',
    clearHistory: 'Verlauf leeren',
    clearHistoryConfirm: 'Verlauf der Schritte leeren?',
    clearHistoryText:
      'Tab-Bat vergisst alle Schritte zum Rückgängigmachen und zum Wiederholen. Deine Fenster und Tabs bleiben, wie sie sind. Das lässt sich nicht rückgängig machen.',
    clearThisHistory: 'Diesen Verlauf leeren',
    clearNormalHistoryText:
      'Tab-Bat vergisst die Schritte zum Rückgängigmachen und zum Wiederholen, aber nicht die privater Fenster. Deine Fenster und Tabs bleiben, wie sie sind. Das lässt sich nicht rückgängig machen.',
    clearPrivateHistoryConfirm: 'Verlauf privater Fenster leeren?',
    clearPrivateHistoryText:
      'Tab-Bat vergisst die Schritte privater Fenster zum Rückgängigmachen und zum Wiederholen. Deine Fenster und Tabs bleiben, wie sie sind, alle anderen Schritte auch. Das lässt sich nicht rückgängig machen.',

    clearArchive: 'Archiv leeren',
    clearArchiveConfirm: (count: number) =>
      count === 1
        ? 'Das archivierte Fenster löschen?'
        : `Alle ${count} archivierten Fenster löschen?`,
    clearArchiveUndo: (kept: number, count: number) =>
      (kept === 0
        ? ''
        : kept === 1
          ? `${count === 1 ? 'Es' : 'Eines davon'} hat einen Namen, eine Markierung oder eine Notiz. `
          : `${kept} davon haben einen Namen, eine Markierung oder eine Notiz. `) +
      `Rückgängig (Strg+Z) holt ${count === 1 ? 'es' : 'sie'} zurück.`,
    archivePerList: 'behält so viele geschlossene Fenster, wie bei jeder Liste eingestellt',

    importTitle: 'Importieren',
    importFromTabsOutliner: 'Aus Tabs Outliner importieren',
    importFromBookmarks: 'Lesezeichen importieren',
    importFromOneTab: 'Aus OneTab importieren',
    importFromSessionBuddy: 'Aus Session Buddy importieren',
    importAddresses: 'Adressen importieren',
    importSkippedLines: (count: number) =>
      `Tab-Bat überspringt ${plural(count, 'Zeile', 'Zeilen')}, die es nicht importiert (zum Beispiel ohne Adresse oder mit besonderer Adresse).`,
    importSkippedOneTabHtml: (count: number) =>
      `Tab-Bat überspringt ${count === 1 ? '1 Eintrag, den' : `${count} Einträge, die`} es nicht importiert (zum Beispiel Tabs mit besonderer Adresse oder des Tab-Bat-Fensters).`,
    importSkippedSessionBuddy: (count: number) =>
      `Tab-Bat überspringt ${count === 1 ? '1 Tab, den' : `${count} Tabs, die`} es nicht importiert (zum Beispiel aus privaten Fenstern, mit besonderer Adresse oder des Tab-Bat-Fensters).`,
    importSkippedBookmarks: (count: number) =>
      `Tab-Bat überspringt ${plural(count, 'Bookmarklet oder besondere Adresse', 'Bookmarklets oder besondere Adressen')}.`,
    importExplain: (fileName: string, windows: number) =>
      `${fileName}: ${windows} Fenster. Ausgewählte Fenster kommen als gespeicherte Fenster dazu, es wird nichts überschrieben. Fenster, die es schon gibt (gleiche Tabs), kommen nicht doppelt dazu. Sie bekommen nur, was fehlt, etwa die Position. Ist ein Fenster gerade offen, wird es mit dem offenen verknüpft.`,
    importSkipped: (count: number) =>
      `${count} ${count === 1 ? 'unbekannter Eintrag ohne Adresse wird' : 'unbekannte Einträge ohne Adresse werden'} übersprungen. Was darin steckt, wird trotzdem übernommen.`,
    filterWindows: 'Fenster filtern',
    selectAll: 'Alle',
    selectNone: 'Keine',
    wasOpen: ', war offen',
    noWindowMatches: 'Kein Fenster passt zum Filter.',
    replaceAll: 'Vorher alles in Tab-Bat löschen',
    replaceHint: (shared: boolean) =>
      `Alle Fenster, Tabs, Notizen und Abschnitte gehen weg und werden durch den Import ersetzt${shared ? ', auch auf deinen anderen Geräten' : ''}. Offene Fenster bleiben offen und verknüpfen sich mit den importierten.`,
    selectedCount: (windows: number, tabs: number) =>
      `${windows} Fenster, ${plural(tabs, 'Tab', 'Tabs')} ausgewählt`,
    replaceAndImport: 'Ersetzen und importieren',
    importButton: 'Importieren',
    importKeepLists: 'Jedes in seine Liste (wird angelegt, falls sie fehlt)',
    importSealed: (count: number) =>
      `${count === 1 ? '1 private Liste in dieser Datei ist' : `${count} private Listen in dieser Datei sind`} verschlüsselt. Gib die Schlüssel dazu ein (TBK-…), einen pro Zeile, oder lass das Feld leer, dann nimmt Tab-Bat die Schlüssel auf diesem Gerät:`,
    importPassphrase:
      'Die Kopie einer privaten Liste, beim Verlassen mit einer Passphrase versiegelt. Die Passphrase:',
    importUnseal: 'Öffnen',
    importOnlySealed: (file: string) =>
      `„${file}“ enthält nur private Listen. Öffne sie unten, um ihre Fenster auszuwählen.`,
    importUnsealHint: 'Öffnet sie, damit sich ihre Fenster wie die anderen auswählen lassen.',
    importUnsealFailed: 'Tab-Bat hat nicht geantwortet. Versuch es noch einmal.',
    importOpened: (lists: number, windows: number) =>
      `${lists === 1 ? '1 private Liste' : `${lists} private Listen`} geöffnet: ${windows === 1 ? '1 Fenster' : `${windows} Fenster`}.`,
    importStorageKeyTitle: 'Backup aus einem Speicherort',
    importStorageKeyMissing:
      'Dieses Backup ist mit dem Schlüssel seines Speicherorts verschlüsselt, und auf diesem Gerät liegt kein Schlüssel. Gib den Schlüssel ein (TBK-…). Er wird nur für diese Datei verwendet.',
    importStorageKeyOther:
      'Dieses Backup ist mit einem anderen Schlüssel verschlüsselt als dem auf diesem Gerät. Gib den Schlüssel des Speicherorts ein, aus dem es stammt (TBK-…). Er wird nur für diese Datei verwendet.',
    importStorageKeyWrong:
      'Dieser Schlüssel öffnet das Backup nicht. Prüfe, ob es der Schlüssel des Speicherorts ist, aus dem die Datei stammt, und gib ihn noch einmal ein.',
    importStorageKeyLabel: 'Schlüssel des Speicherorts',
    importStorageKeyPassphrase:
      'Nutzt der Speicherort eine Passphrase, gib stattdessen die Passphrase ein.',
    importStorageKeyOrPassphrase: 'Schlüssel oder Passphrase des Speicherorts',
    importStillLocked: (count: number) =>
      count === 1
        ? '1 private Liste ließ sich mit dem Eingegebenen nicht öffnen.'
        : `${count} private Listen ließen sich mit dem Eingegebenen nicht öffnen.`,
    importPrivateList: 'Private Liste',
    importLockedList:
      'Verschlüsselt. Die Fenster erscheinen, sobald ihr Schlüssel die Liste unten öffnet.',
    importInto: 'Importieren in',
    replaceTitle: 'Alles durch den Import ersetzen?',
    replaceAction: 'Alles ersetzen',
    replaceConfirm: (shared: readonly string[]) =>
      'Alles in Tab-Bat wird gelöscht und durch den Import ersetzt. ' +
      (shared.length > 0
        ? `Es verschwindet auch auf deinen anderen Geräten, in ${shared.length === 1 ? 'der Liste' : 'diesen Listen'}: ${shared.map((name) => `„${name}“`).join(', ')}. `
        : '') +
      'Vorher legt Tab-Bat ein automatisches Backup an, und Rückgängig holt alles zurück.',
  },
});
