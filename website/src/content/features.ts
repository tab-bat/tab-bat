import type { Language, RouteKey } from '../i18n/routes';
import { links } from '../lib/links';

// The features page's texts. Source: docs/FEATURES.md of this repository, grouped as it is
// there (website/README.md, "Pages"), checked against the extension's own texts
// (src/lib/i18n/messages/): menu labels are quoted exactly as the extension shows them in
// that language. Say nothing FEATURES.md does not say; keep its limits (Chrome only,
// defaults, what is not kept). Terms follow the glossary: favorite (Favorit), never star;
// sync (abgleichen). English and German say the same; neither is a word-for-word translation.

export interface Shot {
  /** A screenshot name in src/assets/screenshots/<lang>/<theme>/ (website/README.md, "Screenshots"). */
  name: string;
  alt: string;
}

/**
 * The pictures of a section: required, so that no section ends up without a picture by
 * oversight. `shots` (at least one) stand beside the text, `wide` below it at full width;
 * `none` says why the section has no picture (for the people who write the page, not shown).
 * FeaturesPage.astro also checks this when the site is built.
 */
export type Pictures =
  { shots: [Shot, ...Shot[]]; wide?: Shot } | { wide: Shot } | { none: string };

export interface FeatureSection {
  id: string;
  title: string;
  intro: string;
  points: string[];
  pictures: Pictures;
  /** A page of this website (route, hash), or an address outside it (href). */
  link?: { label: string; route: RouteKey; hash?: string } | { label: string; href: string };
}

export interface Group {
  title: string;
  points: string[];
}

export interface GroupSection {
  id: string;
  title: string;
  intro: string;
  groups: Group[];
  note?: string;
  pictures: Pictures;
}

export interface FeaturesText {
  title: string;
  description: string;
  heading: string;
  lead: string;
  keysNote: string;
  tocLabel: string;
  sections: FeatureSection[];
  browsers: GroupSection;
  tabsOutliner: GroupSection;
}

export const features: Record<Language, FeaturesText> = {
  en: {
    title: 'Features',
    description:
      'What Tab-Bat can do: the tree, closing and keeping windows, search, lists, private windows, sync, backups and clean-up.',
    heading: 'What Tab-Bat can do',
    lead: 'An overview of every part. The help inside Tab-Bat (the ? button) explains every part in detail.',
    keysNote: 'Keys are given for Windows and Linux; on a Mac, Ctrl is ⌘ and Alt is ⌥.',
    tocLabel: 'On this page',
    sections: [
      {
        id: 'tree',
        title: 'The tree and its states',
        intro:
          'Every browser window is an entry in the tree, with its tabs below it, in a window of its own.',
        points: [
          'A tab opened from another tab appears below it as a child tab. Tab and Shift+Tab indent and outdent',
          'Windows can be named. Unnamed ones are labeled by their sites, their sites’ icons or their active tab',
          'Notes say why something is open. Separators start sections that group windows, with a name, a color and a favorite mark',
          'The browser’s tab groups show inside their window. Renaming, colors and moving tabs in or out work both ways',
          'Every window and tab is open, saved (closed in the browser, kept in the tree) or in the archive',
          'The numbers at the top show open and all windows and tabs, for example “4/25” windows and “23/4,233” tabs. They leave out the archive, read-only lists and other devices’ trees',
          'Every change is saved at once',
        ],
        pictures: {
          shots: [
            {
              name: 'tree',
              alt: 'The Tab-Bat tree: three open windows with their tabs nested below them, one named and one a favorite, and below a section named “Later” saved windows with a note.',
            },
          ],
        },
      },
      {
        id: 'closing',
        title: 'Closing and keeping',
        intro:
          'A window you close stays in the tree: named ones for good, the others in the archive for a while.',
        points: [
          '“Close and keep” closes a window or tab in the browser, and the entry stays saved. “Delete” removes it from the tree',
          '“Close the other tabs and keep them” closes every other open tab of a window. They stay saved in their place, and one undo opens them all again',
          'Named and favorite windows, windows with a favorite tab group, and windows set to “Open tabs one by one only” stay for good as saved windows',
          'A window with notes keeps its notes and its tabs with a note or a favorite mark. Its other open tabs go to the archive',
          'The other windows go to the archive at the end of their list. By default each list keeps the last 20 there; you can set it per list to up to 500, all, or none',
          'A window opened from the archive shows “From archive” and goes back there with all its tabs when you close it. A name or a favorite mark it did not have there, a note, another tab or “Keep in the list” keep it in the list',
          '“Move to the archive” in the context menu, or dragging onto the archive, puts a window there, open or saved, with its name and favorite mark. “Move back to the list” takes it out again without opening it. After that it stays in the list whole when you close it',
          'Just after a window closes, a short mark says what becomes of it, for example “Going to the archive” or “Stays in the list”',
          'A single tab you close in the browser goes, unless it has a note or a favorite mark or opens with its window. “Close and keep” in Tab-Bat keeps it',
          'Ctrl+Z takes back almost every change, up to 30 steps, even deleting everything. The history beside Undo and Redo lists the steps with how long ago, and goes back several at once. The automatic backups go back further',
          'When the browser quits, its windows are not archived. At the next start Tab-Bat links them to their entries again',
        ],
        pictures: {
          shots: [
            {
              name: 'saved',
              alt: 'The tree with the first two open windows folded. Below them, in the section “Later”, the saved windows “Holiday 2027” with a note and “Recipes”.',
            },
          ],
        },
      },
      {
        id: 'working',
        title: 'Working with the tree',
        intro: 'Click, drag or use the keyboard: almost everything has a key.',
        points: [
          'A click selects and a double-click opens, as in a file manager (the default). Or a single click opens, like a link. You choose in the setup',
          'Select several entries with Ctrl+click, Shift+click or a frame. Each Ctrl+A selects more',
          'Drag tabs and windows to reorder, nest or merge them, and hold Ctrl to copy (⌥ on a Mac). Or move them with a click instead of dragging (Ctrl+X)',
          'A context menu with every action, in the same order for every kind of entry',
          'Ctrl+C copies entries as Markdown for your notes, and Ctrl+V pastes them back. “Copy with structure” keeps windows, child tabs and notes',
          'Links dragged in from a page or another program become tabs where you drop them',
          'Right-click a link on a page: “Tab-Bat: Add link to ›” puts it into a window or tab group. If the window is open, the link opens there in the background; otherwise it is saved',
          'The Tab-Bat button in the toolbar has “This tab ›” for the active tab: “Add a copy to ›” adds a copy of the page the same way, and the page stays open',
          '“Move to ›” there moves the tab itself to one of these targets, and “Move ›” in the tree offers the same targets for tabs and tab groups',
          'If a tab you move, copy or add is already in the target window, Tab-Bat says so, and you can keep only the older one',
          '“Open without loading” opens a saved window with only its active tab loaded. The others keep their titles and icons in the tree. Settings → Clicking and opening → “When a saved window opens” makes it the default. Chrome cannot open a tab unloaded, so there the tabs start to load for a moment first',
          'Pinned tabs and tabs playing sound are marked, and can be pinned or muted from the tree',
          'A moon marks an unloaded tab, also one the browser unloaded itself. “Unload tab”, “Unload tabs” and “Unload the other tabs” free memory. The active tab stays loaded, and the others load again when you go to them',
          '“Get missing titles” gets the titles of saved tabs that show only their address, and “Get title again” that of one tab. Tab-Bat opens each page for a moment in the background, only when you choose it, and the websites see a visit',
          'Side by side: two tabs in Chrome’s split view (where the browser has it)',
          'Keyboard shortcuts in the tree and anywhere in the browser. The help lists them all',
        ],
        pictures: {
          shots: [
            {
              name: 'context-menu',
              alt: 'The context menu of an open tab in the tree: opening and showing, moving, pinning, notes and favorites, copying, and at the bottom closing and deleting, with their keys.',
            },
          ],
        },
      },
      {
        id: 'opening',
        title: 'Opening',
        intro: 'Opening a saved window or tab brings it back in its place.',
        points: [
          'With its tabs, groups, pinned tabs and window position, on the screen it was on',
          '“Open the N tabs open last” opens only the tabs that were open when the window closed',
          '“Open in a private window” opens a saved window or tab privately',
          'A window set to “Open tabs one by one only” never opens as a whole. It opens with its pinned tabs, the tabs you mark “Open with the window” and, if it works tab by tab, its next tab',
          '“Open at start” on a window or section opens it when the browser starts. It never opens twice, because Tab-Bat recognizes a window the browser brings back itself. A marked window, like every window of a marked section, stays in the list when you close it. The mark belongs to this device',
          '“Tab by tab ›” is for a window full of tabs to work through. Closing the last open tab opens the next one or a random one. Pinned tabs and tabs marked “Open with the window” stay. When the last open tab took the window along, its row shows “Opening the next tab …” until it opens again',
          'To go on without finishing the tab, use the quick list at the toolbar icon: it names the next tab and opens it, and the current tab closes and stays saved, or stays open',
          'A reading mark shows which tab of such a window opens next (“Opens next”) and moves on with each tab you finish. When the window ends while you are reading a tab, that tab opens next time, also on your other devices',
          '“Queue ›” lines up the saved tabs you want to read first. Numbers show their order, and you can drag tabs onto a number. When the queue is empty, the window goes on in order or at random',
          'Before more than 50 tabs open at once, Tab-Bat asks. The number is a setting',
          '“Close the browser’s empty start window” (off by default) closes the window with only a new tab that the browser starts with. A start page you chose in the browser stays',
          '“Close all windows and keep them”, and if you like, quit the browser as well',
          'Addresses that could run code, and some of the browser’s own pages, open through a page that says why, with “Open anyway”',
        ],
        pictures: {
          shots: [
            {
              name: 'window-menu',
              alt: 'The context menu of the saved window “Recipes”: open, open privately, move and merge, rename, favorite, “Open tabs one by one only”, “Tab by tab ›”, insert, copy and delete.',
            },
          ],
        },
      },
      {
        id: 'finding',
        title: 'Finding things',
        intro: 'Find a tab again by what you remember about it.',
        points: [
          'Search by title, address, note and window name, in your own words. Filler words drop out, small typos count, and the best matches come first',
          'Only the matches with their windows, or the matches highlighted in the whole tree. Read-only lists are searched too',
          '“Filter by state” next to the search shows only open entries, only saved ones or only favorites, also together with a search',
          'If you switch it on, also in the text of the pages open at that moment and of those you load later (off by default, and the text stays on your device)',
          'From the address bar: type tb, a space, and what you are looking for',
          'The quick list (Alt+Shift+F, or the toolbar icon) has favorites, open windows and closed named windows, with a search. There you can also name the current window, mark it as a favorite or choose its list',
          '“Show active tab” goes to the active tab. “Follow the active tab” keeps showing each tab you switch to',
          'Jump from one open window to the next',
        ],
        pictures: {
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
      },
      {
        id: 'lists',
        title: 'Lists and devices',
        intro: 'Windows belong to lists, for example “Work” and “Home”.',
        points: [
          'Each device chooses how it shows a list: active in the tree, read only at the bottom, or not loaded',
          'Move windows between lists by dragging them onto a list’s head, in the quick list, or with “Move ›” and “Copy into list ›”. A list’s head moves or copies all its windows at once',
          '“Sort windows ›” on a list’s head or a section heading puts its windows in order once, by name, tab count or last used, if you like with the favorites first. Undo takes it back',
          'Tabs and windows dropped on a list’s head, or moved there with Ctrl+X, go to the end of that list, also of an empty one. The arrow keys stop on the heads',
          'Windows opened from a window of a list stay in that list',
          'With a storage location, the lists of your other devices arrive as not loaded, and you choose which ones to load. From a list loaded read only, you can open a window or copy it into your own list',
          'A window open on two devices follows along: tabs opened, closed or moved on one do the same on the other',
          'Each device has a name. The settings show your other devices, their lists and when they were last seen',
          'Deleting a list makes a backup first, and Tab-Bat says so if another device may still use it',
        ],
        pictures: {
          shots: [
            {
              name: 'lists',
              alt: 'Three lists in the tree: “Home” folded, “Work” with saved windows, and the private list “Health” with its mark. Below them the open windows of another device, read only.',
            },
          ],
        },
      },
      {
        id: 'private',
        title: 'Private windows and private lists',
        intro: 'Private windows stay private.',
        points: [
          'They show in the tree while they are open, with everything a list can do. They are kept in memory only and never saved, unless you keep one in a list',
          '“Keep as saved window” takes a private window into a list, if you want to keep one',
          'Nothing from private windows reaches the database, backups, storage locations, the diagnostic log or the icon cache, unless you keep one in a list, a private list opens its windows privately, or you add a single link or page from one with “Tab-Bat: Add link to ›” or “Add a copy to ›” at the toolbar button and say yes when Tab-Bat asks. Then only its address and title go into the list you chose, sealed with that list’s key if it is private. A tab you move out of a private window into a normal one after Tab-Bat asks (also with “Move to ›” at the toolbar button) goes into that window’s list as a normal tab with the same address, without its history',
          'Neither private windows nor private lists reach the search in the text of pages or the address bar suggestions',
          'A private list has a key of its own. Only devices with that key see it; others do not even see its name',
          'Another device joins a private list with an invitation, confirmed on both devices with the same comparison code',
          'A private list can open its windows as private windows. Those are saved in the list, sealed with its key',
          '“Make private and remove from older backups” also takes the list out of the older backups of each of your devices, in the browser and in the storage locations. Backups of older Tab-Bat versions, files in the download folder and a Tab-Bat server’s own backups keep it until they are replaced',
          'Private windows show only if you allow Tab-Bat in them in the browser’s extension settings',
        ],
        pictures: {
          none: 'A private window cannot be shown from the test profile of the screenshots; the private list “Health” is in the picture of “Lists and devices”.',
        },
      },
      {
        id: 'sync',
        title: 'Storage locations and sync',
        intro:
          'A storage location keeps your lists outside the browser and syncs them between your devices. This works between Chrome and Firefox too. There is no account.',
        points: [
          'A WebDAV server, a local folder that your cloud’s program syncs (Chrome only), or a Tab-Bat server you run yourself',
          'A Tab-Bat server tells your other devices about a change at once. The other storage locations sync every two minutes',
          'By default your lists are encrypted on your device (AES-GCM), with a key only your devices have. A passphrase instead is only as strong as the passphrase',
          'Write the key down. Without it, nobody can read your lists again. A device with a generated key shows it again with “Show key”',
          'A new device gets the key when you enter it there, or by joining. When it joins, both devices show the same comparison code, and you confirm on both',
          '“Create a new key for all devices …”, for example after removing a device that should no longer read along',
          'Each storage location shows when it last synced. When there is a problem, it says whether Tab-Bat tries again or what you can do',
          'The toolbar icon shows “!” when the sync needs attention, also with the Tab-Bat window closed. Its tooltip says what',
          'Your settings can sync too, section by section. Passwords and keys never go along',
          'Never synced: private windows, private lists to devices without their key, which lists a device shows, window positions, and the text of pages for the search',
        ],
        pictures: {
          wide: {
            name: 'storage-location',
            alt: 'The settings page “Data and devices” at the section “Storage location”: WebDAV with its address, user name and password, a local folder, a Tab-Bat server, and the key that encrypts the storage location.',
          },
        },
        link: {
          label: 'What a storage location still sees despite the encryption',
          route: 'privacy',
          hash: 'what-a-storage-location-still-sees',
        },
      },
      {
        id: 'server',
        title: 'Your own Tab-Bat server',
        intro:
          'The fastest storage location: a small server you run yourself, on a home server, a NAS or a rented server.',
        points: [
          'It tells your other devices about a change at once, instead of every two minutes',
          'A ready image for Docker, also for ARM (NAS, Raspberry Pi). One SQLite file holds the data',
          'With a key set in Tab-Bat, your lists arrive encrypted: the server cannot read tabs, titles or list names',
          'One token protects it. From outside, access goes through a reverse proxy with HTTPS',
          'It keeps one backup per device and day, and Tab-Bat brings them back from there',
          'It backs up its own database by itself, once a day by default, and keeps the newest seven',
          'Open source like Tab-Bat, with a version of its own that changes only when the server changes',
        ],
        pictures: {
          none: 'The server has no interface of its own; its settings in Tab-Bat are in the picture of “Storage locations and sync”.',
        },
        link: {
          label: 'Setting up the server (on GitHub)',
          href: links.server,
        },
      },
      {
        id: 'backups',
        title: 'Backups, import and export',
        intro: 'A safety net for mistakes, and for moving.',
        points: [
          'Automatic backups at every browser start, hourly (adjustable), before anything that deletes more (a list, a clean-up, a smaller archive, deleting everything) and before an update of Tab-Bat',
          '⋯ → “Automatic backups …” lists them. “Add” brings a backup’s windows back as saved windows and overwrites nothing',
          'If you like, a daily or weekly backup into the download folder, which stays when Tab-Bat is removed',
          'Each storage location keeps one backup per device and day, and ⋯ → “Backup from a storage location …” brings one back, also from a Tab-Bat server',
          'Take your settings along as a file or a setup code',
          'Import Tab-Bat files, Tabs Outliner exports, bookmark files, OneTab’s list (as a text file or pasted into the tree) and its HTML export and Session Buddy’s JSON export. An import adds and overwrites nothing, unless you choose to replace everything. A Tab-Bat backup shows its windows under the list they come from, each list with a checkbox',
          'Export all lists as a file, or as bookmarks for moving to another program',
        ],
        pictures: {
          shots: [
            {
              name: 'backups',
              alt: 'The dialog “Automatic backups”: what they are, and the backups newest first, each with its time, its windows and tabs, and the buttons “Download” and “Add”.',
            },
          ],
        },
      },
      {
        id: 'clean-up',
        title: 'Clean-up',
        intro: 'For trees that grew over the years.',
        points: [
          'Old tabs: saved tabs not used for a time you choose, from three months to three years, to delete or keep',
          'Duplicate tabs: the same address more than once in a list or in one window, and you pick the one to keep',
          'Open tabs, tabs with a note or a favorite mark and tabs that open with their window are never suggested as old. A favorite window never goes as a whole',
          '“Show in the tree” shows an entry in its place before you decide',
          'Each clean-up makes a backup first and is one undo step',
          'Now and then Tab-Bat suggests a clean-up (monthly by default). Nothing is deleted without you',
        ],
        pictures: {
          shots: [
            {
              name: 'clean-up',
              alt: 'The clean-up “Old tabs”: saved tabs not used for a year, by window with the date of last use; the tabs of the named window “Recipes” are not selected at first.',
            },
          ],
        },
      },
      {
        id: 'appearance',
        title: 'Window, side panel and appearance',
        intro: 'Tab-Bat in a window of its own, or in the browser’s side panel.',
        points: [
          'Its own window opens when the browser starts (on by default) and with Alt+Shift+Q, and remembers its position',
          'The side panel (in Firefox the sidebar) shows the whole tree beside any window, with Alt+Shift+S (which also closes it) or from the quick list',
          'Docking: the Tab-Bat window at the edge of the screen, browser windows next to it (Chrome only)',
          'With more than one browser profile, give each a name and a color (off by default). The name shows in the title of the Tab-Bat window, a strip in the color at the top of the Tab-Bat window and the side panel, and the first letter on the toolbar icon',
          'Built for large trees: hundreds of windows and thousands of tabs stay smooth',
          'Light, dark and high-contrast colors, more color schemes, and colors of your own',
          'In English and German. It follows the browser, or you choose',
          'A setup in five steps after installing. Every setting shows its default, and a section with changes can go back to its defaults',
          'A search field above the navigation of the settings finds a setting on any page by its name, its options or its hint',
          'A help you can search (Ctrl+F). After a larger update (1.1, 1.2 …), a line at the top of the tree says once what is new',
        ],
        pictures: {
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
          wide: {
            name: 'settings',
            alt: 'The settings page with the section “Appearance” open: the colors, and how unnamed windows are labeled.',
          },
        },
      },
    ],
    browsers: {
      id: 'browsers',
      title: 'Chrome and Firefox',
      intro:
        'Tab-Bat runs in Chrome 116 or newer and in Firefox 140 or newer. Almost everything works the same in both. The main differences:',
      groups: [
        {
          title: 'Only in Chrome',
          points: [
            'A local folder as storage location',
            'Docking',
            'The side panel goes along to another window (Firefox’s sidebar stays in its window)',
            'Side by side (split view), where the browser has it',
            'Remembered window positions checked against the screens',
            'Opening file:// addresses, with “Allow access to file URLs”',
          ],
        },
        {
          title: 'Only in Firefox',
          points: [
            '“New tab below” in the tab strip’s menu',
            'Containers: a box marks a tab in a container. The container is kept on this device, and saved tabs open in it again when you switch that on',
          ],
        },
      ],
      note: 'Edge, Brave, Vivaldi and other Chromium browsers run the Chrome version and should work, but are not tested. On Linux with Wayland, the window manager decides where windows appear, and docking does not work; starting the browser through XWayland brings the positions back.',
      pictures: { none: 'A comparison in words; there is nothing on screen to show.' },
    },
    tabsOutliner: {
      id: 'tabs-outliner',
      title: 'Coming from Tabs Outliner',
      intro:
        'Tab-Bat is inspired by Tabs Outliner, which has shown windows and tabs as a tree for many years. It is an independent program without any code from it and has no affiliation with its developer.',
      groups: [
        {
          title: 'Bringing your tree',
          points: [
            'In Tabs Outliner, save your tree with “Export to file”',
            'In Tab-Bat: menu ⋯ → “Import …”, then choose the windows and the list',
            'Groups become sections; notes, separators and nesting come along',
            'An import adds saved windows and overwrites nothing (unless you choose to replace everything), and undo takes it back',
          ],
        },
        {
          title: 'Finding your way in Tab-Bat',
          points: [
            'Every window and tab is open, saved or in the archive. The first step of the setup and the first part of the help explain the three',
            '“Close and keep” closes a window or tab and keeps it. “Delete” removes it from the tree',
            'Name a window or mark it as a favorite, and it stays for good',
            'Notes (N), separators (Shift+N) and sections. A note of just --- becomes a separator',
            'The help (?) explains every part and lists all keys',
          ],
        },
      ],
      pictures: {
        shots: [
          {
            name: 'setup-finish',
            alt: 'The last step of Tab-Bat’s setup, “Ready”: the hint “Coming from Tabs Outliner?” with the button “Import a file …”, and hints about private windows and storage locations.',
          },
        ],
      },
    },
  },
  de: {
    title: 'Funktionen',
    description:
      'Was Tab-Bat kann: der Baum, Fenster schließen und behalten, Suche, Listen, private Fenster, Abgleich, Backups und Aufräumen.',
    heading: 'Was Tab-Bat kann',
    lead: 'Ein Überblick über jeden Teil. Die Hilfe in Tab-Bat (der Knopf ?) erklärt jeden Teil genauer.',
    keysNote: 'Tasten für Windows und Linux; auf dem Mac ist Strg ⌘ und Alt ⌥.',
    tocLabel: 'Auf dieser Seite',
    sections: [
      {
        id: 'tree',
        title: 'Der Baum und seine Zustände',
        intro:
          'Jedes Browserfenster ist ein Eintrag im Baum, mit seinen Tabs darunter, in einem eigenen Fenster.',
        points: [
          'Ein Tab, der aus einem anderen geöffnet wurde, steht als Unter-Tab darunter. Tab und Umschalt+Tab rücken ein und aus',
          'Fenster lassen sich benennen. Unbenannte zeigen ihre Seiten, deren Symbole oder ihren aktiven Tab',
          'Notizen sagen, warum etwas offen ist. Trenner beginnen Abschnitte, die Fenster zusammenfassen, mit Name, Farbe und Favoritenmarke',
          'Die Tabgruppen des Browsers stehen in ihrem Fenster. Umbenennen, Farben und Tabs hinein- oder herausziehen wirken in beide Richtungen',
          'Jedes Fenster und jeder Tab ist offen, gespeichert (im Browser geschlossen, im Baum behalten) oder im Archiv',
          'Die Zahlen oben zeigen offene und alle Fenster und Tabs, etwa „4/25“ Fenster und „23/4.233“ Tabs. Archiv, lesende Listen und die Bäume anderer Geräte zählen nicht mit',
          'Jede Änderung wird sofort gespeichert',
        ],
        pictures: {
          shots: [
            {
              name: 'tree',
              alt: 'Der Baum von Tab-Bat: drei offene Fenster mit ihren Tabs darunter, eines benannt und eines ein Favorit, und unter einem Abschnitt namens „Später“ gespeicherte Fenster mit einer Notiz.',
            },
          ],
        },
      },
      {
        id: 'closing',
        title: 'Schließen und behalten',
        intro:
          'Ein Fenster, das du schließt, bleibt im Baum: benannte dauerhaft, die anderen eine Zeit lang im Archiv.',
        points: [
          '„Schließen und behalten“ schließt ein Fenster oder einen Tab im Browser, und der Eintrag bleibt gespeichert. „Löschen“ nimmt ihn aus dem Baum',
          '„Andere Tabs schließen und behalten“ schließt alle anderen offenen Tabs eines Fensters. Sie bleiben an ihrer Stelle gespeichert, und ein Rückgängig öffnet sie alle wieder',
          'Benannte Fenster, Favoriten, Fenster mit einer Tabgruppe als Favorit und Fenster auf „Nur einzeln öffnen“ bleiben dauerhaft als gespeicherte Fenster',
          'Ein Fenster mit Notizen behält seine Notizen und seine Tabs mit Notiz oder Favoritenmarke. Seine anderen offenen Tabs kommen ins Archiv',
          'Die anderen Fenster kommen ins Archiv am Ende ihrer Liste. Standardmäßig bleiben dort die letzten 20; je Liste einstellbar sind bis zu 500, alle oder keine',
          'Ein Fenster, das du aus dem Archiv öffnest, zeigt „Aus dem Archiv“ und geht beim Schließen mit allen Tabs dorthin zurück. Ein Name oder eine Favoritenmarke, die es dort nicht hatte, eine Notiz, ein weiterer Tab oder „In der Liste behalten“ halten es in der Liste',
          'Mit „Ins Archiv verschieben“ im Kontextmenü oder per Ziehen auf das Archiv kommt ein Fenster dorthin, offen oder gespeichert, mit Name und Favoritenmarke. „In die Liste zurückholen“ nimmt es wieder heraus, ohne es zu öffnen. Danach bleibt es beim Schließen ganz in der Liste',
          'Gleich nach dem Schließen sagt eine kurze Markierung, was aus dem Fenster wird, etwa „Geht ins Archiv“ oder „Bleibt in der Liste“',
          'Ein einzelner Tab, den du im Browser schließt, geht, außer er hat eine Notiz oder Favoritenmarke oder geht mit seinem Fenster auf. „Schließen und behalten“ in Tab-Bat behält ihn',
          'Strg+Z nimmt fast jede Änderung zurück, bis zu 30 Schritte, sogar das Löschen von allem. Der Verlauf der Schritte neben Rückgängig und Wiederholen zeigt sie mit der Zeit, die seitdem vergangen ist, und geht mehrere auf einmal zurück. Die automatischen Backups reichen weiter zurück',
          'Wenn der Browser beendet wird, kommen seine Fenster nicht ins Archiv. Beim nächsten Start verknüpft Tab-Bat sie wieder mit ihren Einträgen',
        ],
        pictures: {
          shots: [
            {
              name: 'saved',
              alt: 'Der Baum, die ersten beiden offenen Fenster zugeklappt. Darunter, im Abschnitt „Später“, die gespeicherten Fenster „Urlaub 2027“ mit einer Notiz und „Rezepte“.',
            },
          ],
        },
      },
      {
        id: 'working',
        title: 'Mit dem Baum arbeiten',
        intro: 'Klicken, ziehen oder die Tastatur: Fast alles hat ein Tastenkürzel.',
        points: [
          'Ein Klick wählt aus, ein Doppelklick öffnet, wie im Dateimanager (der Standard). Oder ein einfacher Klick öffnet, wie ein Link. Das wählst du bei der Einrichtung',
          'Mehrere Einträge wählst du mit Strg+Klick, Umschalt+Klick oder einem Rahmen aus. Jedes Strg+A wählt mehr aus',
          'Zieh Tabs und Fenster, um sie umzusortieren, unterzuordnen oder zusammenzulegen, und halte Strg, um zu kopieren (auf dem Mac ⌥). Oder verschieb sie per Klick statt zu ziehen (Strg+X)',
          'Ein Kontextmenü mit allen Aktionen, für jede Art von Eintrag in derselben Reihenfolge',
          'Strg+C kopiert Einträge als Markdown für deine Notizen, Strg+V fügt sie wieder ein. „Mit Struktur kopieren“ behält Fenster, Unter-Tabs und Notizen',
          'Links, die du aus einer Seite oder einem anderen Programm hereinziehst, werden dort zu Tabs, wo du sie ablegst',
          'Rechtsklick auf einen Link in einer Seite: „Tab-Bat: Link hinzufügen zu ›“ bringt ihn in ein Fenster oder eine Tabgruppe. Ist das Fenster offen, geht der Link dort im Hintergrund auf, sonst wird er gespeichert',
          'Das Symbol von Tab-Bat in der Symbolleiste hat „Dieser Tab ›“ für den aktuellen Tab: „Kopie hinzufügen zu ›“ fügt auf dieselbe Weise eine Kopie der Seite hinzu, und die Seite bleibt offen',
          '„Verschieben nach ›“ dort verschiebt den Tab selbst zu einem dieser Ziele, und „Verschieben ›“ im Baum bietet für Tabs und Tabgruppen dieselben Ziele',
          'Ist ein Tab, den du verschiebst, kopierst oder hinzufügst, schon im Zielfenster, sagt Tab-Bat das, und du kannst nur den älteren behalten',
          '„Öffnen ohne zu laden“ öffnet ein gespeichertes Fenster, in dem nur der aktive Tab lädt. Die anderen behalten im Baum Titel und Symbol. Einstellungen → Klicken und Öffnen → „Wenn sich ein gespeichertes Fenster öffnet“ macht das zum Standard. Chrome kann keinen Tab entladen öffnen, dort laden die Tabs deshalb erst kurz an',
          'Angeheftete Tabs und Tabs, die Ton abspielen, sind markiert und lassen sich im Baum anheften oder stummschalten',
          'Ein Mond zeigt einen entladenen Tab, auch einen, den der Browser selbst entladen hat. „Tab entladen“, „Tabs entladen“ und „Andere Tabs entladen“ geben Arbeitsspeicher frei. Der aktive Tab bleibt geladen, die anderen laden wieder, wenn du zu ihnen gehst',
          '„Fehlende Titel holen“ holt die Titel gespeicherter Tabs, die nur ihre Adresse zeigen, „Titel neu holen“ den eines einzelnen Tabs. Tab-Bat öffnet dafür jede Seite kurz im Hintergrund, nur wenn du es auswählst, und die Websites sehen einen Besuch',
          'Nebeneinander: zwei Tabs in der geteilten Ansicht von Chrome (wo der Browser sie hat)',
          'Tastenkürzel im Baum und überall im Browser. Die Hilfe zeigt sie alle',
        ],
        pictures: {
          shots: [
            {
              name: 'context-menu',
              alt: 'Das Kontextmenü eines offenen Tabs im Baum: öffnen und zeigen, verschieben, anheften, Notizen und Favoriten, kopieren und unten schließen und löschen, mit ihren Tasten.',
            },
          ],
        },
      },
      {
        id: 'opening',
        title: 'Öffnen',
        intro:
          'Ein gespeichertes Fenster oder ein gespeicherter Tab öffnet sich an seiner Stelle wieder.',
        points: [
          'Mit seinen Tabs, Gruppen, angehefteten Tabs und seiner Fensterposition, auf dem Bildschirm, auf dem es war',
          '„Die N zuletzt offenen Tabs öffnen“ öffnet nur die Tabs, die beim Schließen des Fensters offen waren',
          '„Privat öffnen“ öffnet ein gespeichertes Fenster oder einen Tab in einem privaten Fenster',
          'Ein Fenster auf „Nur einzeln öffnen“ öffnet sich nie als Ganzes. Es geht mit seinen angehefteten Tabs auf, mit den Tabs, für die du „Mit dem Fenster öffnen“ wählst, und, wenn es Tab für Tab abgearbeitet wird, mit seinem nächsten Tab',
          '„Beim Start öffnen“ an einem Fenster oder Abschnitt öffnet es beim Start des Browsers. Es geht nie doppelt auf, denn Tab-Bat erkennt ein Fenster, das der Browser selbst zurückholt. Ein markiertes Fenster bleibt wie jedes Fenster eines markierten Abschnitts beim Schließen in der Liste. Die Markierung gilt nur auf diesem Gerät',
          '„Tab für Tab ›“ ist für ein Fenster voller Tabs zum Abarbeiten. Schließt du den letzten offenen Tab, geht der nächste oder ein zufälliger auf. Angeheftete Tabs und Tabs mit „Mit dem Fenster öffnen“ bleiben. Nahm der letzte offene Tab das Fenster mit, zeigt seine Zeile „Nächster Tab geht auf …“, bis es wieder offen ist',
          'Willst du weitergehen, ohne den Tab zu erledigen, nimm die Schnellwahl am Symbol in der Symbolleiste: Sie nennt den nächsten Tab und öffnet ihn, und der aktuelle schließt und bleibt gespeichert oder bleibt offen',
          'Eine Lesemarke zeigt, welcher Tab eines solchen Fensters als Nächstes aufgeht („Geht als Nächstes auf“), und wandert mit jedem erledigten Tab weiter. Endet das Fenster, während du einen Tab liest, geht dieser beim nächsten Mal auf, auch auf deinen anderen Geräten',
          'Mit „Warteschlange ›“ legst du fest, welche gespeicherten Tabs du zuerst lesen willst. Zahlen zeigen ihren Platz, und du kannst Tabs auf eine Zahl ziehen. Ist die Warteschlange leer, geht es der Reihe nach oder zufällig weiter',
          'Bevor mehr als 50 Tabs auf einmal aufgehen, fragt Tab-Bat nach. Die Zahl ist einstellbar',
          '„Das leere Startfenster des Browsers schließen“ (standardmäßig aus) schließt das Fenster mit nur einem neuen Tab, mit dem der Browser startet. Eine Startseite, die du im Browser gewählt hast, bleibt',
          '„Alle Fenster schließen und behalten“, auf Wunsch auch gleich mit dem Beenden des Browsers',
          'Adressen, die Code ausführen könnten, und manche Seiten des Browsers selbst öffnen sich über eine Seite, die sagt, warum, mit „Trotzdem öffnen“',
        ],
        pictures: {
          shots: [
            {
              name: 'window-menu',
              alt: 'Das Kontextmenü des gespeicherten Fensters „Rezepte“: öffnen, privat öffnen, verschieben und zusammenführen, umbenennen, Favorit, „Nur einzeln öffnen“, „Tab für Tab ›“, einfügen, kopieren und löschen.',
            },
          ],
        },
      },
      {
        id: 'finding',
        title: 'Finden',
        intro: 'Finde einen Tab mit dem wieder, woran du dich erinnerst.',
        points: [
          'Suche nach Titel, Adresse, Notiz und Fenstername, in deinen eigenen Worten. Füllwörter fallen weg, kleine Tippfehler zählen mit, und die besten Treffer stehen oben',
          'Nur die Treffer mit ihren Fenstern, oder die Treffer markiert im ganzen Baum. Auch lesende Listen werden durchsucht',
          '„Nach Zustand filtern“ neben der Suche zeigt nur offene Einträge, nur gespeicherte oder nur Favoriten, auch zusammen mit einer Suche',
          'Wenn du es einschaltest, auch im Text der Seiten, die gerade offen sind und die du danach lädst (standardmäßig aus, und der Text bleibt auf deinem Gerät)',
          'Aus der Adressleiste: tb, ein Leerzeichen und wonach du suchst',
          'Die Schnellwahl (Alt+Umschalt+F oder das Symbol in der Symbolleiste) zeigt Favoriten, offene Fenster und geschlossene benannte Fenster, mit Suche. Dort benennst du auch das aktuelle Fenster, markierst es als Favorit oder wählst seine Liste',
          '„Aktiven Tab zeigen“ springt zum aktiven Tab. Mit „Dem aktiven Tab folgen“ zeigt der Baum jeden Tab, zu dem du wechselst',
          'Von einem offenen Fenster zum nächsten springen',
        ],
        pictures: {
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
      },
      {
        id: 'lists',
        title: 'Listen und Geräte',
        intro: 'Fenster gehören zu Listen, zum Beispiel „Arbeit“ und „Zuhause“.',
        points: [
          'Jedes Gerät wählt, wie es eine Liste zeigt: aktiv im Baum, nur lesend unten oder nicht geladen',
          'Fenster wechseln die Liste, wenn du sie auf den Kopf einer Liste ziehst, in der Schnellwahl oder mit „Verschieben ›“ und „In Liste kopieren ›“. Der Kopf einer Liste verschiebt oder kopiert alle ihre Fenster auf einmal',
          '„Fenster sortieren ›“ am Kopf einer Liste oder an einer Abschnittsüberschrift ordnet ihre Fenster einmal, nach Name, Anzahl der Tabs oder letzter Nutzung, auf Wunsch mit den Favoriten zuerst. Rückgängig nimmt es zurück',
          'Tabs und Fenster, die du auf den Kopf einer Liste ziehst oder mit Strg+X dorthin verschiebst, kommen ans Ende dieser Liste, auch einer leeren. Die Pfeiltasten halten auf den Köpfen',
          'Fenster, die aus einem Fenster einer Liste geöffnet werden, bleiben in dieser Liste',
          'Mit einem Speicherort kommen die Listen deiner anderen Geräte als nicht geladen an, und du wählst, welche du lädst. Nur lesend öffnest du ein Fenster von dort oder übernimmst es in deine eigene Liste',
          'Ein Fenster, das auf zwei Geräten offen ist, geht mit: Tabs, die auf einem geöffnet, geschlossen oder verschoben werden, tun das auf dem anderen auch',
          'Jedes Gerät hat einen Namen. Die Einstellungen zeigen deine anderen Geräte, ihre Listen und wann sie zuletzt gesehen wurden',
          'Vor dem Löschen einer Liste entsteht ein Backup, und Tab-Bat sagt es dir, wenn ein anderes Gerät sie noch nutzen könnte',
        ],
        pictures: {
          shots: [
            {
              name: 'lists',
              alt: 'Drei Listen im Baum: „Zuhause“ eingeklappt, „Arbeit“ mit gespeicherten Fenstern und die private Liste „Gesundheit“ mit ihrem Zeichen. Darunter die offenen Fenster eines anderen Geräts, nur lesend.',
            },
          ],
        },
      },
      {
        id: 'private',
        title: 'Private Fenster und private Listen',
        intro: 'Private Fenster bleiben privat.',
        points: [
          'Sie stehen im Baum, solange sie offen sind, mit allem, was eine Liste kann. Sie bleiben aber nur im Arbeitsspeicher und werden nie gespeichert, außer du übernimmst eines in eine Liste',
          '„Als gespeichertes Fenster übernehmen“ nimmt ein privates Fenster in eine Liste auf, wenn du eines behalten willst',
          'Nichts aus privaten Fenstern kommt in die Datenbank, in Backups, Speicherorte, das Diagnose-Protokoll oder den Symbol-Cache, außer du übernimmst eines in eine Liste, eine private Liste öffnet ihre Fenster privat, oder du fügst mit „Tab-Bat: Link hinzufügen zu ›“ oder am Symbol in der Symbolleiste „Kopie hinzufügen zu ›“ einen einzelnen Link oder eine Seite daraus hinzu und sagst auf die Nachfrage von Tab-Bat Ja. Dann kommen nur Adresse und Titel in die gewählte Liste, mit deren Schlüssel versiegelt, wenn sie privat ist. Ebenso kommt ein Tab, den du nach einer Nachfrage aus einem privaten Fenster in ein normales verschiebst (auch mit „Verschieben nach ›“ am Symbol in der Symbolleiste), als normaler Tab mit derselben Adresse in dessen Liste, ohne seinen Verlauf',
          'Weder private Fenster noch private Listen kommen in die Suche im Text der Seiten oder in die Vorschläge der Adressleiste',
          'Eine private Liste hat einen eigenen Schlüssel. Nur Geräte mit diesem Schlüssel sehen sie, andere nicht einmal ihren Namen',
          'Ein anderes Gerät tritt einer privaten Liste mit einer Einladung bei, bestätigt auf beiden Geräten mit demselben Vergleichscode',
          'Eine private Liste kann ihre Fenster als private Fenster öffnen. Die sind dann in der Liste gespeichert, versiegelt mit ihrem Schlüssel',
          '„Privat machen und aus älteren Backups entfernen“ nimmt die Liste auch aus den älteren Backups jedes deiner Geräte, im Browser und in den Speicherorten. Backups älterer Tab-Bat-Versionen, Dateien im Download-Ordner und die eigenen Backups eines Tab-Bat-Servers behalten sie, bis sie ersetzt werden',
          'Private Fenster erscheinen nur, wenn du Tab-Bat in den Erweiterungs-Einstellungen des Browsers dafür zulässt',
        ],
        pictures: {
          none: 'Ein privates Fenster lässt sich im Testprofil der Screenshots nicht zeigen; die private Liste „Gesundheit“ ist im Bild von „Listen und Geräte“.',
        },
      },
      {
        id: 'sync',
        title: 'Speicherorte und Abgleich',
        intro:
          'Ein Speicherort hält deine Listen außerhalb des Browsers und gleicht sie zwischen deinen Geräten ab. Das geht auch zwischen Chrome und Firefox. Es gibt kein Konto.',
        points: [
          'Ein WebDAV-Server, ein lokaler Ordner, den das Programm deiner Cloud abgleicht (nur Chrome), oder ein Tab-Bat-Server, den du selbst betreibst',
          'Ein Tab-Bat-Server meldet eine Änderung sofort an deine anderen Geräte. Die anderen Speicherorte gleichen alle zwei Minuten ab',
          'Standardmäßig werden deine Listen auf deinem Gerät verschlüsselt (AES-GCM), mit einem Schlüssel, den nur deine Geräte haben. Eine Passphrase stattdessen ist nur so stark wie die Passphrase',
          'Schreib den Schlüssel auf. Ohne ihn kann niemand deine Listen wieder lesen. Ein Gerät mit einem erzeugten Schlüssel zeigt ihn mit „Schlüssel zeigen“ wieder',
          'Ein neues Gerät bekommt den Schlüssel, wenn du ihn dort eingibst, oder indem es beitritt. Dabei zeigen beide Geräte denselben Vergleichscode, und du bestätigst auf beiden',
          '„Neuen Schlüssel für alle Geräte erzeugen …“, zum Beispiel, nachdem du ein Gerät entfernt hast, das nicht mehr mitlesen soll',
          'Jeder Speicherort zeigt, wann er zuletzt abgeglichen hat. Bei einem Problem steht dort, ob Tab-Bat es noch einmal versucht oder was du tun kannst',
          'Das Symbol in der Symbolleiste zeigt „!“, wenn beim Abgleich etwas schiefging, auch bei geschlossenem Tab-Bat-Fenster. Sein Tooltip sagt, was',
          'Auch deine Einstellungen können abgeglichen werden, Abschnitt für Abschnitt. Passwörter und Schlüssel gehen nie mit',
          'Nie abgeglichen: private Fenster, private Listen an Geräte ohne ihren Schlüssel, welche Listen ein Gerät zeigt, Fensterpositionen und der Text der Seiten für die Suche',
        ],
        pictures: {
          wide: {
            name: 'storage-location',
            alt: 'Die Einstellungsseite „Daten und Geräte“ beim Abschnitt „Speicherort“: WebDAV mit Adresse, Benutzername und Passwort, ein lokaler Ordner, ein Tab-Bat-Server und der Schlüssel, der den Speicherort verschlüsselt.',
          },
        },
        link: {
          label: 'Was ein Speicherort trotz Verschlüsselung sieht',
          route: 'privacy',
          hash: 'was-ein-speicherort-trotzdem-sieht',
        },
      },
      {
        id: 'server',
        title: 'Dein eigener Tab-Bat-Server',
        intro:
          'Der schnellste Speicherort: ein kleiner Server, den du selbst betreibst, auf einem Heimserver, einem NAS oder einem gemieteten Server.',
        points: [
          'Er meldet eine Änderung sofort an deine anderen Geräte, statt alle zwei Minuten',
          'Ein fertiges Image für Docker, auch für ARM (NAS, Raspberry Pi). Eine SQLite-Datei hält die Daten',
          'Mit einem Schlüssel in Tab-Bat kommen deine Listen verschlüsselt an: Der Server kann Tabs, Titel und Listennamen nicht lesen',
          'Ein Token schützt ihn. Von außen geht der Zugriff über einen Reverse Proxy mit HTTPS',
          'Er hält ein Backup je Gerät und Tag, und Tab-Bat holt sie von dort zurück',
          'Er sichert seine eigene Datenbank von selbst, standardmäßig einmal am Tag, und behält die neuesten sieben',
          'Open Source wie Tab-Bat, mit einer eigenen Version, die sich nur ändert, wenn sich der Server ändert',
        ],
        pictures: {
          none: 'Der Server hat keine eigene Oberfläche; seine Einstellungen in Tab-Bat sind im Bild von „Speicherorte und Abgleich“.',
        },
        link: {
          label: 'Den Server einrichten (auf GitHub)',
          href: links.server,
        },
      },
      {
        id: 'backups',
        title: 'Backups, Import und Export',
        intro: 'Ein Sicherheitsnetz für Fehler, und für den Umzug.',
        points: [
          'Automatische Backups bei jedem Browserstart, stündlich (einstellbar), vor allem, was mehr löscht (eine Liste, ein Aufräumen, ein kleineres Archiv, alles löschen), und vor einem Update von Tab-Bat',
          '⋯ → „Automatische Backups …“ zeigt sie. „Hinzufügen“ holt die Fenster eines Backups als gespeicherte Fenster zurück und überschreibt nichts',
          'Auf Wunsch täglich oder wöchentlich ein Backup in den Download-Ordner, das bleibt, wenn Tab-Bat entfernt wird',
          'Jeder Speicherort hält ein Backup je Gerät und Tag, und ⋯ → „Backup aus einem Speicherort …“ holt eines zurück, auch von einem Tab-Bat-Server',
          'Deine Einstellungen als Datei oder Einrichtungscode mitnehmen',
          'Tab-Bat-Dateien, Exporte von Tabs Outliner, Lesezeichen-Dateien, die Liste von OneTab (als Textdatei oder in den Baum eingefügt) und ihren HTML-Export und den JSON-Export von Session Buddy importieren. Ein Import fügt hinzu und überschreibt nichts, außer du wählst, alles zu ersetzen. Ein Backup von Tab-Bat zeigt seine Fenster unter der Liste, aus der sie kommen, jede Liste mit einem Kästchen',
          'Alle Listen als Datei exportieren, oder als Lesezeichen für den Umzug in ein anderes Programm',
        ],
        pictures: {
          shots: [
            {
              name: 'backups',
              alt: 'Der Dialog „Automatische Backups“: was sie sind, und die Backups, das neueste oben, jedes mit Zeit, Fenstern und Tabs und den Knöpfen „Herunterladen“ und „Hinzufügen“.',
            },
          ],
        },
      },
      {
        id: 'clean-up',
        title: 'Aufräumen',
        intro: 'Für Bäume, die über die Jahre gewachsen sind.',
        points: [
          'Alte Tabs: gespeicherte Tabs, die du eine Zeit lang nicht benutzt hast, von drei Monaten bis drei Jahren, zum Löschen oder Behalten',
          'Doppelte Tabs: dieselbe Adresse mehrfach in einer Liste oder in einem Fenster, und du wählst, welche bleibt',
          'Offene Tabs, Tabs mit Notiz oder Favoritenmarke und Tabs, die mit ihrem Fenster aufgehen, werden nie als alt vorgeschlagen. Ein Fenster, das ein Favorit ist, geht nie als Ganzes',
          '„Im Baum zeigen“ zeigt einen Eintrag an seiner Stelle, bevor du entscheidest',
          'Jedes Aufräumen macht vorher ein Backup und ist ein Schritt für Rückgängig',
          'Ab und zu schlägt Tab-Bat ein Aufräumen vor (standardmäßig monatlich). Ohne dich wird nichts gelöscht',
        ],
        pictures: {
          shots: [
            {
              name: 'clean-up',
              alt: 'Das Aufräumen „Alte Tabs“: gespeicherte Tabs, seit einem Jahr nicht benutzt, nach Fenster mit dem Datum der letzten Nutzung; die Tabs des benannten Fensters „Rezepte“ sind zunächst nicht ausgewählt.',
            },
          ],
        },
      },
      {
        id: 'appearance',
        title: 'Fenster, Seitenleiste und Darstellung',
        intro: 'Tab-Bat in einem eigenen Fenster oder in der Seitenleiste des Browsers.',
        points: [
          'Das eigene Fenster öffnet sich beim Browserstart (standardmäßig an) und mit Alt+Umschalt+Q und merkt sich seine Position',
          'Die Seitenleiste zeigt den ganzen Baum neben jedem Fenster, mit Alt+Umschalt+S (das sie auch wieder schließt) oder aus der Schnellwahl',
          'Andocken: das Tab-Bat-Fenster am Bildschirmrand, die Browserfenster daneben (nur Chrome)',
          'Mit mehreren Browser-Profilen bekommt jedes einen Namen und eine Farbe (standardmäßig aus). Der Name steht im Titel des Tab-Bat-Fensters, ein Streifen in der Farbe oben im Tab-Bat-Fenster und in der Seitenleiste, und der erste Buchstabe am Symbol in der Symbolleiste',
          'Auch für große Bäume: Hunderte Fenster und Tausende Tabs bleiben flüssig',
          'Helle, dunkle und kontrastreiche Farben, weitere Farbschemata und eigene Farben',
          'Auf Deutsch und Englisch. Die Sprache folgt dem Browser, oder du wählst sie',
          'Eine Einrichtung in fünf Schritten nach der Installation. Jede Einstellung zeigt ihren Standard, und ein Abschnitt mit Änderungen lässt sich auf die Standardwerte zurücksetzen',
          'Ein Suchfeld über der Navigation der Einstellungen findet eine Einstellung auf jeder Seite, nach Name, Optionen oder Hinweis',
          'Eine Hilfe, die du durchsuchen kannst (Strg+F). Nach einem größeren Update (1.1, 1.2 …) sagt eine Zeile oben im Baum einmal, was neu ist',
        ],
        pictures: {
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
          wide: {
            name: 'settings',
            alt: 'Die Einstellungen mit dem geöffneten Abschnitt „Darstellung“: die Farben, und was unbenannte Fenster zeigen.',
          },
        },
      },
    ],
    browsers: {
      id: 'browsers',
      title: 'Chrome und Firefox',
      intro:
        'Tab-Bat läuft in Chrome ab Version 116 und in Firefox ab Version 140. Fast alles funktioniert in beiden gleich. Die wichtigsten Unterschiede:',
      groups: [
        {
          title: 'Nur in Chrome',
          points: [
            'Ein lokaler Ordner als Speicherort',
            'Andocken',
            'Die Seitenleiste geht mit in ein anderes Fenster (in Firefox bleibt sie in ihrem Fenster)',
            'Nebeneinander (geteilte Ansicht), wo der Browser sie hat',
            'Gemerkte Fensterpositionen werden mit den Bildschirmen abgeglichen',
            'file://-Adressen öffnen, mit „Zugriff auf Datei-URLs zulassen“',
          ],
        },
        {
          title: 'Nur in Firefox',
          points: [
            '„Neuer Tab darunter“ im Menü der Tableiste',
            'Tab-Umgebungen: Ein Kästchen markiert einen Tab in einer Tab-Umgebung. Sie bleibt auf diesem Gerät erhalten, und gespeicherte Tabs öffnen sich wieder darin, wenn du das einschaltest',
          ],
        },
      ],
      note: 'Edge, Brave, Vivaldi und andere Chromium-Browser nutzen die Chrome-Version und sollten funktionieren, sind aber nicht getestet. Unter Linux mit Wayland entscheidet der Fenstermanager, wo Fenster erscheinen, und Andocken funktioniert nicht; über XWayland gestartet, kommen die Positionen zurück.',
      pictures: {
        none: 'Ein Vergleich in Worten; auf dem Bildschirm gibt es dazu nichts zu zeigen.',
      },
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
            'In Tab-Bat: Menü ⋯ → „Importieren …“, dann die Fenster und die Liste wählen',
            'Gruppen werden zu Abschnitten; Notizen, Trenner und die Verschachtelung kommen mit',
            'Ein Import fügt gespeicherte Fenster hinzu und überschreibt nichts (außer du wählst, alles zu ersetzen), und Rückgängig nimmt ihn zurück',
          ],
        },
        {
          title: 'Dich in Tab-Bat zurechtfinden',
          points: [
            'Jedes Fenster und jeder Tab ist offen, gespeichert oder im Archiv. Der erste Schritt der Einrichtung und der erste Teil der Hilfe erklären die drei',
            '„Schließen und behalten“ schließt ein Fenster oder einen Tab und behält ihn. „Löschen“ nimmt ihn aus dem Baum',
            'Benenne ein Fenster oder markiere es als Favorit, dann bleibt es dauerhaft',
            'Notizen (N), Trenner (Umschalt+N) und Abschnitte. Eine Notiz aus nur --- wird zum Trenner',
            'Die Hilfe (?) erklärt jeden Teil und zeigt alle Tasten',
          ],
        },
      ],
      pictures: {
        shots: [
          {
            name: 'setup-finish',
            alt: 'Der letzte Schritt der Einrichtung von Tab-Bat, „Fertig“: der Hinweis „Kommst du von Tabs Outliner?“ mit dem Knopf „Datei importieren …“ und Hinweise zu privaten Fenstern und Speicherorten.',
          },
        ],
      },
    },
  },
};
