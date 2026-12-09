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
        ? 'The browser cannot move tabs into private windows: open ones close and open again privately, so they load anew.'
        : 'The browser cannot move tabs out of private windows: open ones close and open again in normal windows, so they load anew. From then on they are in the browser history, and the private session (logins, cookies) does not come along.') +
      (ephemeral ? ' The private windows are never saved: closed, these entries are gone.' : ''),
    keptNowhereTitle: 'Move into the private windows?',
    keptNowhereText:
      'These entries leave a saved list. The private windows are never saved: closed, they are gone. Open tabs stay open, nothing loads anew.',
    acrossNoAsk: 'Understood, do not ask again',
    acrossButton: 'Move and reload',
    keptNowhereButton: 'Move',
    leaveTitle: (copy: boolean): string =>
      copy ? 'Copy out of a private list?' : 'Move out of a private list?',
    leaveText: (names: readonly string[], copy: boolean) =>
      `${copy ? 'The copies leave' : 'These entries leave'} the private ${names.length === 1 ? 'list' : 'lists'} ${names.map((name) => `“${name}”`).join(', ')}: from then on they are stored and synced with the list they go to, without the key of the private list.`,
    leavePrivateWindowsText: (copy: boolean) =>
      `${copy ? 'The copies leave' : 'These entries leave'} the private windows, which keep nothing: from then on they are stored and synced with the list they go to.`,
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
    confirmOpenButton: 'Open',
    cleanupMenu: 'Clean up …',
    cleanupTitle: 'Clean up',
    cleanupOldTab: 'Old tabs',
    cleanupDuplicatesTab: 'Duplicate tabs',
    duplicatesWithQuery: 'Addresses that differ after “?” are different',
    duplicatesNothing: 'No address is in the tree twice. Nothing to clean up.',
    duplicatesFound: (groups: number, remove: number) =>
      `${groups === 1 ? '1 address' : `${groups} addresses`} more than once; ${remove === 1 ? '1 entry goes' : `${remove} entries go`}. Pick the one to keep.`,
    duplicatesTimes: (count: number) => `${count}×`,
    duplicatesOpen: 'open',
    duplicatesSaved: 'saved',
    duplicatesMarked: 'note or favorite: stays',
    duplicatesKeep: (copy: number, copies: number, where: string, state: string) =>
      `Keep copy ${copy} of ${copies}, in ${where}, ${state}`,
    duplicatesKeepNone: 'Keep none: delete all (with a note or favorite mark they stay)',
    duplicatesUndo: (count: number) =>
      count === 1 ? '1 duplicate tab deleted' : `${count} duplicate tabs deleted`,
    duplicatesHint:
      'Before deleting, Tab-Bat saves a backup, and Undo brings everything back. Open duplicates are closed. Entries with a note or a favorite mark always stay.',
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
      'Nobody knows when these were used last, for example after an import from an older export. Not selected at first; “Keep” starts counting from today.',
    cleanupHint:
      '“Keep” leaves the selected tabs saved and suggests them again only when they are this old once more, counted from today. Before deleting, Tab-Bat saves a backup, and Undo brings everything back. Open tabs are never suggested.',
    cleanupKeep: (count: number) => `Keep (${count})`,
    cleanupKeepTitle: 'Not suggested again until they are old once more, counted from today',
    cleanupShowTitle: 'Show in the tree',
    cleanupShowIn: (name: string) => `Show “${name}” in the tree`,
    duplicatesShow: (copy: number, copies: number, where: string) =>
      `Show copy ${copy} of ${copies}, in ${where}, in the tree`,
    cleanupAway: 'Clean-up is paused; what you ticked is kept.',
    cleanupAwaySaid:
      'Clean-up is paused; what you ticked is kept. “Back to clean-up”, a button in the toolbar, brings it back.',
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
      'A bookmark file (HTML) that browsers, OneTab and Session Buddy can import, for moving to another program. It holds addresses and titles only: no private lists, notes outside tabs, nesting, group colors or favorite marks. For a complete copy use Export.',
    bookmarksFolder: (date: string) => `Tab-Bat ${date}`,
    bookmarksArchive: 'Archive',
    import: 'Import …',
    autoBackupsMenu: 'Automatic backups …',
    backupNow: 'Back up now',
    linkOpenWindowsTitle:
      'Open windows whose tabs clearly match a saved window (at least half of the pages) become that window, for example after an import; when in doubt they stay as they are',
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
      } and at every browser start. Restoring adds the windows of the backup as saved windows, each into the list it was in; nothing is overwritten. Private lists only go back into themselves.`,
    exportFailed:
      'Export failed: no answer from the background service. Nothing was saved; please try again in a moment.',
    exportLeftOut: (count: number) =>
      count === 1
        ? 'Exported without 1 private list: its key is not on this device, and a private list never goes into a file in the clear. Enter its key under “Join a private list” and export again.'
        : `Exported without ${count} private lists: their keys are not on this device, and a private list never goes into a file in the clear. Enter their keys under “Join a private list” and export again.`,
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
      `Each storage location keeps a backup of every device that uses it, one a day, the last ${kept}. Adding puts the windows of a backup back as saved windows, each into the list it was in; nothing is overwritten. Private lists only go back into themselves.`,
    locationNoBackups: 'No backups there yet.',
    locationUnreadable: (reason: string) => `Not everything could be read. ${reason}`,
    locationDevice: (name: string | undefined, self: boolean, id: string) =>
      self
        ? name
          ? `${name} (this device)`
          : 'This device'
        : (name ?? `Device ${id.slice(0, 8)}`),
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
      'Unnamed windows closed in the browser end up here, as many as the archive keeps. Named and favorite windows stay at the top of the list.',
    clearArchive: 'Clear archive',
    clearArchiveConfirm: (count: number) =>
      count === 1 ? 'Delete the archived window?' : `Delete all ${count} archived windows?`,
    clearArchiveUndo: 'Undo (Ctrl+Z) brings them back.',
    archivePerList: 'keeps as many closed windows as set at each list',

    importTitle: 'Import',
    importFromTabsOutliner: 'Import from Tabs Outliner',
    importFromBookmarks: 'Import bookmarks',
    importFromOneTab: 'Import from OneTab',
    importFromSessionBuddy: 'Import from Session Buddy',
    /** A text file with only addresses, one per line, from no program in particular. */
    importAddresses: 'Import addresses',
    importSkippedLines: (count: number) =>
      `${plural(count, 'line is', 'lines are')} skipped that Tab-Bat does not import (without an address or with a special address, for example).`,
    importSkippedOneTabHtml: (count: number) =>
      `${plural(count, 'entry is', 'entries are')} skipped that Tab-Bat does not import (tabs with a special address or of the Tab-Bat window, for example).`,
    importSkippedSessionBuddy: (count: number) =>
      `${plural(count, 'tab is', 'tabs are')} skipped that Tab-Bat does not import (from private windows, with a special address or of the Tab-Bat window, for example).`,
    importSkippedBookmarks: (count: number) =>
      `${plural(count, 'bookmarklet or special address is', 'bookmarklets or special addresses are')} skipped.`,
    importExplain: (fileName: string, windows: number) =>
      `${fileName}: ${plural(windows, 'window', 'windows')}. Selected windows are added as saved windows; nothing is overwritten. Windows that already exist (same tabs) are not added twice: they only get what is missing, such as the position. A window that is open right now is linked to the open one.`,
    importSkipped: (count: number) =>
      `${plural(count, 'unknown entry without an address is', 'unknown entries without an address are')} skipped; what is inside is still imported.`,
    filterWindows: 'Filter windows',
    selectAll: 'All',
    selectNone: 'None',
    wasOpen: ', was open',
    noWindowMatches: 'No window matches the filter.',
    replaceAll: 'Delete everything in Tab-Bat first',
    replaceHint:
      'All windows, tabs, notes and sections are removed and replaced by the import. Open windows stay open and link to the imported ones.',
    selectedCount: (windows: number, tabs: number) =>
      `${plural(windows, 'window', 'windows')}, ${plural(tabs, 'tab', 'tabs')} selected`,
    replaceAndImport: 'Replace and import',
    importButton: 'Import',
    importKeepLists: 'Each into its list (made if missing)',
    importSealed: (count: number) =>
      `${count === 1 ? '1 private list' : `${count} private lists`} in this file, encrypted. Their keys (TBK-…), one per line; empty: the keys on this device:`,
    importPassphrase:
      'A private list taken along when leaving it, sealed with a passphrase. The passphrase:',
    importUnseal: 'Open',
    importOnlySealed: (file: string) =>
      `“${file}” holds only private lists. Open them below to choose their windows.`,
    importUnsealHint: 'Opens them, to choose their windows like the others.',
    importUnsealFailed: 'Tab-Bat did not answer. Try again.',
    importOpened: (lists: number, windows: number) =>
      `${lists === 1 ? '1 private list' : `${lists} private lists`} opened: ${windows === 1 ? '1 window' : `${windows} windows`}, selected.`,
    importStorageKeyTitle: 'Backup from a storage location',
    importStorageKeyMissing:
      'This backup is encrypted with the key of its storage location, and this device has no key. Enter the key (TBK-…); it is used for this file only.',
    importStorageKeyOther:
      'This backup is encrypted with another key than the one on this device. Enter the key of the storage location it comes from (TBK-…); it is used for this file only.',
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
    importLockedList: 'Encrypted: its windows show once its key opens it below.',
    importInto: 'Import into',
    replaceTitle: 'Replace everything with the import?',
    replaceAction: 'Replace everything',
    replaceConfirm:
      'Everything in Tab-Bat is deleted and replaced with the import. An automatic backup is made first; Undo brings everything back.',
  },
  de: {
    confirmOpenTitle: (count: number) => `${plural(count, 'Tab', 'Tabs')} auf einmal öffnen?`,
    acrossTitle: (toPrivate: boolean) =>
      toPrivate ? 'In private Fenster verschieben?' : 'Aus privaten Fenstern verschieben?',
    acrossText: (toPrivate: boolean, ephemeral: boolean) =>
      (toPrivate
        ? 'Der Browser kann Tabs nicht in private Fenster verschieben: Offene schließen sich und gehen privat neu auf, sie laden also neu.'
        : 'Der Browser kann Tabs nicht aus privaten Fenstern verschieben: Offene schließen sich und gehen in normalen Fenstern neu auf, sie laden also neu. Ab dann stehen sie im Verlauf, und die private Sitzung (Anmeldungen, Cookies) kommt nicht mit.') +
      (ephemeral
        ? ' Die privaten Fenster werden nie gespeichert: Geschlossen sind diese Einträge weg.'
        : ''),
    keptNowhereTitle: 'In die privaten Fenster verschieben?',
    keptNowhereText:
      'Diese Einträge verlassen eine gespeicherte Liste. Die privaten Fenster werden nie gespeichert: Geschlossen sind sie weg. Offene Tabs bleiben offen, nichts lädt neu.',
    acrossNoAsk: 'Verstanden, nicht mehr fragen',
    acrossButton: 'Verschieben und neu laden',
    keptNowhereButton: 'Verschieben',
    leaveTitle: (copy: boolean): string =>
      copy ? 'Aus einer privaten Liste kopieren?' : 'Aus einer privaten Liste verschieben?',
    leaveText: (names: readonly string[], copy: boolean) =>
      `${copy ? 'Die Kopien verlassen' : 'Diese Einträge verlassen'} die ${names.length === 1 ? 'private Liste' : 'privaten Listen'} ${names.map((name) => `„${name}“`).join(', ')}: Ab dann werden sie mit der Liste gespeichert und abgeglichen, in die sie kommen, ohne den Schlüssel der privaten Liste.`,
    leavePrivateWindowsText: (copy: boolean) =>
      `${copy ? 'Die Kopien verlassen' : 'Diese Einträge verlassen'} die privaten Fenster, die nichts behalten: Ab dann werden sie mit der Liste gespeichert und abgeglichen, in die sie kommen.`,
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
    confirmOpenButton: 'Öffnen',
    cleanupMenu: 'Aufräumen …',
    cleanupTitle: 'Aufräumen',
    cleanupOldTab: 'Alte Tabs',
    cleanupDuplicatesTab: 'Doppelte Tabs',
    duplicatesWithQuery: 'Adressen, die sich nach „?“ unterscheiden, sind verschieden',
    duplicatesNothing: 'Keine Adresse steht doppelt im Baum. Nichts aufzuräumen.',
    duplicatesFound: (groups: number, remove: number) =>
      `${groups === 1 ? '1 Adresse' : `${groups} Adressen`} mehrfach; ${remove === 1 ? '1 Eintrag geht' : `${remove} Einträge gehen`}. Wähle, welcher bleibt.`,
    duplicatesTimes: (count: number) => `${count}×`,
    duplicatesOpen: 'offen',
    duplicatesSaved: 'gespeichert',
    duplicatesMarked: 'Notiz oder Favorit: bleibt',
    duplicatesKeep: (copy: number, copies: number, where: string, state: string) =>
      `Kopie ${copy} von ${copies} behalten, in ${where}, ${state}`,
    duplicatesKeepNone: 'Keinen behalten: alle löschen (mit Notiz oder Favoritenmarke bleiben sie)',
    duplicatesUndo: (count: number) =>
      count === 1 ? '1 doppelten Tab gelöscht' : `${count} doppelte Tabs gelöscht`,
    duplicatesHint:
      'Vor dem Löschen legt Tab-Bat ein Backup an, und Rückgängig holt alles zurück. Offene Doppel werden geschlossen. Einträge mit Notiz oder Favoritenmarke bleiben immer.',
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
      'Bei diesen weiß niemand, wann sie zuletzt benutzt wurden, etwa nach einem Import aus einem älteren Export. Zunächst nicht ausgewählt; „Behalten“ lässt die Zeit ab heute laufen.',
    cleanupHint:
      '„Behalten“ lässt die ausgewählten Tabs gespeichert und schlägt sie erst wieder vor, wenn sie erneut so alt sind, gerechnet ab heute. Vor dem Löschen legt Tab-Bat ein Backup an, und Rückgängig holt alles zurück. Offene Tabs werden nie vorgeschlagen.',
    cleanupKeep: (count: number) => `Behalten (${count})`,
    cleanupKeepTitle: 'Erst wieder vorschlagen, wenn sie erneut so alt sind, gerechnet ab heute',
    cleanupShowTitle: 'Im Baum zeigen',
    cleanupShowIn: (name: string) => `„${name}“ im Baum zeigen`,
    duplicatesShow: (copy: number, copies: number, where: string) =>
      `Kopie ${copy} von ${copies}, in ${where}, im Baum zeigen`,
    cleanupAway: 'Das Aufräumen ist unterbrochen; was du angehakt hast, bleibt.',
    cleanupAwaySaid:
      'Das Aufräumen ist unterbrochen; was du angehakt hast, bleibt. „Zurück zum Aufräumen“, ein Knopf in der Werkzeugleiste, holt es zurück.',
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
      'Eine Lesezeichen-Datei (HTML), die Browser, OneTab und Session Buddy importieren können, für den Umzug in ein anderes Programm. Sie enthält nur Adressen und Titel: keine privaten Listen, keine Notizen außerhalb von Tabs, keine Verschachtelung, Gruppenfarben oder Favoritenmarken. Für eine vollständige Kopie nimm Exportieren.',
    bookmarksFolder: (date: string) => `Tab-Bat ${date}`,
    bookmarksArchive: 'Archiv',
    import: 'Importieren …',
    autoBackupsMenu: 'Automatische Backups …',
    backupNow: 'Jetzt sichern',
    linkOpenWindowsTitle:
      'Offene Fenster, deren Tabs eindeutig zu einem gespeicherten Fenster passen (mindestens die Hälfte der Seiten), werden zu diesem, zum Beispiel nach einem Import; im Zweifel bleiben sie, wie sie sind',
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
      } und bei jedem Browser-Start. Wiederherstellen fügt die Fenster des Backups als gespeicherte Fenster hinzu, jedes in die Liste, in der es war; es wird nichts überschrieben. Private Listen gehen nur in sich selbst zurück.`,
    exportFailed:
      'Export fehlgeschlagen: keine Antwort vom Hintergrunddienst. Es wurde nichts gespeichert; bitte gleich noch einmal versuchen.',
    exportLeftOut: (count: number) =>
      count === 1
        ? 'Exportiert ohne 1 private Liste: Der Schlüssel dieser Liste ist nicht auf diesem Gerät, und eine private Liste kommt nie unverschlüsselt in eine Datei. Gib ihren Schlüssel unter „Einer privaten Liste beitreten“ ein und exportiere noch einmal.'
        : `Exportiert ohne ${count} private Listen: Die Schlüssel dieser Listen sind nicht auf diesem Gerät, und eine private Liste kommt nie unverschlüsselt in eine Datei. Gib ihre Schlüssel unter „Einer privaten Liste beitreten“ ein und exportiere noch einmal.`,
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
      `Jeder Speicherort hält von jedem Gerät, das ihn nutzt, ein Backup am Tag, die letzten ${kept}. Hinzufügen holt die Fenster eines Backups als gespeicherte Fenster zurück, jedes in die Liste, in der es war; es wird nichts überschrieben. Private Listen gehen nur in sich selbst zurück.`,
    locationNoBackups: 'Dort gibt es noch keine Backups.',
    locationUnreadable: (reason: string) => `Nicht alles ließ sich lesen. ${reason}`,
    locationDevice: (name: string | undefined, self: boolean, id: string) =>
      self
        ? name
          ? `${name} (dieses Gerät)`
          : 'Dieses Gerät'
        : (name ?? `Gerät ${id.slice(0, 8)}`),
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
      'Unbenannte Fenster, die im Browser geschlossen werden, landen hier, so viele, wie das Archiv behält. Benannte Fenster und Favoriten bleiben oben in der Liste.',
    clearArchive: 'Archiv leeren',
    clearArchiveConfirm: (count: number) =>
      count === 1
        ? 'Das archivierte Fenster löschen?'
        : `Alle ${count} archivierten Fenster löschen?`,
    clearArchiveUndo: 'Rückgängig (Strg+Z) holt sie zurück.',
    archivePerList: 'behält so viele geschlossene Fenster, wie bei jeder Liste eingestellt',

    importTitle: 'Importieren',
    importFromTabsOutliner: 'Aus Tabs Outliner importieren',
    importFromBookmarks: 'Lesezeichen importieren',
    importFromOneTab: 'Aus OneTab importieren',
    importFromSessionBuddy: 'Aus Session Buddy importieren',
    importAddresses: 'Adressen importieren',
    importSkippedLines: (count: number) =>
      `${count} ${count === 1 ? 'Zeile, die Tab-Bat nicht importiert, wird' : 'Zeilen, die Tab-Bat nicht importiert, werden'} übersprungen (zum Beispiel ohne Adresse oder mit besonderer Adresse).`,
    importSkippedOneTabHtml: (count: number) =>
      `${count} ${count === 1 ? 'Eintrag, den Tab-Bat nicht importiert, wird' : 'Einträge, die Tab-Bat nicht importiert, werden'} übersprungen (zum Beispiel Tabs mit besonderer Adresse oder des Tab-Bat-Fensters).`,
    importSkippedSessionBuddy: (count: number) =>
      `${count} ${count === 1 ? 'Tab, den Tab-Bat nicht importiert, wird' : 'Tabs, die Tab-Bat nicht importiert, werden'} übersprungen (zum Beispiel aus privaten Fenstern, mit besonderer Adresse oder des Tab-Bat-Fensters).`,
    importSkippedBookmarks: (count: number) =>
      `${count} ${count === 1 ? 'Bookmarklet oder besondere Adresse wird' : 'Bookmarklets oder besondere Adressen werden'} übersprungen.`,
    importExplain: (fileName: string, windows: number) =>
      `${fileName}: ${windows} Fenster. Ausgewählte Fenster kommen als gespeicherte Fenster dazu, es wird nichts überschrieben. Fenster, die es schon gibt (gleiche Tabs), kommen nicht doppelt: Sie ergänzen nur, was fehlt, etwa die Position. Ist ein Fenster gerade offen, wird es mit dem offenen verknüpft.`,
    importSkipped: (count: number) =>
      `${count} ${count === 1 ? 'unbekannter Eintrag ohne Adresse wird' : 'unbekannte Einträge ohne Adresse werden'} übersprungen; was darin steckt, wird trotzdem übernommen.`,
    filterWindows: 'Fenster filtern',
    selectAll: 'Alle',
    selectNone: 'Keine',
    wasOpen: ', war offen',
    noWindowMatches: 'Kein Fenster passt zum Filter.',
    replaceAll: 'Vorher alles in Tab-Bat löschen',
    replaceHint:
      'Alle Fenster, Tabs, Notizen und Abschnitte gehen weg und werden durch den Import ersetzt. Offene Fenster bleiben offen und verknüpfen sich mit den importierten.',
    selectedCount: (windows: number, tabs: number) =>
      `${windows} Fenster, ${plural(tabs, 'Tab', 'Tabs')} ausgewählt`,
    replaceAndImport: 'Ersetzen und importieren',
    importButton: 'Importieren',
    importKeepLists: 'Jedes in seine Liste (wird angelegt, falls sie fehlt)',
    importSealed: (count: number) =>
      `${count === 1 ? '1 private Liste' : `${count} private Listen`} in dieser Datei, verschlüsselt. Die Schlüssel dazu (TBK-…), einer pro Zeile; leer: die Schlüssel auf diesem Gerät:`,
    importPassphrase:
      'Eine private Liste, beim Verlassen mitgenommen und mit einer Passphrase versiegelt. Die Passphrase:',
    importUnseal: 'Öffnen',
    importOnlySealed: (file: string) =>
      `„${file}“ enthält nur private Listen. Öffne sie unten, um ihre Fenster auszuwählen.`,
    importUnsealHint: 'Öffnet sie, damit sich ihre Fenster wie die anderen auswählen lassen.',
    importUnsealFailed: 'Tab-Bat hat nicht geantwortet. Versuch es noch einmal.',
    importOpened: (lists: number, windows: number) =>
      `${lists === 1 ? '1 private Liste' : `${lists} private Listen`} geöffnet: ${windows === 1 ? '1 Fenster' : `${windows} Fenster`}, ausgewählt.`,
    importStorageKeyTitle: 'Backup aus einem Speicherort',
    importStorageKeyMissing:
      'Dieses Backup ist mit dem Schlüssel seines Speicherorts verschlüsselt, und auf diesem Gerät liegt kein Schlüssel. Gib den Schlüssel ein (TBK-…); er wird nur für diese Datei verwendet.',
    importStorageKeyOther:
      'Dieses Backup ist mit einem anderen Schlüssel verschlüsselt als dem auf diesem Gerät. Gib den Schlüssel des Speicherorts ein, aus dem es stammt (TBK-…); er wird nur für diese Datei verwendet.',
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
      'Verschlüsselt: Die Fenster erscheinen, sobald ihr Schlüssel die Liste unten öffnet.',
    importInto: 'Importieren in',
    replaceTitle: 'Alles durch den Import ersetzen?',
    replaceAction: 'Alles ersetzen',
    replaceConfirm:
      'Alles in Tab-Bat wird gelöscht und durch den Import ersetzt. Vorher entsteht ein automatisches Backup; Rückgängig holt alles zurück.',
  },
});
