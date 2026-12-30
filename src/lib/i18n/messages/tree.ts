import type { OverviewCounts } from '@/lib/tree/overview';
import { defineMessages } from '../define';

/** The tree view: toolbar, search, notices and the undo labels of the tree's own actions. */
export default defineMessages({
  en: {
    // The step's label on a line of its own: it has a colon of its own ("Moved: “Work”").
    undoTitle: (label: string) => `Undo (Ctrl+Z)\n${label}`,
    nothingToUndo: 'Nothing to undo',
    undo: 'Undo',
    undoPrivateTitle: (label: string) => `Undo in private windows (Ctrl+Z)\n${label}`,
    nothingToUndoPrivate: 'Nothing to undo in private windows',
    undoPrivate: 'Undo in private windows',
    syncOk: (time: string) => `Last synced ${time}. Click: storage location settings`,
    syncRunning: 'Syncing … Click: storage location settings',
    syncOkNever: 'Sync set up, not synced yet. Click: storage location settings',
    syncError: (lines: readonly string[]) =>
      ['Sync problem.', ...lines, 'Click: storage location settings'].join('\n'),
    redoTitle: (label: string) => `Redo (Ctrl+Y)\n${label}`,
    nothingToRedo: 'Nothing to redo',
    redo: 'Redo',
    redoPrivateTitle: (label: string) => `Redo in private windows (Ctrl+Y)\n${label}`,
    nothingToRedoPrivate: 'Nothing to redo in private windows',
    redoPrivate: 'Redo in private windows',
    // Only a screen reader hears these, when the entry chosen changes the history in use.
    undoAreaPrivate: 'Undo and Redo are now for private windows.',
    undoAreaNormal: 'Undo and Redo are now for everything but private windows.',
    profileLabel: 'Profile: ',
    history: 'Undo history',
    historyTitle: 'Undo history: take back several steps at once',
    historyNow: 'Now',
    historyOlder: 'Older',
    historyUndo: 'Steps to undo',
    historyRedo: 'Steps to redo',
    historyUndoTo: (label: string, count: number) =>
      count === 1 ? `Undo this step\n${label}` : `Undo ${count} steps, up to this one\n${label}`,
    historyRedoTo: (label: string, count: number) =>
      count === 1 ? `Redo this step\n${label}` : `Redo ${count} steps, up to this one\n${label}`,
    historyNormal: 'Normal',
    historyPrivate: (count: number) => `Private (${count})`,
    historyNone: 'No steps',
    historyKept: (max: number) =>
      `Tab-Bat keeps the last ${max} steps to undo and to redo, until the browser closes.`,
    historyKeptPrivate: (max: number) =>
      `Tab-Bat keeps the last ${max} steps here, until the last private window closes. While no Tab-Bat window is open, they may go earlier.`,
    showActiveTitle:
      'Show the active tab in the tree · Shift+click: follow it from now on (on/off)',
    showActive: 'Show active tab',
    showActiveFollowing: 'Show active tab; the tree follows it',
    followTitle: 'The tree follows the active tab',
    followOff: 'The tree no longer follows the active tab',
    closeAllTitle: 'Closes all windows. They stay saved, except those under “Private windows”.',
    closeAll: 'Close all windows and keep them',
    closeAllQuit: 'Close all windows, keep them and quit',
    closeAllQuitTitle:
      'Closes all windows, then Tab-Bat too, and the browser quits. The windows stay saved, except those under “Private windows”. If Chrome may run apps in the background, the browser keeps running unseen. On a Mac, quit it with ⌘Q.',
    searchPlaceholder: 'Search (Ctrl+F)',
    searchLabel: 'Search tabs and windows',
    matches: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
    closeNotice: 'Close notice',
    gettingTitles: (done: number, total: number) =>
      total === 1 ? 'Getting the title …' : `Getting titles: ${done} of ${total}`,
    stopTitles: 'Stop',
    titlesRunning: (total: number) =>
      total === 1 ? 'Getting the title' : `Getting the titles of ${total} tabs`,
    settingsWaiting: (count: number) =>
      count === 1
        ? 'A setting from another device is waiting for you. Tab-Bat did not take it over by itself.'
        : `${count} settings from another device are waiting for you. Tab-Bat did not take them over by itself.`,
    settingsWaitingShow: 'Show',
    listsArrived: (count: number) =>
      count === 1
        ? 'A list from another device arrived here as “Not loaded”. It shows nothing in the tree until you load it under Settings → Lists.'
        : `${count} lists from other devices arrived here as “Not loaded”. They show nothing in the tree until you load them under Settings → Lists.`,
    listsArrivedShow: 'Show',
    startWindowClosed:
      'Tab-Bat closed the browser’s empty start window. To keep it, switch off “Close the browser’s empty start window” in the settings.',
    startWindowClosedSetting: 'Settings',
    containersOffer:
      'Some of your tabs are in Firefox containers. Should saved tabs open in their container again when you open them?',
    containersOfferOn: 'Open in their containers',
    containersOn:
      'Saved tabs now open in their container. You can switch this off in Settings → Clicking and opening.',
    containersNotOn:
      'Firefox did not allow it. You can switch it on in Settings → Clicking and opening → “Open saved tabs in their Firefox container”.',
    connecting: 'Connecting …',
    noAnswer:
      'The background of Tab-Bat does not answer. Text you enter here is kept while this view stays open. Nothing else can be changed, opened or closed until it answers. If this message stays, restarting the browser may help, but text still waiting is lost.',
    backgroundStopped:
      'The background of Tab-Bat stopped while it was working. Check whether your last change is in the tree.',
    notDone:
      'The background of Tab-Bat did not answer in time. Except for text you entered, what you did meanwhile was not done.',
    notSent: 'Tab-Bat could not pass on what you did last, so it was not done. Try again.',
    nothingFound: 'Nothing found.',
    noWindowsBefore: 'No windows. Press ',
    noWindowsAfter: ' to add a note.',
    treeLabel: 'Windows and tabs',
    undoOpen: 'Open',
    undoClosed: (count: number) => (count === 1 ? '1 entry closed' : `${count} entries closed`),
    undoDeleted: (count: number) => (count === 1 ? '1 entry deleted' : `${count} entries deleted`),
    undoClosedOrDeleted: (count: number) =>
      count === 1 ? '1 entry closed or deleted' : `${count} entries closed or deleted`,
    undoMergeWindows: 'Merge windows',
    undoMove: 'Move',
    undoCopy: 'Copy',
    mainList: 'My list',
    privateList: 'Private windows',
    lockSuggestNext:
      'Opens one by one only. Pinned tabs and tabs marked “Open with the window” open with it. Work through it tab by tab: after its last open tab, open the next one?',
    lockSuggestNextButton: 'Yes, tab by tab',
    lockStartTabs:
      'Opens one by one only. Pinned tabs and tabs marked “Open with the window” open with it.',
    privateWindowsHint: 'Private windows: kept in memory only, never saved',
    privateListHint: 'Private list: only devices with its key see it',
    privateListOpensHint:
      'Private list: only devices with its key see it, and its windows open as private windows',
    readOnlyMatches: (count: number) => `${count} read only`,
    clearSearch: 'Clear the search (Esc)',
    clearSearchAndFilter: 'Clear the search and the filter (Esc)',
    stateFilter: 'Filter by state',
    stateFilterNames: {
      all: 'All entries',
      open: 'Only open',
      saved: 'Only saved',
      favorites: 'Only favorites',
    },
    stateFilterOn: {
      all: 'All entries show again',
      open: 'Only open windows and tabs show',
      saved: 'Only saved windows and tabs show',
      favorites: 'Only favorites show',
    },
    listCount: (count: number) => (count === 1 ? '1 entry' : `${count} entries`),
    undoFlatten: 'Flatten hierarchy',
    remoteOpenWindow: 'Open as a new window here',
    remoteCopy: 'Copy into my list (as a saved window)',
    remoteHint: (double: boolean): string =>
      double
        ? 'Other lists, read-only. A double-click opens a tab or window here. Ctrl- or Shift-click selects several, and Enter opens them.'
        : 'Other lists, read-only. A click opens a tab or window here. Ctrl- or Shift-click selects several, and Enter opens them.',
    remoteOpenSelected: (count: number) =>
      `Open ${count === 1 ? 'the selected entry' : `the ${count} selected`} as a new window here`,
    remoteCopySelected: (count: number) =>
      `Copy ${count === 1 ? 'the selected entry' : `the ${count} selected`} into my list`,
    remoteNewer: 'written by a newer Tab-Bat: update this one',
    remoteNeedsKey: 'encrypted: set up the key in the settings',
    remoteWrongKey: 'encrypted with another key',
    remoteDamaged: 'cannot be read',
    noJumpBack: 'No jump to go back from yet.',
    noLastOpen: 'Which tabs were open last is not known for this window.',
    /** `heads`: the lists' heads are shown; `archive`: the archive takes some of the entries. */
    moveModeNotice: (count: number, heads: boolean, archive: boolean) =>
      `Moving ${count === 1 ? '1 entry' : `${count} entries`}: click where to put ${count === 1 ? 'it' : 'them'}, or choose a row${heads ? (archive ? ', a list’s head' : ' or a list’s head') : ''}${archive ? ' or the archive’s heading' : ''} and press Enter. Esc cancels.`,
    moveModeCancel: 'Cancel',
    noActiveTab: 'No active tab known.',
    noOpenWindows: 'No open windows.',
    noWindowHere: 'Choose an entry in a window first.',
    toActiveTab: 'To the active tab (A)',
    toLastTab: (keys: string) => `To the last tab of the window (${keys})`,
    toWindowRow: (keys: string) => `Back to the window row (${keys})`,
    previousHit: 'Previous match (Shift+Enter)',
    nextHit: 'Next match (Enter)',
    searchMode: 'Show matches in the whole tree',
    modeFilterTitle: 'Showing only the matches. Click to show them in the whole tree instead',
    modeContextTitle: 'Showing the matches in the whole tree. Click to show only the matches',
    // The head's numbers: "4/25" beside a window icon, "23/4,233" beside a tab icon.
    overviewCount: (count: number) => count.toLocaleString('en'),
    /** What a screen reader reads for the head, and the first line of its tooltip. */
    overviewLabel: (c: OverviewCounts) =>
      `${c.openWindows.toLocaleString('en')} of ${c.windows.toLocaleString('en')} ${c.windows === 1 ? 'window' : 'windows'} open, ` +
      `${c.openTabs.toLocaleString('en')} of ${c.tabs.toLocaleString('en')} ${c.tabs === 1 ? 'tab' : 'tabs'} open`,
    overviewTitle: (label: string, version: string) => `${label}\nTab-Bat ${version}`,
    previousOpenWindow: 'Previous open window (Alt+Page Up)',
    nextOpenWindow: 'Next open window (Alt+Page Down)',
    collapseMenu: 'Collapse or expand all',
    collapseWindows: 'Collapse all windows',
    expandWindows: 'Expand all windows',
    collapseSections: 'Collapse all sections',
    expandSections: 'Expand all sections',
    followMenu: 'Follow the active tab',
    addressesCopied: (count: number) =>
      count === 1 ? 'Address copied.' : `${count} addresses copied.`,
    entriesCopied: (count: number) => (count === 1 ? 'Copied.' : `${count} entries copied.`),
    codeCopied: (count: number) =>
      `Copied with structure (${count === 1 ? '1 entry' : `${count} entries`}). When you paste them into Tab-Bat, they come back with their windows, child tabs and notes. Whoever has the copied text sees the addresses.`,
    codeDamaged: 'This copied text cannot be read: it is incomplete or from a newer Tab-Bat.',
    /** Tab by tab: "Move to place …" of a tab in the queue. */
    queuePlaceTitle: 'Move to place',
    queuePlaceLabel: (count: number) => `Place in the queue (1 to ${count})`,
    queuePlaceAction: 'Move',
    queuePlaceNoNumber: 'That is not a place: enter a whole number.',
    dropNoLinks: 'Only web addresses (http, https) and files can be dropped here.',
    // The label at the pointer while dragging.
    dropWhere: {
      into: (name: string) => `Into ›${name}‹`,
      before: (name: string) => `Before ›${name}‹`,
      after: (name: string) => `After ›${name}‹`,
      last: (name: string) => `Below ›${name}‹, last`,
    },
    dropIntoList: (name: string) => `To the end of ›${name}‹`,
    /** Only windows go to the archive: how many of the dragged entries. */
    dropIntoArchive: (windows: number, dragged: number) =>
      windows === dragged
        ? 'To the top of the archive'
        : `${windows} of ${dragged} to the top of the archive`,
    /** Several dragged entries of mixed kinds, on the compact drag image. */
    dragEntries: (count: number) => (count === 1 ? '1 entry' : `${count} entries`),
    dropRefused: {
      here: 'Not here',
      archive: 'Not into the archive',
      readOnly: 'Not into a read-only list',
      otherView: 'Drag within one Tab-Bat view only',
    },
    diagnosticsSaved:
      'Diagnostic log saved. It contains no page titles or addresses, only identifiers.',
  },
  de: {
    undoTitle: (label: string) => `Rückgängig (Strg+Z)\n${label}`,
    nothingToUndo: 'Nichts rückgängig zu machen',
    undo: 'Rückgängig',
    undoPrivateTitle: (label: string) => `Rückgängig in privaten Fenstern (Strg+Z)\n${label}`,
    nothingToUndoPrivate: 'Nichts rückgängig zu machen in privaten Fenstern',
    undoPrivate: 'Rückgängig in privaten Fenstern',
    syncOk: (time: string) => `Zuletzt abgeglichen ${time}. Klick: Speicherort-Einstellungen`,
    syncRunning: 'Wird abgeglichen … Klick: Speicherort-Einstellungen',
    syncOkNever:
      'Abgleich eingerichtet, noch nicht durchgelaufen. Klick: Speicherort-Einstellungen',
    syncError: (lines: readonly string[]) =>
      ['Problem beim Abgleich.', ...lines, 'Klick: Speicherort-Einstellungen'].join('\n'),
    redoTitle: (label: string) => `Wiederholen (Strg+Y)\n${label}`,
    nothingToRedo: 'Nichts zu wiederholen',
    redo: 'Wiederholen',
    redoPrivateTitle: (label: string) => `Wiederholen in privaten Fenstern (Strg+Y)\n${label}`,
    nothingToRedoPrivate: 'Nichts zu wiederholen in privaten Fenstern',
    redoPrivate: 'Wiederholen in privaten Fenstern',
    undoAreaPrivate: 'Rückgängig und Wiederholen gelten jetzt für private Fenster.',
    undoAreaNormal: 'Rückgängig und Wiederholen gelten jetzt für alles außer privaten Fenstern.',
    profileLabel: 'Profil: ',
    history: 'Verlauf der Schritte',
    historyTitle: 'Verlauf der Schritte: mehrere auf einmal zurücknehmen',
    historyNow: 'Jetzt',
    historyOlder: 'Älter',
    historyUndo: 'Schritte zum Rückgängigmachen',
    historyRedo: 'Schritte zum Wiederholen',
    historyUndoTo: (label: string, count: number) =>
      count === 1
        ? `Diesen Schritt rückgängig machen\n${label}`
        : `${count} Schritte rückgängig machen, bis zu diesem\n${label}`,
    historyRedoTo: (label: string, count: number) =>
      count === 1
        ? `Diesen Schritt wiederholen\n${label}`
        : `${count} Schritte wiederholen, bis zu diesem\n${label}`,
    historyNormal: 'Normal',
    historyPrivate: (count: number) => `Privat (${count})`,
    historyNone: 'Keine Schritte',
    historyKept: (max: number) =>
      `Tab-Bat behält die letzten ${max} Schritte zum Rückgängigmachen und zum Wiederholen, bis der Browser schließt.`,
    historyKeptPrivate: (max: number) =>
      `Tab-Bat behält hier die letzten ${max} Schritte, bis das letzte private Fenster schließt. Solange kein Tab-Bat-Fenster offen ist, können sie schon früher verschwinden.`,
    showActiveTitle: 'Aktiven Tab im Baum zeigen · Umschalt+Klick: ihm ab jetzt folgen (an/aus)',
    showActive: 'Aktiven Tab zeigen',
    showActiveFollowing: 'Aktiven Tab zeigen; der Baum folgt ihm',
    followTitle: 'Der Baum folgt dem aktiven Tab',
    followOff: 'Der Baum folgt dem aktiven Tab nicht mehr',
    closeAllTitle:
      'Schließt alle Fenster. Sie bleiben gespeichert, außer denen unter „Private Fenster“.',
    closeAll: 'Alle Fenster schließen und behalten',
    closeAllQuit: 'Alle Fenster schließen, behalten und beenden',
    closeAllQuitTitle:
      'Schließt alle Fenster, dann auch Tab-Bat, und der Browser beendet sich. Die Fenster bleiben gespeichert, außer denen unter „Private Fenster“. Darf Chrome Apps im Hintergrund ausführen, läuft er unsichtbar weiter. Auf dem Mac beendest du ihn mit ⌘Q.',
    searchPlaceholder: 'Suchen (Strg+F)',
    searchLabel: 'Tabs und Fenster durchsuchen',
    matches: (count: number) => `${count} Treffer`,
    closeNotice: 'Hinweis schließen',
    gettingTitles: (done: number, total: number) =>
      total === 1 ? 'Der Titel wird geholt …' : `Titel werden geholt: ${done} von ${total}`,
    stopTitles: 'Abbrechen',
    titlesRunning: (total: number) =>
      total === 1 ? 'Der Titel wird geholt' : `Die Titel von ${total} Tabs werden geholt`,
    settingsWaiting: (count: number) =>
      count === 1
        ? 'Eine Einstellung von einem anderen Gerät wartet auf dich. Tab-Bat hat sie nicht von selbst übernommen.'
        : `${count} Einstellungen von einem anderen Gerät warten auf dich. Tab-Bat hat sie nicht von selbst übernommen.`,
    settingsWaitingShow: 'Anzeigen',
    listsArrived: (count: number) =>
      count === 1
        ? 'Eine Liste von einem anderen Gerät ist hier als „Nicht geladen“ angekommen. Im Baum zeigt sie nichts, bis du sie unter Einstellungen → Listen lädst.'
        : `${count} Listen von anderen Geräten sind hier als „Nicht geladen“ angekommen. Im Baum zeigen sie nichts, bis du sie unter Einstellungen → Listen lädst.`,
    listsArrivedShow: 'Anzeigen',
    startWindowClosed:
      'Tab-Bat hat das leere Startfenster des Browsers geschlossen. Soll es bleiben, schalte in den Einstellungen „Das leere Startfenster des Browsers schließen“ aus.',
    startWindowClosedSetting: 'Einstellungen',
    containersOffer:
      'Einige deiner Tabs sind in Tab-Umgebungen von Firefox. Sollen gespeicherte Tabs beim Öffnen wieder in ihrer Tab-Umgebung öffnen?',
    containersOfferOn: 'In ihren Tab-Umgebungen öffnen',
    containersOn:
      'Gespeicherte Tabs öffnen jetzt in ihrer Tab-Umgebung. Ausschalten kannst du das unter Einstellungen → Klicken und Öffnen.',
    containersNotOn:
      'Firefox hat es nicht erlaubt. Einschalten kannst du es unter Einstellungen → Klicken und Öffnen → „Gespeicherte Tabs in ihrer Tab-Umgebung öffnen“.',
    connecting: 'Verbinde …',
    noAnswer:
      'Der Hintergrund von Tab-Bat antwortet nicht. Text, den du hier eingibst, bleibt erhalten, solange diese Ansicht offen ist. Sonst lässt sich nichts ändern, öffnen oder schließen, bis er antwortet. Bleibt die Meldung stehen, hilft vielleicht ein Neustart des Browsers. Wartender Text geht dabei verloren.',
    backgroundStopped:
      'Der Hintergrund von Tab-Bat wurde mitten in der Arbeit beendet. Sieh nach, ob deine letzte Änderung im Baum steht.',
    notDone:
      'Der Hintergrund von Tab-Bat hat nicht rechtzeitig geantwortet. Was du inzwischen gemacht hast, wurde nicht ausgeführt, außer Text, den du eingegeben hast.',
    notSent:
      'Tab-Bat konnte deine letzte Aktion nicht weitergeben, sie wurde nicht ausgeführt. Versuch es noch einmal.',
    nothingFound: 'Nichts gefunden.',
    noWindowsBefore: 'Keine Fenster. Mit ',
    noWindowsAfter: ' fügst du eine Notiz ein.',
    treeLabel: 'Fenster und Tabs',
    undoOpen: 'Öffnen',
    undoClosed: (count: number) =>
      count === 1 ? '1 Eintrag geschlossen' : `${count} Einträge geschlossen`,
    undoDeleted: (count: number) =>
      count === 1 ? '1 Eintrag gelöscht' : `${count} Einträge gelöscht`,
    undoClosedOrDeleted: (count: number) =>
      count === 1
        ? '1 Eintrag geschlossen oder gelöscht'
        : `${count} Einträge geschlossen oder gelöscht`,
    undoMergeWindows: 'Fenster zusammenführen',
    undoMove: 'Verschieben',
    undoCopy: 'Kopieren',
    mainList: 'Meine Liste',
    privateList: 'Private Fenster',
    lockSuggestNext:
      'Öffnet sich nur einzeln. Angeheftete Tabs und Tabs mit „Mit dem Fenster öffnen“ gehen mit ihm auf. Tab für Tab durcharbeiten: nach dem letzten offenen Tab den nächsten öffnen?',
    lockSuggestNextButton: 'Ja, Tab für Tab',
    lockStartTabs:
      'Öffnet sich nur einzeln. Angeheftete Tabs und Tabs mit „Mit dem Fenster öffnen“ gehen mit ihm auf.',
    privateWindowsHint: 'Private Fenster: nur im Arbeitsspeicher, werden nie gespeichert',
    privateListHint: 'Private Liste: nur Geräte mit ihrem Schlüssel sehen sie',
    privateListOpensHint:
      'Private Liste: nur Geräte mit ihrem Schlüssel sehen sie, und ihre Fenster gehen als private Fenster auf',
    readOnlyMatches: (count: number) => `${count} lesend`,
    clearSearch: 'Suche leeren (Esc)',
    clearSearchAndFilter: 'Suche und Filter leeren (Esc)',
    stateFilter: 'Nach Zustand filtern',
    stateFilterNames: {
      all: 'Alle Einträge',
      open: 'Nur offene',
      saved: 'Nur gespeicherte',
      favorites: 'Nur Favoriten',
    },
    stateFilterOn: {
      all: 'Wieder alle Einträge zu sehen',
      open: 'Nur offene Fenster und Tabs zu sehen',
      saved: 'Nur gespeicherte Fenster und Tabs zu sehen',
      favorites: 'Nur Favoriten zu sehen',
    },
    listCount: (count: number) => (count === 1 ? '1 Eintrag' : `${count} Einträge`),
    undoFlatten: 'Hierarchie auflösen',
    remoteOpenWindow: 'Hier als neues Fenster öffnen',
    remoteCopy: 'In meine Liste übernehmen (als gespeichertes Fenster)',
    remoteHint: (double: boolean): string =>
      double
        ? 'Andere Listen, nur lesend. Ein Doppelklick öffnet einen Tab oder ein Fenster hier. Strg- oder Umschalt-Klick wählt mehrere aus, und Enter öffnet sie.'
        : 'Andere Listen, nur lesend. Ein Klick öffnet einen Tab oder ein Fenster hier. Strg- oder Umschalt-Klick wählt mehrere aus, und Enter öffnet sie.',
    remoteOpenSelected: (count: number) =>
      `${count === 1 ? 'Den ausgewählten Eintrag' : `Die ${count} ausgewählten`} hier als neues Fenster öffnen`,
    remoteCopySelected: (count: number) =>
      `${count === 1 ? 'Den ausgewählten Eintrag' : `Die ${count} ausgewählten`} in meine Liste übernehmen`,
    remoteNewer: 'von einem neueren Tab-Bat geschrieben: dieses aktualisieren',
    remoteNeedsKey: 'verschlüsselt: Schlüssel in den Einstellungen einrichten',
    remoteWrongKey: 'mit einem anderen Schlüssel verschlüsselt',
    remoteDamaged: 'nicht lesbar',
    noJumpBack: 'Noch kein Sprung zum Zurückgehen.',
    noLastOpen: 'Für dieses Fenster ist nicht bekannt, welche Tabs zuletzt offen waren.',
    moveModeNotice: (count: number, heads: boolean, archive: boolean) =>
      `${count === 1 ? '1 Eintrag' : `${count} Einträge`} verschieben: dorthin klicken, wo ${count === 1 ? 'er' : 'sie'} hin ${count === 1 ? 'soll' : 'sollen'}, oder eine Zeile${heads ? (archive ? ', den Kopf einer Liste' : ' oder den Kopf einer Liste') : ''}${archive ? ' oder die Überschrift des Archivs' : ''} wählen und Enter drücken. Esc bricht ab.`,
    moveModeCancel: 'Abbrechen',
    noActiveTab: 'Kein aktiver Tab bekannt.',
    noOpenWindows: 'Keine offenen Fenster.',
    noWindowHere: 'Erst einen Eintrag in einem Fenster wählen.',
    toActiveTab: 'Zum aktiven Tab (A)',
    toLastTab: (keys: string) => `Zum letzten Tab des Fensters (${keys})`,
    toWindowRow: (keys: string) => `Zurück zur Fensterzeile (${keys})`,
    previousHit: 'Voriger Treffer (Umschalt+Enter)',
    nextHit: 'Nächster Treffer (Enter)',
    searchMode: 'Treffer im ganzen Baum zeigen',
    modeFilterTitle: 'Zeigt nur die Treffer. Klicken, um sie im ganzen Baum zu zeigen',
    modeContextTitle: 'Zeigt die Treffer im ganzen Baum. Klicken, um nur die Treffer zu zeigen',
    overviewCount: (count: number) => count.toLocaleString('de'),
    overviewLabel: (c: OverviewCounts) =>
      `${c.openWindows.toLocaleString('de')} von ${c.windows.toLocaleString('de')} ${c.windows === 1 ? 'Fenster' : 'Fenstern'} offen, ` +
      `${c.openTabs.toLocaleString('de')} von ${c.tabs.toLocaleString('de')} ${c.tabs === 1 ? 'Tab' : 'Tabs'} offen`,
    overviewTitle: (label: string, version: string) => `${label}\nTab-Bat ${version}`,
    previousOpenWindow: 'Voriges offenes Fenster (Alt+Bild↑)',
    nextOpenWindow: 'Nächstes offenes Fenster (Alt+Bild↓)',
    collapseMenu: 'Alles auf- oder zuklappen',
    collapseWindows: 'Alle Fenster zuklappen',
    expandWindows: 'Alle Fenster aufklappen',
    collapseSections: 'Alle Abschnitte zuklappen',
    expandSections: 'Alle Abschnitte aufklappen',
    followMenu: 'Dem aktiven Tab folgen',
    addressesCopied: (count: number) =>
      count === 1 ? 'Adresse kopiert.' : `${count} Adressen kopiert.`,
    entriesCopied: (count: number) => (count === 1 ? 'Kopiert.' : `${count} Einträge kopiert.`),
    codeCopied: (count: number) =>
      `Mit Struktur kopiert (${count === 1 ? '1 Eintrag' : `${count} Einträge`}). Fügst du sie in Tab-Bat ein, kommen sie mit Fenstern, Unter-Tabs und Notizen zurück. Wer den kopierten Text hat, sieht die Adressen.`,
    queuePlaceTitle: 'Auf Platz verschieben',
    queuePlaceLabel: (count: number) => `Platz in der Warteschlange (1 bis ${count})`,
    queuePlaceAction: 'Verschieben',
    queuePlaceNoNumber: 'Das ist kein Platz: Gib eine ganze Zahl ein.',
    dropNoLinks: 'Hier lassen sich nur Webadressen (http, https) und Dateien ablegen.',
    dropWhere: {
      into: (name: string) => `In ›${name}‹`,
      before: (name: string) => `Vor ›${name}‹`,
      after: (name: string) => `Nach ›${name}‹`,
      last: (name: string) => `Unter ›${name}‹, als Letztes`,
    },
    dropIntoList: (name: string) => `Ans Ende von ›${name}‹`,
    dropIntoArchive: (windows: number, dragged: number) =>
      windows === dragged ? 'Oben ins Archiv' : `${windows} von ${dragged} oben ins Archiv`,
    dragEntries: (count: number) => (count === 1 ? '1 Eintrag' : `${count} Einträge`),
    dropRefused: {
      here: 'Nicht hier',
      archive: 'Nicht ins Archiv',
      readOnly: 'Nicht in eine lesende Liste',
      otherView: 'Nur innerhalb einer Tab-Bat-Ansicht',
    },
    codeDamaged:
      'Dieser kopierte Text lässt sich nicht lesen: Er ist unvollständig oder von einem neueren Tab-Bat.',
    diagnosticsSaved:
      'Diagnose-Protokoll gespeichert. Es enthält keine Seitentitel oder Adressen, nur Kennungen.',
  },
});
