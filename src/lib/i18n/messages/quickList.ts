import { defineMessages } from '../define';
import type { OneByOneOpens } from '@/lib/tree/open-window';

/** The quick list of open and favorite windows. */
export default defineMessages({
  en: {
    title: 'Quick list',
    open: 'Open quick list',
    searchPlaceholder: 'Find a window',
    searchLabel: 'Find a window',
    openWindows: 'Open',
    favorites: 'Favorites',
    section: 'Section',
    showSection: 'Click or Enter: show the section in the tree',
    named: 'Kept, closed',
    sortTitle: 'Sort',
    sortBy: {
      tree: 'As in the tree',
      name: 'By name',
      favorite: 'Newest favorites first',
      used: 'Used last first',
      tabs: 'Most tabs first',
    } as Record<'tree' | 'name' | 'favorite' | 'used' | 'tabs', string>,
    reversed: 'Reverse order',
    grouped: 'Favorites, open, kept apart',
    nothing: 'No open, favorite or kept windows.',
    nothingFound: 'No window found.',
    current: 'current window',
    containsTab: (title: string) => `Contains: ${title}`,
    more: (count: number) => `… and ${count} more`,
    goTo: 'Click or Enter: go to the window',
    restore: 'Click or Enter: open the window again',
    showInTree: 'Right-click or Shift+Enter: show it in the tree',
    goToDouble: 'Double-click or Enter: go to the window',
    restoreDouble: 'Double-click or Enter: open the window again',
    showInTreeDouble: 'Click, right-click or Shift+Enter: show it in the tree',
    /** What a click (or double-click) on a closed one-by-one window opens. */
    opensOneByOne: ({ opens, start }: OneByOneOpens, double: boolean): string => {
      const how = double ? 'Double-click or Enter' : 'Click or Enter';
      const tabs = start === 'pinned' ? 'its pinned tabs' : 'the tabs that open with it';
      const withStart = start ? ` and ${tabs}` : '';
      return opens === 'next'
        ? `${how}: open it with its next tab${withStart}`
        : opens === 'random'
          ? `${how}: open it with a random tab${withStart}`
          : opens === 'start' && start
            ? `${how}: open ${tabs}`
            : opens === 'through'
              ? `${how}: nothing opens, you have been through all its tabs`
              : `${how}: nothing opens. Mark tabs “Open with the window” or pin them to open them with it.`;
    },
    markFavorite: 'Mark as favorite',
    unmarkFavorite: 'Remove from favorites',
    openTree: 'Open Tab-Bat',
    showCurrent: 'Show in Tab-Bat',
    showIn: 'Show in Tab-Bat:',
    inWindow: 'In the Tab-Bat window',
    inSidePanel: 'In the side panel',
    inSidebar: 'In the sidebar',
    openInSidePanel: 'Open in the side panel',
    openInSidebar: 'Open in the sidebar',
    saveCloseWindow: 'Close this window and keep it',
    /** The mark of a private window at the top of the popup. */
    privateWindow: 'Private window',
    /** The tab in front, in the popup, and what can be done with it. */
    thisTab: 'This tab',
    moveTab: 'Move to',
    copyTab: 'Add a copy to',
    closeKeepTab: 'Close and keep',
    deleteSkipNext: 'Delete without opening the next',
    /** In a window worked tab by tab: a line with the tab that opens next, and two buttons. */
    stepOnNext: 'Tab by tab, next:',
    stepOnRandom: 'at random',
    stepOnNone: 'Tab by tab: no other saved tab',
    stepOnKeep: 'Close and keep, open the next',
    /** On an empty new tab page, which is not kept. */
    stepOnDiscard: 'Close, open the next',
    stepOnStay: 'Open the next, leave this one open',
    /** Why the first one is gray. */
    stepOnPinned: 'Pinned tabs stay open',
    stepOnWithWindow: 'Tabs marked “Open with the window” stay open',
    /** From the targets to the popup's start. */
    back: 'Back',
    findTarget: 'Find a target',
    usedLast: 'Used last',
    oneByOneOnly: 'One by one only',
    pickAgain: 'Tab-Bat restarted before you answered. Pick a target again.',
    nameWindow: 'Name of this window',
    nameWindowHint: 'Named windows stay in the list when they close',
    inList: 'In list',
  },
  de: {
    title: 'Schnellwahl',
    open: 'Schnellwahl öffnen',
    searchPlaceholder: 'Fenster suchen',
    searchLabel: 'Fenster suchen',
    openWindows: 'Offen',
    favorites: 'Favoriten',
    section: 'Abschnitt',
    showSection: 'Klick oder Enter: den Abschnitt im Baum zeigen',
    named: 'Behalten, geschlossen',
    sortTitle: 'Sortieren',
    sortBy: {
      tree: 'Wie im Baum',
      name: 'Nach Name',
      favorite: 'Neueste Favoriten zuerst',
      used: 'Zuletzt benutzte zuerst',
      tabs: 'Meiste Tabs zuerst',
    } as Record<'tree' | 'name' | 'favorite' | 'used' | 'tabs', string>,
    reversed: 'Umgekehrte Reihenfolge',
    grouped: 'Favoriten, offene, behaltene getrennt',
    nothing: 'Keine offenen, favorisierten oder behaltenen Fenster.',
    nothingFound: 'Kein Fenster gefunden.',
    current: 'aktuelles Fenster',
    containsTab: (title: string) => `Enthält: ${title}`,
    more: (count: number) => `… und ${count} weitere`,
    goTo: 'Klick oder Enter: zum Fenster wechseln',
    restore: 'Klick oder Enter: Fenster wieder öffnen',
    showInTree: 'Rechtsklick oder Umschalt+Enter: im Baum zeigen',
    goToDouble: 'Doppelklick oder Enter: zum Fenster wechseln',
    restoreDouble: 'Doppelklick oder Enter: Fenster wieder öffnen',
    showInTreeDouble: 'Klick, Rechtsklick oder Umschalt+Enter: im Baum zeigen',
    opensOneByOne: ({ opens, start }: OneByOneOpens, double: boolean): string => {
      const how = double ? 'Doppelklick oder Enter' : 'Klick oder Enter';
      const tabs =
        start === 'pinned' ? 'seinen angehefteten Tabs' : 'den Tabs, die mit ihm aufgehen,';
      const withStart = start ? ` und ${tabs}` : '';
      return opens === 'next'
        ? `${how}: mit dem nächsten Tab${withStart} öffnen`
        : opens === 'random'
          ? `${how}: mit einem zufälligen Tab${withStart} öffnen`
          : opens === 'start' && start
            ? `${how}: mit ${tabs} öffnen`
            : opens === 'through'
              ? `${how}: Nichts geht auf, alle Tabs sind durch`
              : `${how}: Nichts geht auf. Damit Tabs mit dem Fenster aufgehen, wähle in ihrem Kontextmenü „Mit dem Fenster öffnen“ oder hefte sie an.`;
    },
    markFavorite: 'Als Favorit markieren',
    unmarkFavorite: 'Aus den Favoriten nehmen',
    openTree: 'Tab-Bat öffnen',
    showCurrent: 'In Tab-Bat zeigen',
    showIn: 'In Tab-Bat zeigen:',
    inWindow: 'Im Tab-Bat-Fenster',
    inSidePanel: 'In der Seitenleiste',
    inSidebar: 'In der Seitenleiste',
    openInSidePanel: 'In der Seitenleiste öffnen',
    openInSidebar: 'In der Seitenleiste öffnen',
    saveCloseWindow: 'Dieses Fenster schließen und behalten',
    privateWindow: 'Privates Fenster',
    thisTab: 'Dieser Tab',
    moveTab: 'Verschieben nach',
    copyTab: 'Kopie hinzufügen zu',
    closeKeepTab: 'Schließen und behalten',
    deleteSkipNext: 'Löschen, ohne nächsten zu öffnen',
    stepOnNext: 'Tab für Tab, als Nächstes:',
    stepOnRandom: 'zufällig',
    stepOnNone: 'Tab für Tab: kein weiterer gespeicherter Tab',
    stepOnKeep: 'Schließen und behalten, nächsten öffnen',
    stepOnDiscard: 'Schließen, nächsten öffnen',
    stepOnStay: 'Nächsten öffnen, diesen offen lassen',
    stepOnPinned: 'Angeheftete Tabs bleiben offen',
    stepOnWithWindow: 'Tabs mit „Mit dem Fenster öffnen“ bleiben offen',
    back: 'Zurück',
    findTarget: 'Ziel suchen',
    usedLast: 'Zuletzt benutzt',
    oneByOneOnly: 'Nur einzeln öffnen',
    pickAgain: 'Tab-Bat wurde vor deiner Antwort neu gestartet. Wähle noch einmal ein Ziel.',
    nameWindow: 'Name dieses Fensters',
    nameWindowHint: 'Benannte Fenster bleiben beim Schließen in der Liste',
    inList: 'In Liste',
  },
});
