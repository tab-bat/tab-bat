import { defineMessages } from '../define';

/**
 * "Tab-Bat: Add link to ›" in the browser's menu on a link, and Tab-Bat's small window that
 * finds a target or asks before a link from a private window goes into a normal list.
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
    noWindow: 'Tab-Bat could not open its window to choose a target. Try again.',
    windowTitle: 'Add link to',
    pickHeading: 'Where should the link go?',
    savedWindows: 'Saved windows',
    pickHint: 'Click or Enter: add the link here',
    askPrivateWindow: 'Add a link from a private window?',
    askPrivateList: (list: string) => `Add a link from the private list “${list}”?`,
    askText: (target: string) =>
      `It goes to “${target}”, outside the private windows and lists: stored and synced there like every entry of that list.`,
    add: 'Add link',
    gone: 'This link is no longer waiting here. Right-click it again in the page.',
    close: 'Close',
    optionOn: 'Offer “Add link to” in the browser’s right-click menu',
    optionOnHint:
      'Right-click a link in a page: “Tab-Bat: Add link to ›” adds it to a window or tab group. A window open here gets it opened in the background; a closed one, or one set to open tabs one by one only, gets it as a saved tab.',
    recentLabel: 'Targets used last at the top of that menu',
    recentHint: 'From 0 to 10. Favorites (windows and tab groups) come next.',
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
    noWindow:
      'Tab-Bat konnte sein Fenster zum Wählen des Ziels nicht öffnen. Versuche es noch einmal.',
    windowTitle: 'Link hinzufügen zu',
    pickHeading: 'Wohin soll der Link?',
    savedWindows: 'Gespeicherte Fenster',
    pickHint: 'Klick oder Enter: Link hier hinzufügen',
    askPrivateWindow: 'Link aus einem privaten Fenster hinzufügen?',
    askPrivateList: (list: string) => `Link aus der privaten Liste „${list}“ hinzufügen?`,
    askText: (target: string) =>
      `Er kommt nach „${target}“, außerhalb der privaten Fenster und Listen: dort gespeichert und abgeglichen wie jeder Eintrag dieser Liste.`,
    add: 'Link hinzufügen',
    gone: 'Dieser Link wartet hier nicht mehr. Klicke ihn in der Seite noch einmal mit rechts an.',
    close: 'Schließen',
    optionOn: '„Link hinzufügen zu“ im Rechtsklick-Menü des Browsers anbieten',
    optionOnHint:
      'Rechtsklick auf einen Link in einer Seite: „Tab-Bat: Link hinzufügen zu ›“ fügt ihn einem Fenster oder einer Tabgruppe hinzu. Ein hier offenes Fenster bekommt ihn im Hintergrund geöffnet; ein geschlossenes, oder eines, das Tabs nur einzeln öffnet, als gespeicherten Tab.',
    recentLabel: 'Zuletzt benutzte Ziele oben in diesem Menü',
    recentHint: 'Von 0 bis 10. Danach kommen die Favoriten (Fenster und Tabgruppen).',
  },
});
