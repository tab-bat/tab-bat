import type { Language, RouteKey } from '../i18n/routes';

// The features page's texts. Source: docs/FEATURES.md of this repository, grouped as it is
// there (website/README.md, "Pages"), and its store texts for the German words.
// Say nothing FEATURES.md does not say; keep its limits (Chrome only, defaults, what is not
// kept). Terms follow the glossary: favorite (Favorit), never star; sync (abgleichen).

export interface Shot {
  /** A screenshot name in src/assets/screenshots/<lang>/<theme>/. */
  name: string;
  alt: string;
}

export interface FeatureSection {
  id: string;
  title: string;
  intro: string;
  points: string[];
  /** Pictures beside the text. */
  shots?: Shot[];
  /** A picture below the text, at full width. */
  wideShot?: Shot;
  link?: { label: string; route: RouteKey; hash?: string };
}

export interface Group {
  title: string;
  points: string[];
}

export interface FeaturesText {
  title: string;
  description: string;
  heading: string;
  lead: string;
  keysNote: string;
  tocLabel: string;
  sections: FeatureSection[];
  browsers: { id: string; title: string; intro: string; groups: Group[]; note: string };
  tabsOutliner: { id: string; title: string; intro: string; groups: Group[] };
}

export const features: Record<Language, FeaturesText> = {
  en: {
    title: 'Features',
    description:
      'What Tab-Bat can do: the tree, closing and opening windows, search, lists, private windows, sync, backups and clean-up.',
    heading: 'What Tab-Bat can do',
    lead: 'An overview, grouped as in the extension’s own description. The help inside Tab-Bat (the ? button) explains every part in detail.',
    keysNote: 'Keys are given for Windows and Linux; on a Mac, Ctrl is ⌘ and Alt is ⌥.',
    tocLabel: 'On this page',
    sections: [
      {
        id: 'tree',
        title: 'The tree',
        intro:
          'Every browser window is an entry in the tree, with its tabs below it, in a window of its own.',
        points: [
          'A tab opened from another tab appears below it as a child tab; Tab and Shift+Tab indent and outdent',
          'Windows can be named; unnamed ones are labeled by their sites, their sites’ icons or their active tab',
          'Notes say why something is open; separators start sections that group windows, with a name, a color and a favorite mark',
          'The browser’s tab groups show inside their window; renaming, colors and moving tabs in or out work both ways',
          'Every entry is open, saved (closed in the browser, kept in the tree) or in the archive',
          'Every change is saved at once',
        ],
        shots: [
          {
            name: 'tree',
            alt: 'The Tab-Bat tree: three open windows with their tabs nested below them, one named and one a favorite, and below a section named “Later” saved windows with a note.',
          },
        ],
      },
      {
        id: 'closing',
        title: 'Closing windows',
        intro:
          'A window you close is kept in the tree, so that you can pick up later where you left off.',
        points: [
          '“Close and keep” closes a window or tab in the browser; the entry stays saved. “Delete” removes it from the tree',
          '“Close the other tabs and keep them” closes every other open tab of a window; they stay saved in their place, and one undo opens them all again',
          'Named and favorite windows, windows with a favorite tab group, and windows set to open one by one only, stay for good as saved windows; notes, and tabs with a note or a favorite mark, stay saved too',
          'The other windows go to the archive at the end of their list: the last 20 by default, set per list up to 500, all, or none',
          'A single tab you close in the browser goes, unless it has a note or is a favorite; “Close and keep” in Tab-Bat keeps it',
          'Ctrl+Z takes back almost every change, up to 30 steps; the automatic backups go back further',
          'When the browser quits, its windows are not archived: at the next start Tab-Bat links them to their entries again',
        ],
        shots: [
          {
            name: 'saved',
            alt: 'The tree with the first two open windows folded. Below them, in the section “Later”, the saved windows “Holiday 2027” with a note and “Recipes”.',
          },
        ],
      },
      {
        id: 'working',
        title: 'Working with the tree',
        intro: 'Click, drag or use the keyboard: almost everything has a key.',
        points: [
          'A click selects, a double-click opens, as in a file manager; or a single click opens, like a link. You choose in the setup',
          'Drag tabs and windows to reorder, nest or merge them; hold Ctrl to copy (⌥ on a Mac); or move with a click instead of dragging (Ctrl+X)',
          'A context menu with every action, in the same order for every kind of entry',
          'Keyboard shortcuts in the tree and anywhere in the browser; the help lists them all',
          'Ctrl+C copies entries as Markdown for your notes, Ctrl+V pastes them back; “Copy with structure” keeps windows, child tabs and notes',
          'Links dragged in from a page or another program become tabs where you drop them',
          'Right-click a link on a page: “Tab-Bat: Add link to ›” puts it into a window or tab group, opened in the background or saved',
          'Pinned tabs and tabs playing sound are marked, and can be pinned or muted from the tree',
          'Side by side: two tabs in Chrome’s split view (Chrome only)',
        ],
      },
      {
        id: 'opening',
        title: 'Opening',
        intro: 'Opening a saved window or tab brings it back in its place.',
        points: [
          'With its tabs, groups, pinning and window position, on the screen it was on',
          '“Open the N tabs open last” opens only the tabs that were open when the window closed',
          'Tab by tab, for a window full of tabs to work through: closing a tab can open the next one or a random one',
          'A window set to “Open tabs one by one only” never opens as a whole, only tab by tab or as a selection',
          'Before more than 50 tabs open at once, Tab-Bat asks; the number is a setting',
          '“Close all windows and keep them”, and if you like, quit the browser as well',
          'Addresses that could run code open through a page that says why, with “Open anyway”',
        ],
      },
      {
        id: 'finding',
        title: 'Finding things',
        intro: 'Find a tab again by what you remember about it.',
        points: [
          'Search by title, address, note and window name, in your own words: filler words drop out, small typos count, the best matches come first',
          'Only the matches with their windows, or the matches highlighted in the whole tree',
          'If you switch it on, also in the text of the pages you load (off by default; the text stays on your device)',
          'From the address bar: type tb, a space, and what you are looking for',
          'The quick list (Alt+Shift+F, or the toolbar icon): favorites, open windows and closed named windows, with a search; name the current window there, mark it as a favorite or choose its list',
          'Jump to the active tab, or from one open window to the next',
        ],
        shots: [
          {
            name: 'search',
            alt: 'The search for “bat”: the matches highlighted in the whole tree.',
          },
          {
            name: 'quick-list',
            alt: 'The quick list: favorites, open windows and a closed named window, with a search field at the top.',
          },
        ],
      },
      {
        id: 'lists',
        title: 'Lists and devices',
        intro: 'Windows belong to lists, for example “Work” and “Home”.',
        points: [
          'Each device chooses how it shows a list: active in the tree, read only at the bottom, or not loaded',
          'Move windows between lists by dragging them onto a list’s head, in the quick list, or with “Move ›” and “Copy into list ›”; a list’s head moves or copies all its windows at once',
          'Windows opened from a window of a list stay in that list',
          'With a storage location, the lists of your other devices show up, read only at first',
          'A window open on two devices follows along: tabs opened, closed or moved on one do the same on the other',
          'Deleting a list makes a backup first, and Tab-Bat says so if another device may still use it',
        ],
        shots: [
          {
            name: 'lists',
            alt: 'Three lists in the tree: “Home” folded, “Work” with saved windows, and the private list “Health” with its mark. Below them the open windows of another device, read only.',
          },
        ],
      },
      {
        id: 'private',
        title: 'Private windows and private lists',
        intro: 'Private windows stay private.',
        points: [
          'They show in the tree while they are open, with everything a list can do, but kept in memory only: never saved, unless you keep one in a list',
          '“Keep as saved window” takes a private window into a list, if you want to keep one',
          'Nothing from private windows reaches backups or storage locations, unless they belong to a private list; nothing from any private window reaches the search in the text of pages or the address bar suggestions',
          'A private list has a key of its own: only devices with that key see it, others not even its name',
          'Another device joins a private list with an invitation, confirmed on both devices with the same comparison code',
          'A private list can open its windows as private windows; those are saved in the list, sealed with its key',
          'Private windows show only if you allow Tab-Bat in them in the browser’s extension settings',
        ],
      },
      {
        id: 'sync',
        title: 'Storage locations and sync',
        intro:
          'A storage location keeps your lists outside the browser and syncs them between your devices, also between Chrome and Firefox. There is no account.',
        points: [
          'A local folder that your cloud’s program syncs (Chrome only), a WebDAV server, or a Tab-Bat server you run yourself',
          'A Tab-Bat server tells your other devices about a change at once; the other storage locations sync every two minutes',
          'By default your lists are encrypted on your device, with a key only your devices have. Write the key down: without it, nobody can read them again. A device with a generated key shows it again with “Show key”',
          'A new device gets the key by joining: both devices show the same comparison code, and you confirm on both',
          'Each storage location shows when it last synced; a problem says whether Tab-Bat tries again or what you can do',
          'Your settings can sync too, section by section',
          'Never synced: private windows that belong to no private list, and which lists a device shows',
        ],
        link: {
          label: 'What a storage location still sees despite the encryption',
          route: 'privacy',
          hash: 'what-a-storage-location-still-sees',
        },
      },
      {
        id: 'backups',
        title: 'Backups, import and export',
        intro: 'A safety net for mistakes, and for moving.',
        points: [
          'Automatic backups at every browser start, hourly (adjustable), before larger deletions (a list, a clean-up, a smaller archive, deleting everything) and before an update of Tab-Bat',
          'If you like, a daily or weekly backup into the download folder, which stays when Tab-Bat is removed',
          'Each storage location keeps one backup per device and day; ⋯ → “Backup from a storage location …” brings one back, also from a Tab-Bat server',
          'Export all lists as a file; import Tab-Bat files, Tabs Outliner exports and bookmark files. An import adds and overwrites nothing, unless you choose to replace everything',
          'Export as bookmarks, for moving to another program',
          'Take your settings along as a file or a setup code',
        ],
      },
      {
        id: 'clean-up',
        title: 'Clean-up',
        intro: 'For trees that grew over the years.',
        points: [
          'Old tabs: saved tabs not used for a time you choose, from three months to three years, to delete or keep',
          'Duplicate tabs: the same address more than once in a list, and you pick the one to keep',
          'Open tabs, and tabs with a note or a favorite mark, are never suggested as old; a favorite window never goes as a whole',
          'Each clean-up makes a backup first and is one undo step',
          'Now and then Tab-Bat suggests a clean-up (monthly by default); nothing is deleted without you',
        ],
      },
      {
        id: 'appearance',
        title: 'Windows and appearance',
        intro: 'Tab-Bat in a window of its own, or in the browser’s side panel.',
        points: [
          'Its own window opens when the browser starts (on by default) and with Alt+Shift+Q, and remembers its position',
          'The side panel (in Firefox the sidebar) shows the whole tree beside any window, with Alt+Shift+S or from the quick list',
          'Docking: the Tab-Bat window at the edge of the screen, browser windows next to it (Chrome only)',
          'Built for large trees: hundreds of windows and thousands of tabs stay smooth',
          'Light, dark and high-contrast colors, more color schemes, and colors of your own',
          'In English and German, following the browser’s language',
          'A setup in five steps after installing; every setting shows its default',
          'A help you can search (Ctrl+F); after an update that brings something new, a line at the top of the tree says once what is new',
        ],
        shots: [
          {
            name: 'side-panel',
            alt: 'Tab-Bat in the browser’s side panel, scrolled to the window it is in.',
          },
          {
            name: 'many-tabs',
            alt: 'A large tree: 450 windows with 6,000 tabs, all folded, with the counter at the top.',
          },
        ],
        wideShot: {
          name: 'settings',
          alt: 'The settings page with the section “Appearance” open: the colors, and how unnamed windows are labeled.',
        },
      },
    ],
    browsers: {
      id: 'browsers',
      title: 'Chrome and Firefox',
      intro:
        'Tab-Bat runs in Chrome 116 or newer and in Firefox 140 or newer, and works the same in both. The main differences:',
      groups: [
        {
          title: 'Only in Chrome',
          points: [
            'A local folder as storage location',
            'Docking',
            'The side panel goes along to another window (Firefox’s sidebar stays in its window)',
            'Side by side (split view)',
            'Remembered window positions checked against the screens',
            'Opening file:// addresses, with “Allow access to file URLs”',
          ],
        },
        {
          title: 'Only in Firefox',
          points: [
            '“New tab below” in the tab strip’s menu',
            'Containers: a box marks a tab in a container; the container is kept, and saved tabs can open in it again',
          ],
        },
      ],
      note: 'Edge, Brave, Vivaldi and other Chromium browsers run the Chrome version and should work, but are not tested. Under Wayland on Linux, the window manager decides where windows appear, and docking does not work.',
    },
    tabsOutliner: {
      id: 'tabs-outliner',
      title: 'Coming from Tabs Outliner',
      intro:
        'Tab-Bat is inspired by Tabs Outliner, which has shown windows and tabs as a tree for many years. It is an independent program without any code from it and has no affiliation with its developer.',
      groups: [
        {
          title: 'Moving your tree',
          points: [
            'In Tabs Outliner, save your tree with “Export to file”',
            'In Tab-Bat: menu ⋯ → “Import (Tab-Bat or Tabs Outliner) …”, then choose the windows and the list',
            'Groups become sections; notes, separators and nesting come along',
            'An import adds saved windows and overwrites nothing (unless you choose to replace everything), and undo takes it back',
          ],
        },
        {
          title: 'The same way of working',
          points: [
            'Windows and tabs as one tree, in a window of its own',
            'Closed windows kept: named ones as saved windows, the others in the archive for a while',
            'Notes, separators (a note of just --- becomes one), nesting and the keyboard',
          ],
        },
        {
          title: 'Also in Tab-Bat',
          points: [
            'Chrome and Firefox',
            'Lists, and sync between your devices through a storage location you choose, end-to-end encrypted by default, without an account',
            'Private windows in the tree, and private lists',
            'Open source, under AGPL-3.0-or-later',
          ],
        },
      ],
    },
  },
  de: {
    title: 'Funktionen',
    description:
      'Was Tab-Bat kann: der Baum, Fenster schließen und öffnen, Suche, Listen, private Fenster, Abgleich, Backups und Aufräumen.',
    heading: 'Was Tab-Bat kann',
    lead: 'Ein Überblick, gegliedert wie die Beschreibung der Erweiterung selbst. Die Hilfe in Tab-Bat (der Knopf ?) erklärt jeden Teil genauer.',
    keysNote: 'Tasten für Windows und Linux; auf dem Mac ist Strg ⌘ und Alt ⌥.',
    tocLabel: 'Auf dieser Seite',
    sections: [
      {
        id: 'tree',
        title: 'Der Baum',
        intro:
          'Jedes Browserfenster ist ein Eintrag im Baum, mit seinen Tabs darunter, in einem eigenen Fenster.',
        points: [
          'Ein Tab, der aus einem anderen geöffnet wurde, steht als Unter-Tab darunter; Tab und Umschalt+Tab rücken ein und aus',
          'Fenster lassen sich benennen; unbenannte zeigen ihre Websites, deren Symbole oder ihren aktiven Tab',
          'Notizen sagen, warum etwas offen ist; Trennlinien beginnen Abschnitte, die Fenster zusammenfassen, mit Name, Farbe und Favoritenmarke',
          'Die Tabgruppen des Browsers stehen in ihrem Fenster; Umbenennen, Farben und Tabs hinein- oder herausziehen wirken in beide Richtungen',
          'Jeder Eintrag ist offen, gespeichert (im Browser geschlossen, im Baum behalten) oder im Archiv',
          'Jede Änderung wird sofort gespeichert',
        ],
        shots: [
          {
            name: 'tree',
            alt: 'Der Baum von Tab-Bat: drei offene Fenster mit ihren Tabs darunter, eines benannt und eines ein Favorit, und unter einem Abschnitt namens „Später“ gespeicherte Fenster mit einer Notiz.',
          },
        ],
      },
      {
        id: 'closing',
        title: 'Fenster schließen',
        intro:
          'Ein Fenster, das du schließt, bleibt im Baum, damit du später dort weitermachen kannst.',
        points: [
          '„Schließen und behalten“ schließt ein Fenster oder einen Tab im Browser; der Eintrag bleibt gespeichert. „Löschen“ nimmt ihn aus dem Baum',
          '„Andere Tabs schließen und behalten“ schließt alle anderen offenen Tabs eines Fensters; sie bleiben an ihrer Stelle gespeichert, und ein Rückgängig öffnet sie alle wieder',
          'Benannte Fenster, Favoriten, Fenster mit einer Tabgruppe als Favorit und Fenster auf „Nur einzeln öffnen“ bleiben dauerhaft als gespeicherte Fenster; Notizen und Tabs mit Notiz oder Favoritenmarke bleiben ebenfalls gespeichert',
          'Die anderen Fenster kommen ins Archiv am Ende ihrer Liste: standardmäßig die letzten 20, je Liste einstellbar bis 500, alle oder keine',
          'Ein einzelner Tab, den du im Browser schließt, geht, außer er hat eine Notiz oder ist ein Favorit; „Schließen und behalten“ in Tab-Bat behält ihn',
          'Strg+Z nimmt fast jede Änderung zurück, bis zu 30 Schritte; die automatischen Backups reichen weiter zurück',
          'Wenn der Browser beendet wird, kommen seine Fenster nicht ins Archiv: Beim nächsten Start verknüpft Tab-Bat sie wieder mit ihren Einträgen',
        ],
        shots: [
          {
            name: 'saved',
            alt: 'Der Baum, die ersten beiden offenen Fenster zugeklappt. Darunter, im Abschnitt „Später“, die gespeicherten Fenster „Urlaub 2027“ mit einer Notiz und „Rezepte“.',
          },
        ],
      },
      {
        id: 'working',
        title: 'Mit dem Baum arbeiten',
        intro: 'Klicken, ziehen oder die Tastatur: Fast alles hat ein Tastenkürzel.',
        points: [
          'Ein Klick wählt aus, ein Doppelklick öffnet, wie im Dateimanager; oder ein einfacher Klick öffnet, wie ein Link. Das wählst du bei der Einrichtung',
          'Tabs und Fenster ziehen, um sie umzusortieren, unterzuordnen oder zusammenzulegen; mit Strg wird kopiert (auf dem Mac ⌥); oder per Klick verschieben statt ziehen (Strg+X)',
          'Ein Kontextmenü mit allen Aktionen, für jede Art von Eintrag in derselben Reihenfolge',
          'Tastenkürzel im Baum und überall im Browser; die Hilfe zeigt sie alle',
          'Strg+C kopiert Einträge als Markdown für deine Notizen, Strg+V fügt sie wieder ein; „Mit Struktur kopieren“ behält Fenster, Unter-Tabs und Notizen',
          'Links, die du aus einer Seite oder einem anderen Programm hereinziehst, werden dort zu Tabs, wo du sie ablegst',
          'Rechtsklick auf einen Link in einer Seite: „Tab-Bat: Link hinzufügen zu ›“ bringt ihn in ein Fenster oder eine Tabgruppe, im Hintergrund geöffnet oder gespeichert',
          'Angeheftete Tabs und Tabs, die Ton abspielen, sind markiert und lassen sich im Baum anheften oder stummschalten',
          'Nebeneinander: zwei Tabs in der geteilten Ansicht von Chrome (nur Chrome)',
        ],
      },
      {
        id: 'opening',
        title: 'Öffnen',
        intro:
          'Ein gespeichertes Fenster oder ein gespeicherter Tab öffnet sich an seiner Stelle wieder.',
        points: [
          'Mit seinen Tabs, Gruppen, angehefteten Tabs und seiner Fensterposition, auf dem Bildschirm, auf dem es war',
          '„Die N zuletzt offenen Tabs öffnen“ öffnet nur die Tabs, die beim Schließen des Fensters offen waren',
          'Tab für Tab, für ein Fenster voller Tabs zum Abarbeiten: Schließt du einen Tab, kann der nächste oder ein zufälliger aufgehen',
          'Ein Fenster auf „Nur einzeln öffnen“ öffnet sich nie als Ganzes, nur Tab für Tab oder als Auswahl',
          'Bevor mehr als 50 Tabs auf einmal aufgehen, fragt Tab-Bat nach; die Zahl ist einstellbar',
          '„Alle Fenster schließen und behalten“, auf Wunsch auch gleich mit dem Beenden des Browsers',
          'Adressen, die Code ausführen könnten, öffnen sich über eine Seite, die sagt, warum, mit „Trotzdem öffnen“',
        ],
      },
      {
        id: 'finding',
        title: 'Finden',
        intro: 'Finde einen Tab mit dem wieder, woran du dich erinnerst.',
        points: [
          'Suche nach Titel, Adresse, Notiz und Fenstername, in deinen eigenen Worten: Füllwörter fallen weg, kleine Tippfehler zählen mit, die besten Treffer stehen oben',
          'Nur die Treffer mit ihren Fenstern, oder die Treffer markiert im ganzen Baum',
          'Wenn du es einschaltest, auch im Text der Seiten, die du lädst (standardmäßig aus; der Text bleibt auf deinem Gerät)',
          'Aus der Adressleiste: tb, ein Leerzeichen und wonach du suchst',
          'Die Schnellwahl (Alt+Umschalt+F oder das Symbol in der Symbolleiste): Favoriten, offene Fenster und geschlossene benannte Fenster, mit Suche; dort benennst du auch das aktuelle Fenster, markierst es als Favorit oder wählst seine Liste',
          'Zum aktiven Tab springen, oder von einem offenen Fenster zum nächsten',
        ],
        shots: [
          {
            name: 'search',
            alt: 'Die Suche nach „bat“: die Treffer im ganzen Baum markiert.',
          },
          {
            name: 'quick-list',
            alt: 'Die Schnellwahl: Favoriten, offene Fenster und ein geschlossenes benanntes Fenster, oben ein Suchfeld.',
          },
        ],
      },
      {
        id: 'lists',
        title: 'Listen und Geräte',
        intro: 'Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“.',
        points: [
          'Jedes Gerät wählt, wie es eine Liste zeigt: aktiv im Baum, nur lesend unten oder nicht geladen',
          'Fenster wechseln die Liste, wenn du sie auf den Kopf einer Liste ziehst, in der Schnellwahl oder mit „Verschieben ›“ und „In Liste kopieren ›“; der Kopf einer Liste verschiebt oder kopiert alle ihre Fenster auf einmal',
          'Fenster, die aus einem Fenster einer Liste geöffnet werden, bleiben in dieser Liste',
          'Mit einem Speicherort erscheinen die Listen deiner anderen Geräte, zuerst nur lesend',
          'Ein Fenster, das auf zwei Geräten offen ist, geht mit: Tabs, die auf einem geöffnet, geschlossen oder verschoben werden, tun das auf dem anderen auch',
          'Vor dem Löschen einer Liste entsteht ein Backup, und Tab-Bat sagt es dir, wenn ein anderes Gerät sie noch nutzen könnte',
        ],
        shots: [
          {
            name: 'lists',
            alt: 'Drei Listen im Baum: „Zuhause“ eingeklappt, „Arbeit“ mit gespeicherten Fenstern und die private Liste „Gesundheit“ mit ihrem Zeichen. Darunter die offenen Fenster eines anderen Geräts, nur lesend.',
          },
        ],
      },
      {
        id: 'private',
        title: 'Private Fenster und private Listen',
        intro: 'Private Fenster bleiben privat.',
        points: [
          'Sie stehen im Baum, solange sie offen sind, mit allem, was eine Liste kann, aber nur im Arbeitsspeicher: nie gespeichert, außer du übernimmst eines in eine Liste',
          '„Als gespeichertes Fenster übernehmen“ nimmt ein privates Fenster in eine Liste auf, wenn du eines behalten willst',
          'Nichts aus privaten Fenstern kommt in Backups oder Speicherorte, außer sie gehören zu einer privaten Liste; nichts aus privaten Fenstern kommt in die Suche im Text der Seiten oder die Vorschläge in der Adressleiste',
          'Eine private Liste hat einen eigenen Schlüssel: Nur Geräte mit diesem Schlüssel sehen sie, andere nicht einmal ihren Namen',
          'Ein anderes Gerät tritt einer privaten Liste mit einer Einladung bei, bestätigt auf beiden Geräten mit demselben Vergleichscode',
          'Eine private Liste kann ihre Fenster als private Fenster öffnen; die sind dann in der Liste gespeichert, versiegelt mit ihrem Schlüssel',
          'Private Fenster erscheinen nur, wenn du Tab-Bat in den Erweiterungs-Einstellungen des Browsers dafür zulässt',
        ],
      },
      {
        id: 'sync',
        title: 'Speicherorte und Abgleich',
        intro:
          'Ein Speicherort hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab, auch zwischen Chrome und Firefox. Es gibt kein Konto.',
        points: [
          'Ein lokaler Ordner, den das Programm deiner Cloud abgleicht (nur Chrome), ein WebDAV-Server oder ein Tab-Bat-Server, den du selbst betreibst',
          'Ein Tab-Bat-Server meldet eine Änderung sofort an deine anderen Geräte; die anderen Speicherorte gleichen alle zwei Minuten ab',
          'Standardmäßig werden deine Listen auf deinem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben. Schreib ihn auf: Ohne ihn kann niemand sie wieder lesen. Ein Gerät mit einem erzeugten Schlüssel zeigt ihn mit „Schlüssel zeigen“ wieder',
          'Ein neues Gerät bekommt den Schlüssel, indem es beitritt: Beide Geräte zeigen denselben Vergleichscode, und du bestätigst auf beiden',
          'Jeder Speicherort zeigt, wann er zuletzt abgeglichen hat; ein Problem sagt, ob Tab-Bat es noch einmal versucht oder was du tun kannst',
          'Auch deine Einstellungen können abgeglichen werden, Abschnitt für Abschnitt',
          'Nie abgeglichen: private Fenster, die zu keiner privaten Liste gehören, und welche Listen ein Gerät zeigt',
        ],
        link: {
          label: 'Was ein Speicherort trotz Verschlüsselung sieht',
          route: 'privacy',
          hash: 'was-ein-speicherort-trotzdem-sieht',
        },
      },
      {
        id: 'backups',
        title: 'Backups, Import und Export',
        intro: 'Ein Sicherheitsnetz für Fehler, und für den Umzug.',
        points: [
          'Automatische Backups bei jedem Browserstart, stündlich (einstellbar), vor größerem Löschen (eine Liste, ein Aufräumen, ein kleineres Archiv, alles löschen) und vor einem Update von Tab-Bat',
          'Auf Wunsch täglich oder wöchentlich ein Backup in den Download-Ordner, das bleibt, wenn Tab-Bat entfernt wird',
          'Jeder Speicherort hält ein Backup je Gerät und Tag; ⋯ → „Backup aus einem Speicherort …“ holt eines zurück, auch von einem Tab-Bat-Server',
          'Alle Listen als Datei exportieren; Tab-Bat-Dateien, Exporte von Tabs Outliner und Lesezeichen-Dateien importieren. Ein Import fügt hinzu und überschreibt nichts, außer du wählst, alles zu ersetzen',
          'Als Lesezeichen exportieren, für den Umzug in ein anderes Programm',
          'Deine Einstellungen als Datei oder Einrichtungscode mitnehmen',
        ],
      },
      {
        id: 'clean-up',
        title: 'Aufräumen',
        intro: 'Für Bäume, die über die Jahre gewachsen sind.',
        points: [
          'Alte Tabs: gespeicherte Tabs, die du eine Zeit lang nicht benutzt hast, von drei Monaten bis drei Jahren, zum Löschen oder Behalten',
          'Doppelte Tabs: dieselbe Adresse mehrfach in einer Liste, und du wählst, welche bleibt',
          'Offene Tabs und Tabs mit Notiz oder Favoritenmarke werden nie als alt vorgeschlagen; ein Fenster, das ein Favorit ist, geht nie als Ganzes',
          'Jedes Aufräumen macht vorher ein Backup und ist ein Schritt für Rückgängig',
          'Ab und zu schlägt Tab-Bat ein Aufräumen vor (standardmäßig monatlich); ohne dich wird nichts gelöscht',
        ],
      },
      {
        id: 'appearance',
        title: 'Fenster und Aussehen',
        intro: 'Tab-Bat in einem eigenen Fenster oder in der Seitenleiste des Browsers.',
        points: [
          'Das eigene Fenster öffnet sich beim Browserstart (standardmäßig an) und mit Alt+Umschalt+Q und merkt sich seine Position',
          'Die Seitenleiste zeigt den ganzen Baum neben jedem Fenster, mit Alt+Umschalt+S oder aus der Schnellwahl',
          'Andocken: das Tab-Bat-Fenster am Bildschirmrand, die Browserfenster daneben (nur Chrome)',
          'Auch für große Bäume: Hunderte Fenster und Tausende Tabs bleiben flüssig',
          'Helle, dunkle und kontrastreiche Farben, weitere Farbschemata und eigene Farben',
          'Auf Deutsch und Englisch, nach der Sprache des Browsers',
          'Eine Einrichtung in fünf Schritten nach der Installation; jede Einstellung zeigt ihren Standard',
          'Eine Hilfe, die du durchsuchen kannst (Strg+F); nach einem Update, das etwas Neues bringt, sagt eine Zeile oben im Baum einmal, was neu ist',
        ],
        shots: [
          {
            name: 'side-panel',
            alt: 'Tab-Bat in der Seitenleiste des Browsers, beim Fenster, in dem sie gerade ist.',
          },
          {
            name: 'many-tabs',
            alt: 'Ein großer Baum: 450 Fenster mit 6.000 Tabs, alle zugeklappt, oben die Zählung.',
          },
        ],
        wideShot: {
          name: 'settings',
          alt: 'Die Einstellungen mit dem geöffneten Abschnitt „Aussehen“: die Farben, und was unbenannte Fenster zeigen.',
        },
      },
    ],
    browsers: {
      id: 'browsers',
      title: 'Chrome und Firefox',
      intro:
        'Tab-Bat läuft in Chrome ab Version 116 und in Firefox ab Version 140 und arbeitet in beiden gleich. Die wichtigsten Unterschiede:',
      groups: [
        {
          title: 'Nur in Chrome',
          points: [
            'Ein lokaler Ordner als Speicherort',
            'Andocken',
            'Die Seitenleiste geht mit in ein anderes Fenster (in Firefox bleibt sie in ihrem Fenster)',
            'Nebeneinander (geteilte Ansicht)',
            'Gemerkte Fensterpositionen werden mit den Bildschirmen abgeglichen',
            'file://-Adressen öffnen, mit „Zugriff auf Datei-URLs zulassen“',
          ],
        },
        {
          title: 'Nur in Firefox',
          points: [
            '„Neuer Tab darunter“ im Menü der Tableiste',
            'Tab-Umgebungen: Ein Kästchen markiert einen Tab in einer Tab-Umgebung; sie bleibt erhalten, und gespeicherte Tabs können sich wieder darin öffnen',
          ],
        },
      ],
      note: 'Edge, Brave, Vivaldi und andere Chromium-Browser nutzen die Chrome-Version und sollten funktionieren, sind aber nicht getestet. Unter Wayland auf Linux entscheidet der Fenstermanager, wo Fenster erscheinen, und Andocken funktioniert nicht.',
    },
    tabsOutliner: {
      id: 'tabs-outliner',
      title: 'Umstieg von Tabs Outliner',
      intro:
        'Tab-Bat ist von Tabs Outliner inspiriert, das Fenster und Tabs seit vielen Jahren als Baum zeigt. Es ist ein eigenständiges Programm ohne Code daraus und hat nichts mit dessen Entwickler zu tun.',
      groups: [
        {
          title: 'Deinen Baum mitnehmen',
          points: [
            'In Tabs Outliner den Baum mit „Export to file“ speichern',
            'In Tab-Bat: Menü ⋯ → „Importieren (Tab-Bat oder Tabs Outliner) …“, dann die Fenster und die Liste wählen',
            'Gruppen werden zu Abschnitten; Notizen, Trennlinien und die Verschachtelung kommen mit',
            'Ein Import fügt gespeicherte Fenster hinzu und überschreibt nichts (außer du wählst, alles zu ersetzen), und Rückgängig nimmt ihn zurück',
          ],
        },
        {
          title: 'Dieselbe Arbeitsweise',
          points: [
            'Fenster und Tabs als ein Baum, in einem eigenen Fenster',
            'Geschlossene Fenster bleiben: benannte als gespeicherte Fenster, die anderen eine Zeit lang im Archiv',
            'Notizen, Trennlinien (eine Notiz aus nur --- wird zu einer), Verschachtelung und die Tastatur',
          ],
        },
        {
          title: 'Außerdem in Tab-Bat',
          points: [
            'Chrome und Firefox',
            'Listen, und Abgleich zwischen deinen Geräten über einen Speicherort deiner Wahl, standardmäßig Ende-zu-Ende-verschlüsselt, ohne Konto',
            'Private Fenster im Baum, und private Listen',
            'Open Source, unter AGPL-3.0-or-later',
          ],
        },
      ],
    },
  },
};
