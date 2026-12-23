import { defineMessages } from '../define';

/**
 * "Tab-Bat: Add link to ›" in the browser's menu on a link, "Tab-Bat: Add this page to ›" on a
 * page (`page`: the texts that name the page instead of the link), "Tab-Bat: Move this tab to ›"
 * on a page (`move`), and Tab-Bat's small window that finds a target or asks before a link,
 * page or tab from a private window goes into a normal list.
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
    optionOn: 'Offer “Add link to” in the browser’s right-click menu',
    optionOnHint:
      'When you right-click a link in a page, “Tab-Bat: Add link to ›” adds it to a window or tab group. A window that is open here gets it as a tab opened in the background. A closed window, or one set to open tabs one by one only, gets it as a saved tab.',
    recentLabel: 'Targets used last at the top of these menus',
    recentHint:
      'From 0 to 10. Favorites (windows and tab groups) come next. “Move ›” of a tab in the Tab-Bat window shows the same targets, and moving there counts as using them.',
    pageOptionOn: 'Offer “Add this page to” in the browser’s right-click menu',
    pageOptionOnHint:
      'When you right-click a page, “Tab-Bat › Add this page to ›” adds a copy of it to a window or tab group. The targets are the same as for “Add link to”, and the page stays open where it is.',
    moveOptionOn: 'Offer “Move this tab to” in the browser’s right-click menu',
    moveOptionOnHint:
      'When you right-click a page, “Tab-Bat › Move this tab to ›” moves its tab to a window or tab group, with the targets of “Add link to”. The tab leaves its window, with the tabs below it in the tree. Into a closed window it goes as “Open tabs moved into a closed window” says.',
    /** The texts of "Move this tab to", where they differ from those of a link. */
    move: {
      root: 'Tab-Bat: Move this tab to',
      windowTitle: 'Move this tab to',
      step: 'Move',
      /** What moved, for `moved` and `movedHere`: tabs and tab groups, with what is below them. */
      movedWhat: (count: number, group: boolean) =>
        count === 1 ? (group ? 'Tab group' : 'Tab') : `${count} entries`,
      moved: (what: string, target: string) => `${what} moved to “${target}”.`,
      movedHere: (what: string) => `${what} moved.`,
      notInTree: 'Tab-Bat does not know this tab yet. Try again in a moment.',
      targetGone: 'That target is no longer there. Pick another one.',
      pickHeading: 'Where should the tab go?',
      pickHint: 'Click or Enter: move the tab here',
      gone: 'This tab is no longer waiting.',
    },
    /** The texts of "Add this page to", where they differ from those of a link. */
    page: {
      root: 'Tab-Bat: Add this page to',
      windowTitle: 'Add this page to',
      step: 'Add page',
      opened: (target: string) => `Page opened in the background in “${target}”.`,
      saved: (target: string) => `Page saved in “${target}”.`,
      openedHere: 'Page opened in the background.',
      savedHere: 'Page saved.',
      notWeb: 'Only web pages and files can be added to Tab-Bat.',
      targetGone: 'That target is no longer there. Right-click the page again to pick another.',
      pickHeading: 'Where should the page go?',
      pickHint: 'Click or Enter: add the page here',
      askPrivateWindow: 'Add a page from a private window?',
      askPrivateList: (list: string) => `Add a page from the private list “${list}”?`,
      askText: (target: string) =>
        `It goes to “${target}”. There it is stored and synced like every entry of that list.`,
      add: 'Add page',
      gone: 'This page is no longer waiting. Right-click it again.',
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
    optionOn: '„Link hinzufügen zu“ im Rechtsklick-Menü des Browsers anbieten',
    optionOnHint:
      'Klickst du in einer Seite mit rechts auf einen Link, fügt „Tab-Bat: Link hinzufügen zu ›“ ihn einem Fenster oder einer Tabgruppe hinzu. Ein Fenster, das hier offen ist, bekommt ihn als Tab, der im Hintergrund geöffnet wird. Ein geschlossenes Fenster oder eines, das Tabs nur einzeln öffnet, bekommt ihn als gespeicherten Tab.',
    recentLabel: 'Zuletzt benutzte Ziele oben in diesen Menüs',
    recentHint:
      'Von 0 bis 10. Danach kommen die Favoriten (Fenster und Tabgruppen). „Verschieben ›“ eines Tabs im Tab-Bat-Fenster zeigt dieselben Ziele, und was du dorthin verschiebst, zählt als benutzt.',
    pageOptionOn: '„Diese Seite hinzufügen zu“ im Rechtsklick-Menü des Browsers anbieten',
    pageOptionOnHint:
      'Klickst du mit rechts in eine Seite, fügt „Tab-Bat › Diese Seite hinzufügen zu ›“ eine Kopie davon einem Fenster oder einer Tabgruppe hinzu. Die Ziele sind dieselben wie bei „Link hinzufügen zu“, und die Seite bleibt offen, wo sie ist.',
    moveOptionOn: '„Diesen Tab verschieben nach“ im Rechtsklick-Menü des Browsers anbieten',
    moveOptionOnHint:
      'Klickst du mit rechts in eine Seite, verschiebt „Tab-Bat › Diesen Tab verschieben nach ›“ ihren Tab in ein Fenster oder eine Tabgruppe, mit den Zielen von „Link hinzufügen zu“. Der Tab verlässt sein Fenster, zusammen mit den Tabs, die im Baum unter ihm stehen. In ein geschlossenes Fenster kommt er so, wie es „Offene Tabs in ein geschlossenes Fenster verschieben“ sagt.',
    move: {
      root: 'Tab-Bat: Diesen Tab verschieben nach',
      windowTitle: 'Diesen Tab verschieben nach',
      step: 'Verschieben',
      movedWhat: (count: number, group: boolean) =>
        count === 1 ? (group ? 'Tabgruppe' : 'Tab') : `${count} Einträge`,
      moved: (what: string, target: string) => `${what} nach „${target}“ verschoben.`,
      movedHere: (what: string) => `${what} verschoben.`,
      notInTree: 'Tab-Bat kennt diesen Tab noch nicht. Versuche es gleich noch einmal.',
      targetGone: 'Dieses Ziel gibt es nicht mehr. Wähle ein anderes.',
      pickHeading: 'Wohin soll der Tab?',
      pickHint: 'Klick oder Enter: Tab hierher verschieben',
      gone: 'Dieser Tab wartet nicht mehr.',
    },
    page: {
      root: 'Tab-Bat: Diese Seite hinzufügen zu',
      windowTitle: 'Diese Seite hinzufügen zu',
      step: 'Seite hinzufügen',
      opened: (target: string) => `Seite im Hintergrund in „${target}“ geöffnet.`,
      saved: (target: string) => `Seite in „${target}“ gespeichert.`,
      openedHere: 'Seite im Hintergrund geöffnet.',
      savedHere: 'Seite gespeichert.',
      notWeb: 'Nur Webseiten und Dateien lassen sich zu Tab-Bat hinzufügen.',
      targetGone:
        'Dieses Ziel gibt es nicht mehr. Klicke noch einmal mit rechts in die Seite und wähle ein anderes.',
      pickHeading: 'Wohin soll die Seite?',
      pickHint: 'Klick oder Enter: Seite hier hinzufügen',
      askPrivateWindow: 'Seite aus einem privaten Fenster hinzufügen?',
      askPrivateList: (list: string) => `Seite aus der privaten Liste „${list}“ hinzufügen?`,
      askText: (target: string) =>
        `Sie kommt nach „${target}“. Dort wird sie gespeichert und abgeglichen wie jeder Eintrag dieser Liste.`,
      add: 'Seite hinzufügen',
      gone: 'Diese Seite wartet nicht mehr. Klicke noch einmal mit rechts in die Seite.',
    },
  },
});
