import { defineMessages } from '../define';

/**
 * "Tab-Bat: Add link to ›" in the browser's menu on a link, with Tab-Bat's small window that
 * finds a target or asks before a link from a private window goes into a normal list; and what
 * is said when the popup adds a copy of the current tab (`page`: the texts that name the page
 * instead of the link) or moves it (`move`).
 */
export default defineMessages({
  en: {
    root: 'Tab-Bat: Add link to',
    openWindows: 'Open windows',
    wholeWindow: '(whole window)',
    find: 'Find a target …',
    /** A target's number of tabs, after its name in the menu. */
    tabCount: (count: number) => `(${count.toLocaleString('en-US')})`,
    /** The undo step. */
    step: 'Add link',
    opened: (target: string) => `Link opened in the background in “${target}”.`,
    saved: (target: string) => `Link saved in “${target}”.`,
    openedHere: 'Link opened in the background.',
    savedHere: 'Link saved.',
    notWeb: 'Only links to web pages and files can be added to Tab-Bat.',
    targetGone: 'That target is no longer there. Right-click the link again to pick another.',
    notAdded: 'It could not be added to Tab-Bat. Try again in a moment.',
    noWindow: 'Tab-Bat could not open its window to choose a target. Try again.',
    windowTitle: 'Add link to',
    pickHeading: 'Where should the link go?',
    savedWindows: 'Saved windows',
    pickHint: 'Click or Enter: add the link here',
    askPrivateWindow: 'Add a link from a private window?',
    askPrivateList: (list: string) => `Add a link from the private list “${list}”?`,
    askText: (target: string) =>
      `It goes to “${target}”. There it is stored and synced like every entry of that list.`,
    add: 'Add link',
    gone: 'This link is no longer waiting. Right-click it again in the page.',
    close: 'Close',
    noAnswer:
      'The background of Tab-Bat does not answer. When this message goes, choose the target again. If it stays, close this window and try again later.',
    optionOn: 'Add entries to the right-click menu of web pages',
    optionOnHint:
      'When you right-click a link in a page, “Tab-Bat: Add link to ›” adds it to a window or tab group. A window that is open here gets it as a tab opened in the background. A closed window, or one set to open tabs one by one only, gets it as a saved tab. For the current tab, use “This tab ›” in the quick list. It opens at the Tab-Bat icon in the toolbar while “Show the quick list at the toolbar icon” (Settings → The Tab-Bat window) is on.',
    recentLabel: 'Targets used last at the top when you choose a target',
    recentHint:
      'From 0 to 10. Favorites (windows and tab groups) come next. This applies to “Add link to ›”, to “This tab ›” in the quick list and to “Move ›” of a tab in the Tab-Bat window. All three share the same targets.',
    /** The texts of "Move to" in the popup, where they differ from those of a link. */
    move: {
      step: 'Move',
      /** What moved, for `moved` and `movedHere`: tabs and tab groups, with what is below them. */
      movedWhat: (count: number, group: boolean) =>
        count === 1 ? (group ? 'Tab group' : 'Tab') : `${count} entries`,
      moved: (what: string, target: string) => `${what} moved to “${target}”.`,
      movedHere: (what: string) => `${what} moved.`,
      /** Moved into a closed window that stays closed ("Close the moved tabs"). */
      savedClosed: (what: string, target: string) => `${what} saved in “${target}” and closed.`,
      savedClosedHere: (what: string) => `${what} saved there and closed.`,
      notInTree: 'Tab-Bat does not know this tab yet. Try again in a moment.',
      tabGone: 'This tab is no longer open.',
      targetGone: 'That target is no longer there. Pick another one.',
      pickHint: 'Click or Enter: move the tab here',
    },
    /** The texts of "Add a copy to" in the popup, where they differ from those of a link. */
    page: {
      step: 'Add page',
      opened: (target: string) => `Page opened in the background in “${target}”.`,
      saved: (target: string) => `Page saved in “${target}”.`,
      openedHere: 'Page opened in the background.',
      savedHere: 'Page saved.',
      notWeb: 'Only web pages and files can be added to Tab-Bat.',
      pickHint: 'Click or Enter: add the page here',
      askPrivateWindow: 'Add a page from a private window?',
      askPrivateList: (list: string) => `Add a page from the private list “${list}”?`,
      askText: (target: string) =>
        `It goes to “${target}”. There it is stored and synced like every entry of that list.`,
      add: 'Add page',
    },
  },
  de: {
    root: 'Tab-Bat: Link hinzufügen zu',
    openWindows: 'Offene Fenster',
    wholeWindow: '(ganzes Fenster)',
    find: 'Ziel suchen …',
    tabCount: (count: number) => `(${count.toLocaleString('de-DE')})`,
    step: 'Link hinzufügen',
    opened: (target: string) => `Link im Hintergrund in „${target}“ geöffnet.`,
    saved: (target: string) => `Link in „${target}“ gespeichert.`,
    openedHere: 'Link im Hintergrund geöffnet.',
    savedHere: 'Link gespeichert.',
    notWeb: 'Nur Links auf Webseiten und Dateien lassen sich zu Tab-Bat hinzufügen.',
    targetGone:
      'Dieses Ziel gibt es nicht mehr. Klicke den Link noch einmal mit rechts an und wähle ein anderes.',
    notAdded: 'Das ließ sich nicht zu Tab-Bat hinzufügen. Versuche es gleich noch einmal.',
    noWindow:
      'Tab-Bat konnte das Fenster, in dem du das Ziel wählst, nicht öffnen. Versuche es noch einmal.',
    windowTitle: 'Link hinzufügen zu',
    pickHeading: 'Wohin soll der Link?',
    savedWindows: 'Gespeicherte Fenster',
    pickHint: 'Klick oder Enter: Link hier hinzufügen',
    askPrivateWindow: 'Link aus einem privaten Fenster hinzufügen?',
    askPrivateList: (list: string) => `Link aus der privaten Liste „${list}“ hinzufügen?`,
    askText: (target: string) =>
      `Er kommt nach „${target}“. Dort wird er gespeichert und abgeglichen wie jeder Eintrag dieser Liste.`,
    add: 'Link hinzufügen',
    gone: 'Dieser Link wartet nicht mehr. Klicke ihn in der Seite noch einmal mit rechts an.',
    close: 'Schließen',
    noAnswer:
      'Der Hintergrund von Tab-Bat antwortet nicht. Verschwindet diese Meldung, wähle das Ziel noch einmal. Bleibt sie stehen, schließe dieses Fenster und versuch es später noch einmal.',
    optionOn: 'Einträge ins Rechtsklick-Menü von Webseiten aufnehmen',
    optionOnHint:
      'Klickst du in einer Seite mit rechts auf einen Link, fügt „Tab-Bat: Link hinzufügen zu ›“ ihn einem Fenster oder einer Tabgruppe hinzu. Ein Fenster, das hier offen ist, bekommt ihn als Tab, der im Hintergrund geöffnet wird. Ein geschlossenes Fenster oder eines, das Tabs nur einzeln öffnet, bekommt ihn als gespeicherten Tab. Für den aktuellen Tab nimm „Dieser Tab ›“ in der Schnellwahl. Sie öffnet sich am Tab-Bat-Symbol in der Symbolleiste, solange „Schnellwahl am Symbol in der Symbolleiste zeigen“ (Einstellungen → Das Tab-Bat-Fenster) an ist.',
    recentLabel: 'Zuletzt benutzte Ziele oben, wenn du ein Ziel wählst',
    recentHint:
      'Von 0 bis 10. Danach kommen die Favoriten (Fenster und Tabgruppen). Das gilt für „Link hinzufügen zu ›“, für „Dieser Tab ›“ in der Schnellwahl und für „Verschieben ›“ eines Tabs im Tab-Bat-Fenster. Alle drei teilen sich dieselben Ziele.',
    move: {
      step: 'Verschieben',
      movedWhat: (count: number, group: boolean) =>
        count === 1 ? (group ? 'Tabgruppe' : 'Tab') : `${count} Einträge`,
      moved: (what: string, target: string) => `${what} nach „${target}“ verschoben.`,
      movedHere: (what: string) => `${what} verschoben.`,
      savedClosed: (what: string, target: string) =>
        `${what} in „${target}“ gespeichert und geschlossen.`,
      savedClosedHere: (what: string) => `${what} dort gespeichert und geschlossen.`,
      notInTree: 'Tab-Bat kennt diesen Tab noch nicht. Versuche es gleich noch einmal.',
      tabGone: 'Dieser Tab ist nicht mehr offen.',
      targetGone: 'Dieses Ziel gibt es nicht mehr. Wähle ein anderes.',
      pickHint: 'Klick oder Enter: Tab hierher verschieben',
    },
    page: {
      step: 'Seite hinzufügen',
      opened: (target: string) => `Seite im Hintergrund in „${target}“ geöffnet.`,
      saved: (target: string) => `Seite in „${target}“ gespeichert.`,
      openedHere: 'Seite im Hintergrund geöffnet.',
      savedHere: 'Seite gespeichert.',
      notWeb: 'Nur Webseiten und Dateien lassen sich zu Tab-Bat hinzufügen.',
      pickHint: 'Klick oder Enter: Seite hier hinzufügen',
      askPrivateWindow: 'Seite aus einem privaten Fenster hinzufügen?',
      askPrivateList: (list: string) => `Seite aus der privaten Liste „${list}“ hinzufügen?`,
      askText: (target: string) =>
        `Sie kommt nach „${target}“. Dort wird sie gespeichert und abgeglichen wie jeder Eintrag dieser Liste.`,
      add: 'Seite hinzufügen',
    },
  },
});
