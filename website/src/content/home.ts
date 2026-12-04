import type { Language } from '../i18n/routes';

// The home page's texts. They say nothing the extension's documents do not say: the source
// is the store description (docs/store/chrome-en.md, chrome-de.md), README.md and
// docs/FEATURES.md of this repository, with the terms of its glossary.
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

export interface HomeText {
  title: string;
  heading: string;
  lead: string;
  shotAlt: string;
  keyMessagesLabel: string;
  keyMessages: KeyMessage[];
  features: { heading: string; intro: string; groups: Group[]; more: string };
  privacy: { heading: string; statement: string; more: string; policyLink: string };
  sync: {
    heading: string;
    intro: string;
    kindsLabel: string;
    kinds: string[];
    key: string;
    shotAlt: string;
  };
  tabsOutliner: { heading: string; paragraphs: string[]; more: string };
  download: {
    heading: string;
    versions: string;
    others: string;
    only: string;
  };
  openSource: { heading: string; licence: string; repo: string; repoLink: string; made: string };
}

export const home: Record<Language, HomeText> = {
  en: {
    title: 'Tab-Bat: all your windows and tabs as one tree',
    heading: 'All your windows and tabs as one tree.',
    lead: 'Tab-Bat keeps the windows you close: named ones for good, the others in the archive for a while. A click opens them again. A browser extension for Chrome and Firefox, open source.',
    shotAlt:
      'The Tab-Bat tree: three open windows with their tabs nested below them, one named and one a favorite, and below a section named “Later” saved windows with a note.',
    keyMessagesLabel: 'In short',
    keyMessages: [
      {
        title: 'Close windows, pick up later',
        label: 'saved windows · archive · undo',
        text: 'Named and favorite windows stay for good as saved windows, the others in the archive for a while. Undo for almost everything, and automatic backups.',
      },
      {
        title: 'Your data stays yours',
        label: 'no account · no analytics',
        text: 'Without a storage location everything stays in the browser. Nothing goes to the developer.',
      },
      {
        title: 'Sync without an account',
        label: 'folder (Chrome) · WebDAV · Tab-Bat server',
        text: 'Through a storage location you choose, end-to-end encrypted by default, also between Chrome and Firefox.',
      },
      {
        title: 'Private windows stay private',
        label: 'stored only if you choose',
        text: 'They show in the tree while they are open and are never stored, unless you keep one in a list or a private list opens its windows privately.',
      },
      {
        title: 'Open source and free',
        label: 'AGPL-3.0-or-later',
        text: 'For Chrome and Firefox, in English and German.',
      },
    ],
    features: {
      heading: 'What it does',
      intro:
        'Tab-Bat shows all your browser windows and their tabs as one tree, in a window of its own.',
      more: 'All features',
      groups: [
        {
          title: 'The tree',
          points: [
            'Windows and tabs, tabs nested below the tab they came from',
            'Notes, separators and sections',
            'The browser’s tab groups',
          ],
        },
        {
          title: 'Closing windows',
          points: [
            'A window you close is kept in the tree',
            'Named and favorite windows for good as saved windows; notes, and tabs with a note or a favorite mark, stay saved too',
            'The others in the archive for a while: the last 20 per list, more or none if you like',
            'A click opens them again, as a whole or tab by tab',
            'A single tab you close in the browser goes, unless it has a note or is a favorite; “Close and keep” in Tab-Bat keeps it',
          ],
        },
        {
          title: 'Lists',
          points: [
            'Windows belong to lists, for example “Work” and “Home”',
            'Each device chooses which lists it loads',
          ],
        },
        {
          title: 'Finding things',
          points: [
            'Search in the tree, and from the address bar with the keyword “tb”',
            'Favorites and a quick list (Alt+Shift+F)',
            'If you switch it on, search in the text of the pages you load (off by default; the text stays on your device)',
          ],
        },
        {
          title: 'Working with it',
          points: [
            'Keyboard shortcuts for almost everything, undo and redo',
            'Links from any page into a window or tab group, with the right-click menu',
            'The tree in the browser’s side panel (in Firefox the sidebar)',
            'Docking: the Tab-Bat window at the edge of the screen, browser windows next to it (Chrome only)',
            'Built for large trees with hundreds of windows and thousands of tabs',
          ],
        },
        {
          title: 'Safety net',
          points: [
            'Automatic backups',
            'Export and import, also of bookmark files',
            'A backup into the download folder if you want one',
          ],
        },
      ],
    },
    privacy: {
      heading: 'Privacy',
      statement:
        'Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics.',
      more: 'There is no account, no server of the developer, no tracking and no advertising. Like the browser itself, the tree may load a tab’s icon from the tab’s website.',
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
      key: 'By default your lists are encrypted on your device, with a key only your devices have.',
      shotAlt:
        'Three lists in the tree: “Home” folded, “Work” with saved windows, and the private list “Health” with its mark. Below them the open windows of another device, read only.',
    },
    tabsOutliner: {
      heading: 'Coming from Tabs Outliner',
      paragraphs: [
        'Tab-Bat is inspired by Tabs Outliner, which has shown windows and tabs as a tree for many years. It is an independent program without any code from it and has no affiliation with its developer.',
        'Tab-Bat imports Tabs Outliner exports (menu ⋯ → “Import (Tab-Bat or Tabs Outliner) …”): groups become sections, and notes, separators and nesting come along. An import adds saved windows and overwrites nothing, unless you choose to replace everything.',
      ],
      more: 'Moving from Tabs Outliner, step by step',
    },
    download: {
      heading: 'Download',
      versions: 'Tab-Bat runs in Chrome 116 or newer and in Firefox 140 or newer.',
      others:
        'Other Chromium browsers such as Edge, Brave and Vivaldi run the Chrome version and should work, but are not tested.',
      only: 'Only these two listings and the releases of the repository are Tab-Bat.',
    },
    openSource: {
      heading: 'Open source',
      licence:
        'Tab-Bat is free software under the GNU Affero General Public License (AGPL-3.0-or-later).',
      repo: 'Source code, questions and bug reports:',
      repoLink: 'Tab-Bat on GitHub',
      made: 'Tab-Bat is made by one maintainer together with Claude, an AI model by Anthropic.',
    },
  },
  de: {
    title: 'Tab-Bat: alle Fenster und Tabs als ein Baum',
    heading: 'Alle Fenster und Tabs als ein Baum.',
    lead: 'Tab-Bat hebt geschlossene Fenster auf: benannte dauerhaft, die anderen eine Zeit lang im Archiv. Ein Klick öffnet sie wieder. Eine Erweiterung für Chrome und Firefox, Open Source.',
    shotAlt:
      'Der Baum von Tab-Bat: drei offene Fenster mit ihren Tabs darunter, eines benannt und eines ein Favorit, und unter einem Abschnitt namens „Später“ gespeicherte Fenster mit einer Notiz.',
    keyMessagesLabel: 'In Kürze',
    keyMessages: [
      {
        title: 'Fenster schließen, später weitermachen',
        label: 'gespeicherte Fenster · Archiv · Rückgängig',
        text: 'Benannte Fenster und Favoriten bleiben dauerhaft als gespeicherte Fenster, die anderen eine Zeit lang im Archiv. Rückgängig für fast alles, dazu automatische Backups.',
      },
      {
        title: 'Deine Daten bleiben deine',
        label: 'kein Konto · keine Analyse',
        text: 'Ohne Speicherort bleibt alles im Browser. Nichts geht an den Entwickler.',
      },
      {
        title: 'Abgleich ohne Konto',
        label: 'Ordner (Chrome) · WebDAV · Tab-Bat-Server',
        text: 'Über einen Speicherort, den du wählst, standardmäßig Ende-zu-Ende-verschlüsselt, auch zwischen Chrome und Firefox.',
      },
      {
        title: 'Private Fenster bleiben privat',
        label: 'nur gespeichert, wenn du willst',
        text: 'Sie stehen im Baum, solange sie offen sind, und werden nie gespeichert, außer du übernimmst eines in eine Liste oder eine private Liste öffnet ihre Fenster privat.',
      },
      {
        title: 'Open Source und kostenlos',
        label: 'AGPL-3.0-or-later',
        text: 'Für Chrome und Firefox, auf Deutsch und Englisch.',
      },
    ],
    features: {
      heading: 'Was es kann',
      intro:
        'Tab-Bat zeigt alle deine Browserfenster und ihre Tabs als einen Baum, in einem eigenen Fenster.',
      more: 'Alle Funktionen',
      groups: [
        {
          title: 'Der Baum',
          points: [
            'Fenster und Tabs, Tabs unter dem Tab, aus dem sie kamen',
            'Notizen, Trennlinien und Abschnitte',
            'Die Tabgruppen des Browsers',
          ],
        },
        {
          title: 'Fenster schließen',
          points: [
            'Ein Fenster, das du schließt, bleibt im Baum',
            'Benannte Fenster und Favoriten dauerhaft als gespeicherte Fenster; Notizen und Tabs mit Notiz oder Favoritenmarke bleiben ebenfalls gespeichert',
            'Die anderen eine Zeit lang im Archiv: die letzten 20 pro Liste, auf Wunsch mehr oder keine',
            'Ein Klick öffnet sie wieder, als Ganzes oder Tab für Tab',
            'Ein einzelner Tab, den du im Browser schließt, geht, außer er hat eine Notiz oder ist ein Favorit; „Schließen und behalten“ in Tab-Bat behält ihn',
          ],
        },
        {
          title: 'Listen',
          points: [
            'Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“',
            'Jedes Gerät wählt, welche Listen es lädt',
          ],
        },
        {
          title: 'Finden',
          points: [
            'Suche im Baum, und aus der Adressleiste mit dem Stichwort „tb“',
            'Favoriten und eine Schnellwahl (Alt+Umschalt+F)',
            'Wenn du es einschaltest, Suche im Text der Seiten, die du lädst (standardmäßig aus; der Text bleibt auf deinem Gerät)',
          ],
        },
        {
          title: 'Damit arbeiten',
          points: [
            'Tastenkürzel für fast alles, Rückgängig und Wiederholen',
            'Links aus jeder Seite per Rechtsklick in ein Fenster oder eine Tabgruppe',
            'Der Baum in der Seitenleiste des Browsers',
            'Andocken: das Tab-Bat-Fenster am Bildschirmrand, die Browserfenster daneben (nur Chrome)',
            'Auch für große Bäume mit Hunderten Fenstern und Tausenden Tabs',
          ],
        },
        {
          title: 'Sicherheitsnetz',
          points: [
            'Automatische Backups',
            'Export und Import, auch von Lesezeichen-Dateien',
            'Auf Wunsch ein Backup in den Download-Ordner',
          ],
        },
      ],
    },
    privacy: {
      heading: 'Datenschutz',
      statement:
        'Ohne Speicherort bleibt alles im Browser; mit einem gehen deine Listen, standardmäßig Ende-zu-Ende-verschlüsselt, nur an den Speicherort, den du eingerichtet hast. Nichts geht an den Entwickler, keine Analyse.',
      more: 'Es gibt kein Konto, keinen Server des Entwicklers, kein Tracking und keine Werbung. Wie der Browser selbst lädt der Baum das Symbol eines Tabs unter Umständen von dessen Website.',
      policyLink: 'Was wo gespeichert ist und was ein Speicherort trotzdem sieht',
    },
    sync: {
      heading: 'Abgleich und Speicherorte',
      intro:
        'Ein Speicherort, den du wählst, hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab, auch zwischen Chrome und Firefox. Das kann sein:',
      kindsLabel: 'Speicherort',
      kinds: [
        'Ein Ordner, den das Programm deiner Cloud abgleicht: OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing … (nur Chrome)',
        'Ein WebDAV-Server',
        'Ein Tab-Bat-Server, den du selbst betreibst',
      ],
      key: 'Standardmäßig werden deine Listen auf deinem Gerät verschlüsselt, mit einem Schlüssel, den nur deine Geräte haben.',
      shotAlt:
        'Drei Listen im Baum: „Zuhause“ eingeklappt, „Arbeit“ mit gespeicherten Fenstern und die private Liste „Gesundheit“ mit ihrem Zeichen. Darunter die offenen Fenster eines anderen Geräts, nur lesend.',
    },
    tabsOutliner: {
      heading: 'Umstieg von Tabs Outliner',
      paragraphs: [
        'Tab-Bat ist von Tabs Outliner inspiriert, das Fenster und Tabs seit vielen Jahren als Baum zeigt. Es ist ein eigenständiges Programm ohne Code daraus und hat nichts mit dessen Entwickler zu tun.',
        'Tab-Bat importiert die Exportdateien von Tabs Outliner (Menü ⋯ → „Importieren (Tab-Bat oder Tabs Outliner) …“): Gruppen werden zu Abschnitten, Notizen, Trennlinien und die Verschachtelung kommen mit. Ein Import fügt gespeicherte Fenster hinzu und überschreibt nichts, außer du wählst, alles zu ersetzen.',
      ],
      more: 'Der Umstieg von Tabs Outliner, Schritt für Schritt',
    },
    download: {
      heading: 'Download',
      versions: 'Tab-Bat läuft in Chrome ab Version 116 und in Firefox ab Version 140.',
      others:
        'Andere Chromium-Browser wie Edge, Brave und Vivaldi nutzen die Chrome-Version und sollten funktionieren, sind aber nicht getestet.',
      only: 'Nur diese beiden Einträge und die Releases des Repositorys sind Tab-Bat.',
    },
    openSource: {
      heading: 'Open Source',
      licence:
        'Tab-Bat ist freie Software unter der GNU Affero General Public License (AGPL-3.0-or-later).',
      repo: 'Quellcode, Fragen und Fehlermeldungen:',
      repoLink: 'Tab-Bat auf GitHub',
      made: 'Tab-Bat entsteht durch einen Maintainer zusammen mit Claude, einem KI-Modell von Anthropic.',
    },
  },
};
