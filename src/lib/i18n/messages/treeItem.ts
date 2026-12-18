import { defineMessages } from '../define';

/** The rows of the tree. */
export default defineMessages({
  en: {
    /** Kinds of entries, used inside the sentences below. */
    kindWindow: 'window',
    kindNote: 'note',
    kindSeparator: 'separator',
    kindGroup: 'group',
    kindTab: 'tab',
    dissolveSectionHint: 'Remove section (the windows stay)',
    ungroupHint: 'Ungroup, the tabs stay (with Shift: delete together with the tabs)',
    closeAndDeleteHint: (kind: string) => `Close ${kind} and delete it from the list`,
    deleteHint: (kind: string) => `Delete ${kind} from the list`,
    /** An entry in the private windows, which are never kept: closing it deletes it. */
    closeHint: (kind: string) => `Close ${kind}`,
    childrenMoveUpHint: '; child entries move up (with Shift: together with child entries)',
    closeKeepSaved: (kind: string) => `Close ${kind} and keep it`,
    splitWith: (titles: string) => `Side by side with: ${titles}`,
    splitMark: (titles: string) => `Side by side with: ${titles}. Drag to move both.`,
    nextOnCloseTitle: (mode: 'order' | 'random'): string =>
      mode === 'order'
        ? 'Tab by tab: when its last open tab closes, the next saved one opens'
        : 'Tab by tab: when its last open tab closes, a random saved one opens',
    /** A window that went with its last open tab, in the moment before it opens again. */
    nextOpening: 'Opening the next tab …',
    nextOpeningTitle: 'Tab by tab: the window opens again in a moment, with the next saved tab',
    /** The tab such a window opens again with. */
    nextTabSoon: 'Opens in a moment',
    nextTabSoonTitle: 'Tab by tab: the window opens again in a moment, with this tab',
    /** Tab by tab: the saved tab the reading mark says opens next. */
    opensNext: 'Opens next',
    opensNextTitle: 'Tab by tab: opens next',
    /** The place of a tab in the queue, shown as a number. */
    queuePlaceTitle: (place: number) => `Tab by tab: place ${place} in the queue`,
    /** Said after a change of the queue, for a tab that has no place in it (any more). */
    queueNone: 'Not in the queue',
    /** Said after "Clear queue". */
    queueEmpty: 'The queue is empty',
    /** While dragging tabs over such a place: where they go. */
    queueAt: (place: number) => `Queue at place ${place}`,
    /** The same in a narrow side panel. */
    queueAtShort: (place: number) => `Place ${place}`,
    lastUsed: (date: string) => `Last used: ${date}`,
    doubleClick: 'Double-click: ',
    expand: 'Expand',
    collapse: 'Collapse',
    /** On the arrow of an entry that a search or the state filter holds open. */
    heldOpen: 'Stays open while the search or the filter shows something in it',
    /** The arrow in front of a window row, naming the window for a screen reader. */
    toggleWindow: (collapsed: boolean, name: string) =>
      name
        ? `${collapsed ? 'Expand' : 'Collapse'} window “${name}”`
        : `${collapsed ? 'Expand' : 'Collapse'} window`,
    notePlaceholder: 'Note (Ctrl+Enter to save)',
    note: 'Note',
    groupNamePlaceholder: 'Group name (optional)',
    sectionNamePlaceholder: 'Section name (optional)',
    textPlaceholder: 'Text (optional)',
    windowName: 'Window name',
    groupName: 'Group name',
    separatorText: 'Separator text',
    tabNotePlaceholder: 'Note on the tab',
    tabNote: 'Note on the tab',
    showTab: 'Show tab',
    openTab: 'Open tab',
    editNote: 'Edit note',
    renameSection: 'Rename section',
    changeText: 'Edit text',
    showFirstTabOfGroup: 'Show the first tab of the group',
    openGroup: 'Open group',
    openWindow: 'Open window',
    openRemainingTabsAndFocus: 'Open remaining tabs and bring window to front',
    bringWindowToFront: 'Bring window to front',
    openOfTotal: (open: number, total: number) => `${open} of ${total} open`,
    unnamedGroup: 'Group',
    nameGroup: 'Name group',
    nameWindow: 'Name window',
    lockedTitle:
      'One by one: opens with its pinned tabs and those marked “Open with the window” (and, tab by tab, its next tab), never as a whole',
    openAtStartTitle: 'Opens when the browser starts',
    /** The mark of an unnamed window kept in the list; tooltip and screen reader label. */
    keptTitle: 'Kept in the list: stays with all its tabs when you close it, like a named window',
    openAtStartSectionTitle: 'Its windows open when the browser starts',
    pinnedTitle: 'Pinned in the browser',
    opensWithWindowTitle: 'Opens with the window',
    opensWithWindowPinnedTitle: 'Opens with the window, also once it is unpinned',
    unloadedTitle: 'Unloaded: the page loads when you go to the tab',
    containerTitle: 'In a Firefox container',
    soundTitle: 'Plays sound; click to mute',
    mutedTitle: 'Muted; click to unmute',
    openElsewhere: (names: string) => `Open on ${names} too (mirrored)`,
    /** The mark of a window opened from the archive: one word or two, it sits in the row. */
    fromArchive: 'From archive',
    fromArchiveTitle:
      'Opened from the archive: when you close it, it goes back to the archive with all its tabs. Click to keep it in the list.',
    /** Read after the mark's word by screen readers. */
    fromArchiveState:
      'goes back to the archive when closed, unless you keep it with “Keep in the list” in the context menu',
    /**
     * The mark of a window just closed in the browser, for the moment before Tab-Bat decides
     * what becomes of it: what that will be. A few words, it sits in the row.
     */
    closing: {
      archive: 'Going to the archive',
      keep: 'Stays in the list',
      split: 'Open tabs to the archive',
      trim: 'Saved entries stay',
      remove: 'Closing',
    },
    closingTitle: {
      archive: 'Closed: goes to the archive with all its tabs',
      keep: 'Closed: stays in the list as a saved window',
      split:
        'Closed: its saved entries stay in the list, its open tabs go to the archive as a window of their own',
      trim: 'Closed: its saved entries stay in the list, its open tabs go (this list keeps no archive)',
      trimNewTabs:
        'Closed: its saved entries stay in the list. Its open tabs are only new tabs and go.',
      remove: 'Closed: nothing of it stays',
    },
  },
  de: {
    kindWindow: 'Fenster',
    kindNote: 'Notiz',
    kindSeparator: 'Trenner',
    kindGroup: 'Gruppe',
    kindTab: 'Tab',
    dissolveSectionHint: 'Abschnitt auflösen (die Fenster bleiben)',
    ungroupHint: 'Gruppe auflösen, die Tabs bleiben (mit Umschalt: samt Tabs löschen)',
    closeAndDeleteHint: (kind: string) => `${kind} schließen und aus der Liste löschen`,
    deleteHint: (kind: string) => `${kind} aus der Liste löschen`,
    closeHint: (kind: string) => `${kind} schließen`,
    childrenMoveUpHint: '; Unter-Einträge rücken hoch (mit Umschalt: samt Unter-Einträgen)',
    closeKeepSaved: (kind: string) => `${kind} schließen und behalten`,
    splitWith: (titles: string) => `Nebeneinander mit: ${titles}`,
    splitMark: (titles: string) => `Nebeneinander mit: ${titles}. Ziehen verschiebt beide.`,
    nextOnCloseTitle: (mode: 'order' | 'random') =>
      mode === 'order'
        ? 'Tab für Tab: Schließt sein letzter offener Tab, geht der nächste gespeicherte auf'
        : 'Tab für Tab: Schließt sein letzter offener Tab, geht ein zufälliger gespeicherter auf',
    nextOpening: 'Nächster Tab geht auf …',
    nextOpeningTitle:
      'Tab für Tab: Das Fenster geht gleich wieder auf, mit dem nächsten gespeicherten Tab',
    nextTabSoon: 'Geht gleich auf',
    nextTabSoonTitle: 'Tab für Tab: Das Fenster geht gleich wieder auf, mit diesem Tab',
    opensNext: 'Geht als Nächstes auf',
    opensNextTitle: 'Tab für Tab: geht als Nächstes auf',
    queuePlaceTitle: (place: number) => `Tab für Tab: Platz ${place} der Warteschlange`,
    queueNone: 'Nicht in der Warteschlange',
    queueEmpty: 'Die Warteschlange ist leer',
    queueAt: (place: number) => `Auf Platz ${place} der Warteschlange`,
    queueAtShort: (place: number) => `Platz ${place}`,
    lastUsed: (date: string) => `Zuletzt benutzt: ${date}`,
    doubleClick: 'Doppelklick: ',
    expand: 'Aufklappen',
    collapse: 'Zuklappen',
    heldOpen: 'Bleibt offen, solange die Suche oder der Filter etwas darin zeigt',
    toggleWindow: (collapsed: boolean, name: string) =>
      name
        ? `Fenster „${name}“ ${collapsed ? 'aufklappen' : 'zuklappen'}`
        : `Fenster ${collapsed ? 'aufklappen' : 'zuklappen'}`,
    notePlaceholder: 'Notiz (Strg+Enter speichert)',
    note: 'Notiz',
    groupNamePlaceholder: 'Name der Gruppe (optional)',
    sectionNamePlaceholder: 'Name des Abschnitts (optional)',
    textPlaceholder: 'Text (optional)',
    windowName: 'Fenstername',
    groupName: 'Name der Gruppe',
    separatorText: 'Text des Trenners',
    tabNotePlaceholder: 'Notiz am Tab',
    tabNote: 'Notiz am Tab',
    showTab: 'Tab anzeigen',
    openTab: 'Tab öffnen',
    editNote: 'Notiz bearbeiten',
    renameSection: 'Abschnitt umbenennen',
    changeText: 'Text ändern',
    showFirstTabOfGroup: 'Ersten Tab der Gruppe anzeigen',
    openGroup: 'Gruppe öffnen',
    openWindow: 'Fenster öffnen',
    openRemainingTabsAndFocus: 'Übrige Tabs öffnen und Fenster nach vorn holen',
    bringWindowToFront: 'Fenster nach vorn holen',
    openOfTotal: (open: number, total: number) => `${open} von ${total} offen`,
    unnamedGroup: 'Gruppe',
    nameGroup: 'Gruppe benennen',
    nameWindow: 'Fenster benennen',
    lockedTitle:
      'Einzeln öffnen: öffnet sich mit seinen angehefteten und den mit „Mit dem Fenster öffnen“ markierten Tabs (und Tab für Tab mit dem nächsten), nie als Ganzes',
    openAtStartTitle: 'Öffnet sich beim Start des Browsers',
    keptTitle:
      'In der Liste behalten: bleibt beim Schließen mit allen Tabs in der Liste, wie ein benanntes Fenster',
    openAtStartSectionTitle: 'Seine Fenster öffnen sich beim Start des Browsers',
    pinnedTitle: 'Im Browser angeheftet',
    opensWithWindowTitle: 'Geht mit dem Fenster auf',
    opensWithWindowPinnedTitle: 'Geht mit dem Fenster auf, auch wenn du ihn löst',
    unloadedTitle: 'Entladen: Die Seite lädt, wenn du zum Tab gehst',
    containerTitle: 'In einer Tab-Umgebung von Firefox',
    soundTitle: 'Spielt Ton ab; Klick schaltet stumm',
    mutedTitle: 'Stummgeschaltet; Klick schaltet wieder laut',
    openElsewhere: (names: string) => `Auch offen auf ${names} (gespiegelt)`,
    fromArchive: 'Aus dem Archiv',
    fromArchiveTitle:
      'Aus dem Archiv geöffnet: Beim Schließen geht es mit allen Tabs zurück ins Archiv. Klick behält es in der Liste.',
    fromArchiveState:
      'geht beim Schließen zurück ins Archiv, außer du behältst es mit „In der Liste behalten“ im Kontextmenü',
    closing: {
      archive: 'Geht ins Archiv',
      keep: 'Bleibt in der Liste',
      split: 'Offene Tabs ins Archiv',
      trim: 'Gespeicherte Einträge bleiben',
      remove: 'Wird geschlossen',
    },
    closingTitle: {
      archive: 'Geschlossen: geht mit allen Tabs ins Archiv',
      keep: 'Geschlossen: bleibt als gespeichertes Fenster in der Liste',
      split:
        'Geschlossen: Die gespeicherten Einträge bleiben in der Liste, die offenen Tabs gehen als eigenes Fenster ins Archiv',
      trim: 'Geschlossen: Die gespeicherten Einträge bleiben in der Liste, die offenen Tabs gehen (diese Liste behält kein Archiv)',
      trimNewTabs:
        'Geschlossen: Die gespeicherten Einträge bleiben in der Liste. Die offenen Tabs sind nur neue Tabs und gehen.',
      remove: 'Geschlossen: nichts davon bleibt',
    },
  },
});
