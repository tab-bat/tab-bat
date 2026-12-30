import type { Language } from '../i18n/routes';

// The home page's texts. They say nothing the extension's documents do not say: the source
// is the store description (docs/store/chrome-en.md, chrome-de.md), README.md,
// docs/FEATURES.md and the setup's own words (src/lib/i18n/messages/setup.ts) of this
// repository, with the terms of its glossary. English and German say the same; neither is a
// word-for-word translation.
// The privacy statement is word for word the one in website/README.md ("Key messages").

interface KeyMessage {
  title: string;
  label: string;
  text: string;
}

interface Group {
  title: string;
  points: string[];
}

interface State {
  term: string;
  text: string;
}

/**
 * The sections of the home page below its top, in their order. Proposal of #208: "states"
 * after the top; the alternative is the order before, without it:
 * ['features', 'privacy', 'sync', 'download', 'tabsOutliner', 'openSource'].
 */
export const homeSections = [
  'states',
  'features',
  'privacy',
  'sync',
  'tabsOutliner',
  'download',
  'openSource',
] as const;

export interface HomeText {
  title: string;
  heading: string;
  lead: string;
  shotAlt: string;
  keyMessagesLabel: string;
  keyMessages: KeyMessage[];
  states: { heading: string; intro: string; items: State[]; note: string; shotAlt: string };
  features: { heading: string; intro: string; groups: Group[]; more: string };
  privacy: { heading: string; statement: string; more: string; policyLink: string };
  sync: {
    heading: string;
    intro: string;
    kindsLabel: string;
    kinds: string[];
    key: string;
    shotAlt: string;
    more: string;
  };
  tabsOutliner: { heading: string; paragraphs: string[]; more: string };
  download: {
    heading: string;
    versions: string;
    others: string;
    only: string;
  };
  openSource: {
    heading: string;
    licence: string;
    name: string;
    repo: string;
    repoLink: string;
    made: string;
  };
}

export const home: Record<Language, HomeText> = {
  en: {
    title: 'Tab-Bat: all your windows and tabs as one tree',
    heading: 'All your windows and tabs as one tree.',
    lead: 'Tab-Bat shows all your browser windows and their tabs as one tree, in a window of its own. It keeps the windows you close: named ones for good, the others in the archive for a while. Tab-Bat is an open source browser extension for Chrome and Firefox.',
    shotAlt:
      'The Tab-Bat tree: three open windows with their tabs nested below them, one named and one a favorite, and below a section named “Later” saved windows with a note.',
    keyMessagesLabel: 'In short',
    keyMessages: [
      {
        title: 'Close windows, open them again later',
        label: 'saved windows · archive · undo',
        text: 'Named and favorite windows stay for good as saved windows, the others in the archive for a while. Undo takes back almost every change, and automatic backups keep older states.',
      },
      {
        title: 'Your data stays yours',
        label: 'no account · no analytics',
        text: 'Without a storage location, everything stays in the browser. Nothing goes to the developer.',
      },
      {
        title: 'Sync without an account',
        label: 'folder (Chrome) · WebDAV · Tab-Bat server',
        text: 'Your lists sync through a storage location you choose, end-to-end encrypted by default. This works between Chrome and Firefox too.',
      },
      {
        title: 'Private windows stay private',
        label: 'stored only if you choose',
        text: 'They show in the tree while they are open. Tab-Bat never stores them unless you keep one in a list, add a link or page from one after Tab-Bat asks, or set a private list to open its windows privately.',
      },
      {
        title: 'Open source and free',
        label: 'AGPL-3.0-or-later',
        text: 'For Chrome and Firefox, in English and German.',
      },
    ],
    states: {
      heading: 'Open, saved, archived',
      intro:
        'Every window and tab in the tree is in one of three states. The setup explains them in its first step.',
      items: [
        {
          term: 'Open',
          text: 'Open in the browser right now. Its icon is in color, and an open window has a lightly colored background.',
        },
        {
          term: 'Saved',
          text: 'Closed in the browser and kept in the tree, in gray. When you open it, it comes back in its place, with its tabs, groups and window position.',
        },
        {
          term: 'Archive',
          text: 'When you close an unnamed window, it goes to the archive at the end of its list. By default each list keeps the last 20 there, and you can keep more, all or none.',
        },
      ],
      note: 'A window stays saved for good when it is named, a favorite, holds a favorite tab group or is set to “Open tabs one by one only”. A window with notes keeps its notes and its tabs with a note or a favorite mark. A single tab you close in the browser is not kept unless it has a note or a favorite mark. Closed with “Close and keep” in Tab-Bat, it stays.',
      shotAlt:
        'The first step of Tab-Bat’s setup over the tree, “How Tab-Bat works”: the three states Open, Saved and Archive, each with a line that explains it.',
    },
    features: {
      heading: 'What it does',
      intro: 'A short overview. The features page describes every part in detail.',
      more: 'All features',
      groups: [
        {
          title: 'The tree',
          points: [
            'Tabs below the tab they came from, as child tabs',
            'Named windows, notes, separators and sections',
            'The browser’s tab groups, both ways',
            'Cleaning up old and duplicate tabs when the tree has grown',
            'Built for large trees with hundreds of windows and thousands of tabs',
          ],
        },
        {
          title: 'Close and keep',
          points: [
            'Close windows and tabs and keep them, to open them again later',
            'Open a saved window as a whole, only the tabs open last, or tab by tab',
            '“Close the other tabs and keep them”, taken back with one undo',
            'Undo for almost every change, up to 30 steps',
          ],
        },
        {
          title: 'Finding things',
          points: [
            'Search by title, address, note and window name, in your own words',
            'From the address bar: tb, a space, and what you are looking for',
            'Favorites and the quick list (Alt+Shift+F)',
            'Optional search in the text of the pages open when you switch it on and of those you load later: off by default, and the text stays on your device',
          ],
        },
        {
          title: 'Lists and devices',
          points: [
            'Windows belong to lists, for example “Work” and “Home”',
            'Each device chooses which lists it shows',
            'Private windows in the tree, and private lists with a key of their own',
          ],
        },
        {
          title: 'Working with it',
          points: [
            'Click, drag or use the keyboard: almost everything has a key',
            '“Tab-Bat: Add link to ›” in the browser’s right-click menu puts a link into a window or tab group',
            'Copy entries as Markdown for your notes',
            'The tree in the browser’s side panel (in Firefox the sidebar), or docked at the edge of the screen (Chrome only)',
          ],
        },
        {
          title: 'Safety net',
          points: [
            'Automatic backups, also before every update of Tab-Bat',
            'Each storage location keeps a backup per device and day',
            'Export and import: Tab-Bat files, Tabs Outliner exports, bookmark files, OneTab’s list (also a group copied there) and its HTML export, and Session Buddy’s JSON export',
            'A backup into the download folder if you want one',
          ],
        },
      ],
    },
    privacy: {
      heading: 'Privacy',
      statement:
        'Without a storage location, everything stays in the browser. With one, your lists go only to the place you set up, end-to-end encrypted by default. Nothing goes to the developer, and there are no analytics.',
      more: 'There is no account, no server of the developer, no tracking and no advertising. Like the browser itself, the tree may load a tab’s icon from the tab’s website. “Get missing titles” opens the pages of saved tabs for a moment, only when you choose it, and the websites see a visit.',
      policyLink: 'What is stored where, and what a storage location can still see',
    },
    sync: {
      heading: 'Sync and storage locations',
      intro:
        'A storage location you choose keeps your lists outside the browser and syncs them between your devices, also between Chrome and Firefox. It can be:',
      kindsLabel: 'Storage location',
      kinds: [
        'A folder that your cloud’s program syncs: OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing … (Chrome only)',
        'A WebDAV server',
        'A Tab-Bat server you run yourself',
      ],
      key: 'By default your lists are encrypted on your device, with a key only your devices have. Write the key down. Without it, nobody can read your lists again.',
      more: 'How sync works, and what never syncs',
      shotAlt:
        'Three lists in the tree: “Home” folded, “Work” with saved windows, and the private list “Health” with its mark. Below them the open windows of another device, read only.',
    },
    tabsOutliner: {
      heading: 'Coming from Tabs Outliner',
      paragraphs: [
        'Tab-Bat is inspired by Tabs Outliner, which has shown windows and tabs as a tree for many years. Tab-Bat is an independent program. It does not contain any code from Tabs Outliner and has no affiliation with its developer.',
        'Tab-Bat imports Tabs Outliner exports (menu ⋯ → “Import …”). Groups become sections, and notes, separators and nesting come along. An import adds saved windows and overwrites nothing, unless you choose to replace everything.',
      ],
      more: 'Moving from Tabs Outliner',
    },
    download: {
      heading: 'Download',
      versions: 'Tab-Bat runs in Chrome 116 or newer and in Firefox 140 or newer.',
      others:
        'Other Chromium browsers such as Edge, Brave and Vivaldi run the Chrome version and should work, but are not tested.',
      only: 'The real Tab-Bat comes only from these two store listings and the releases on GitHub.',
    },
    openSource: {
      heading: 'Open source',
      licence:
        'Tab-Bat is free software under the GNU Affero General Public License (AGPL-3.0-or-later).',
      name: 'The name Tab-Bat and its icon are not under that licence. A modified version uses a name and icon of its own.',
      repo: 'Source code, questions and bug reports:',
      repoLink: 'Tab-Bat on GitHub',
      made: 'Tab-Bat is made by one maintainer together with Claude, an AI model by Anthropic.',
    },
  },
  de: {
    title: 'Tab-Bat: alle Fenster und Tabs als ein Baum',
    heading: 'Alle Fenster und Tabs als ein Baum.',
    lead: 'Tab-Bat zeigt alle deine Browserfenster und ihre Tabs als einen Baum, in einem eigenen Fenster. Es hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv. Tab-Bat ist eine Open-Source-Erweiterung für Chrome und Firefox.',
    shotAlt:
      'Der Baum von Tab-Bat: drei offene Fenster mit ihren Tabs darunter, eines benannt und eines ein Favorit, und unter einem Abschnitt namens „Später“ gespeicherte Fenster mit einer Notiz.',
    keyMessagesLabel: 'In Kürze',
    keyMessages: [
      {
        title: 'Fenster schließen, später wieder öffnen',
        label: 'gespeicherte Fenster · Archiv · Rückgängig',
        text: 'Benannte Fenster und Favoriten bleiben dauerhaft als gespeicherte Fenster, die anderen eine Zeit lang im Archiv. Rückgängig nimmt fast jede Änderung zurück, und automatische Backups bewahren ältere Stände auf.',
      },
      {
        title: 'Deine Daten bleiben deine',
        label: 'kein Konto · keine Analyse',
        text: 'Ohne Speicherort bleibt alles im Browser. Nichts geht an den Entwickler.',
      },
      {
        title: 'Abgleich ohne Konto',
        label: 'Ordner (Chrome) · WebDAV · Tab-Bat-Server',
        text: 'Deine Listen gleichen sich über einen Speicherort ab, den du wählst, standardmäßig Ende-zu-Ende-verschlüsselt. Das geht auch zwischen Chrome und Firefox.',
      },
      {
        title: 'Private Fenster bleiben privat',
        label: 'nur gespeichert, wenn du willst',
        text: 'Solange sie offen sind, stehen sie im Baum. Gespeichert werden sie nie, außer du übernimmst eines in eine Liste, fügst nach einer Rückfrage von Tab-Bat einen Link oder eine Seite daraus hinzu oder lässt eine private Liste ihre Fenster privat öffnen.',
      },
      {
        title: 'Open Source und kostenlos',
        label: 'AGPL-3.0-or-later',
        text: 'Für Chrome und Firefox, auf Deutsch und Englisch.',
      },
    ],
    states: {
      heading: 'Offen, gespeichert, archiviert',
      intro:
        'Jedes Fenster und jeder Tab im Baum ist in einem von drei Zuständen. Die Einrichtung erklärt sie im ersten Schritt.',
      items: [
        {
          term: 'Offen',
          text: 'Gerade im Browser offen. Die Symbole sind farbig, offene Fenster leicht farbig hinterlegt.',
        },
        {
          term: 'Gespeichert',
          text: 'Im Browser geschlossen, im Baum grau aufgehoben. Öffnest du es, kommt es an seiner Stelle zurück, mit seinen Tabs, Gruppen und seiner Fensterposition.',
        },
        {
          term: 'Archiv',
          text: 'Schließt du ein unbenanntes Fenster, kommt es ins Archiv am Ende seiner Liste. Jede Liste behält dort standardmäßig die letzten 20, du kannst aber auch mehr, alle oder keine behalten.',
        },
      ],
      note: 'Ein Fenster bleibt dauerhaft gespeichert, wenn es benannt ist, ein Favorit ist, eine Tabgruppe als Favorit hat oder auf „Nur einzeln öffnen“ steht. Ein Fenster mit Notizen behält seine Notizen und seine Tabs mit Notiz oder Favoritenmarke. Schließt du einen einzelnen Tab im Browser, bleibt er nur mit Notiz oder Favoritenmarke erhalten. Mit „Schließen und behalten“ in Tab-Bat bleibt er auch ohne.',
      shotAlt:
        'Der erste Schritt der Einrichtung von Tab-Bat über dem Baum, „So funktioniert Tab-Bat“: die drei Zustände Offen, Gespeichert und Archiv, jeder mit einer Zeile, die ihn erklärt.',
    },
    features: {
      heading: 'Was es kann',
      intro: 'Ein kurzer Überblick. Die Seite „Funktionen“ beschreibt jeden Teil genauer.',
      more: 'Alle Funktionen',
      groups: [
        {
          title: 'Der Baum',
          points: [
            'Tabs unter dem Tab, aus dem sie kamen, als Unter-Tabs',
            'Benannte Fenster, Notizen, Trenner und Abschnitte',
            'Die Tabgruppen des Browsers, in beide Richtungen',
            'Alte und doppelte Tabs aufräumen, wenn der Baum gewachsen ist',
            'Auch für große Bäume mit Hunderten Fenstern und Tausenden Tabs',
          ],
        },
        {
          title: 'Schließen und behalten',
          points: [
            'Fenster und Tabs schließen und behalten, um sie später wieder zu öffnen',
            'Ein gespeichertes Fenster als Ganzes öffnen, nur die zuletzt offenen Tabs oder Tab für Tab',
            '„Andere Tabs schließen und behalten“; ein Rückgängig nimmt es zurück',
            'Rückgängig für fast jede Änderung, bis zu 30 Schritte',
          ],
        },
        {
          title: 'Finden',
          points: [
            'Suche nach Titel, Adresse, Notiz und Fenstername, in deinen eigenen Worten',
            'Aus der Adressleiste: tb, ein Leerzeichen und wonach du suchst',
            'Favoriten und die Schnellwahl (Alt+Umschalt+F)',
            'Auf Wunsch auch im Text der Seiten suchen, die beim Einschalten offen sind und die du danach lädst: standardmäßig aus, der Text bleibt auf deinem Gerät',
          ],
        },
        {
          title: 'Listen und Geräte',
          points: [
            'Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“',
            'Jedes Gerät wählt, welche Listen es zeigt',
            'Private Fenster im Baum und private Listen mit eigenem Schlüssel',
          ],
        },
        {
          title: 'Damit arbeiten',
          points: [
            'Klicken, ziehen oder die Tastatur: Fast alles hat ein Tastenkürzel',
            '„Tab-Bat: Link hinzufügen zu ›“ im Rechtsklick-Menü des Browsers bringt einen Link in ein Fenster oder eine Tabgruppe',
            'Einträge als Markdown für deine Notizen kopieren',
            'Der Baum in der Seitenleiste des Browsers oder angedockt am Bildschirmrand (nur Chrome)',
          ],
        },
        {
          title: 'Sicherheitsnetz',
          points: [
            'Automatische Backups, auch vor jedem Update von Tab-Bat',
            'Jeder Speicherort bewahrt ein Backup je Gerät und Tag auf',
            'Export und Import: Tab-Bat-Dateien, Exporte von Tabs Outliner, Lesezeichen-Dateien, die Liste von OneTab (auch eine dort kopierte Gruppe), der HTML-Export von OneTab und der JSON-Export von Session Buddy',
            'Auf Wunsch ein Backup in den Download-Ordner',
          ],
        },
      ],
    },
    privacy: {
      heading: 'Datenschutz',
      statement:
        'Ohne Speicherort bleibt alles im Browser. Mit einem gehen deine Listen nur an den Speicherort, den du eingerichtet hast, standardmäßig Ende-zu-Ende-verschlüsselt. Nichts geht an den Entwickler, und es gibt keine Analyse.',
      more: 'Es gibt kein Konto, keinen Server des Entwicklers, kein Tracking und keine Werbung. Wie der Browser selbst kann der Baum das Symbol eines Tabs von dessen Website laden. „Fehlende Titel holen“ öffnet die Seiten gespeicherter Tabs kurz, nur wenn du es auswählst, und die Websites sehen einen Besuch.',
      policyLink: 'Was wo gespeichert ist und was ein Speicherort trotzdem sieht',
    },
    sync: {
      heading: 'Abgleich und Speicherorte',
      intro:
        'Ein Speicherort, den du wählst, bewahrt deine Listen außerhalb des Browsers auf und gleicht sie zwischen deinen Geräten ab, auch zwischen Chrome und Firefox. Infrage kommen:',
      kindsLabel: 'Speicherort',
      kinds: [
        'Ein Ordner, den das Programm deiner Cloud abgleicht: OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing … (nur Chrome)',
        'Ein WebDAV-Server',
        'Ein Tab-Bat-Server, den du selbst betreibst',
      ],
      key: 'Standardmäßig verschlüsselt Tab-Bat deine Listen auf deinem Gerät, mit einem Schlüssel, den nur deine Geräte haben. Schreib den Schlüssel auf. Ohne ihn kann niemand deine Listen wieder lesen.',
      more: 'Wie der Abgleich funktioniert und was nie abgeglichen wird',
      shotAlt:
        'Drei Listen im Baum: „Zuhause“ eingeklappt, „Arbeit“ mit gespeicherten Fenstern und die private Liste „Gesundheit“ mit ihrem Zeichen. Darunter die offenen Fenster eines anderen Geräts, nur lesend.',
    },
    tabsOutliner: {
      heading: 'Umstieg von Tabs Outliner',
      paragraphs: [
        'Tab-Bat ist von Tabs Outliner inspiriert, das Fenster und Tabs seit vielen Jahren als Baum zeigt. Tab-Bat ist ein eigenständiges Programm ohne Code von Tabs Outliner und hat nichts mit dessen Entwickler zu tun.',
        'Tab-Bat importiert die Exportdateien von Tabs Outliner (Menü ⋯ → „Importieren …“). Aus Gruppen werden Abschnitte; Notizen, Trenner und die Verschachtelung kommen mit. Ein Import fügt gespeicherte Fenster hinzu und überschreibt nichts, außer du wählst, alles zu ersetzen.',
      ],
      more: 'Der Umstieg von Tabs Outliner',
    },
    download: {
      heading: 'Download',
      versions: 'Tab-Bat läuft in Chrome ab Version 116 und in Firefox ab Version 140.',
      others:
        'Andere Chromium-Browser wie Edge, Brave und Vivaldi nutzen die Chrome-Version und sollten funktionieren, sind aber nicht getestet.',
      only: 'Das echte Tab-Bat gibt es nur über diese beiden Store-Einträge und die Releases auf GitHub.',
    },
    openSource: {
      heading: 'Open Source',
      licence:
        'Tab-Bat ist freie Software unter der GNU Affero General Public License (AGPL-3.0-or-later).',
      name: 'Der Name Tab-Bat und sein Symbol fallen nicht unter diese Lizenz. Eine veränderte Fassung braucht einen eigenen Namen und ein eigenes Symbol.',
      repo: 'Quellcode, Fragen und Fehlermeldungen:',
      repoLink: 'Tab-Bat auf GitHub',
      made: 'Ein Maintainer entwickelt Tab-Bat zusammen mit Claude, einem KI-Modell von Anthropic.',
    },
  },
};
