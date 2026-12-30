import type { MilestoneNews, NewsEntry } from '../../news';
import { defineMessages } from '../define';

/** A milestone's news, typed so that every language has the same shape. */
const news = (...entries: NewsEntry[]): MilestoneNews => entries;

/**
 * What is new, once after a bigger update (decision 0020): the line at the top of the tree
 * and the news of each milestone (minor version). A change that users notice adds its news
 * here with the change, in its milestone's entry; a milestone with nothing to show says so
 * with `NOTHING_TO_SHOW` (`src/lib/news.ts`). Short, in the words of the interface: a few
 * words as the title for the line, one or two sentences for the list.
 */
export default defineMessages({
  en: {
    newIn: (oldest: string, newest: string) =>
      oldest === newest ? `New in ${newest}:` : `New in ${oldest} to ${newest}:`,
    version: (milestone: string) => `Version ${milestone}`,
    more: 'More',
    close: 'Hide what is new',
    inHelp: 'In the help',
    label: 'What is new',
    showAll: 'Show what is new',
    nothingYet: 'Nothing new to show yet.',
    milestones: {
      '1.7': news(
        {
          title: 'This tab and this window, from the toolbar',
          text: 'The Tab-Bat icon in the toolbar now acts on the tab you are on: “This tab ›” moves it to another window or tab group and takes you there, adds a copy there, or closes and keeps it. The X in a window symbol at the top right closes the whole window and keeps it. This replaces “Add this page to” and “Move this tab to” in the right-click menu of web pages; “Add link to” stays. “This tab ›” and the X are there while “Show the quick list at the toolbar icon” (Settings → The Tab-Bat window) is on.',
          help: 'quick-list',
        },
        {
          title: 'On to the next tab, and keep this one',
          text: 'In a window worked tab by tab, the quick list at the toolbar icon names the tab that opens next. “Close and keep, open the next” keeps the current one as a saved tab. “Open the next, leave this one open” opens the next beside it.',
          help: 'tab-by-tab',
        },
        {
          title: 'No more doubled tabs',
          text: 'Tab-Bat says when a tab you move, copy or add is already in the target window (Settings → New and moved tabs). To clean up, right-click a window and choose “Find duplicate tabs …”: you see what is there more than once and pick the copy that stays.',
          help: 'states',
        },
        {
          title: 'Sort windows with the favorites first',
          text: 'In the context menu of a list head or a section, “Sort windows ›” has a new switch, “Favorites first, then named”. While it is on, every order brings your favorites to the top and the windows with a name below them. It is off until you switch it on.',
          help: 'lists',
        },
        {
          title: 'Undo for private windows by themselves',
          text: 'Private windows now have their own undo history. With an entry of a private window selected, Undo and Redo take back only what you did there, and both buttons show a small hat and glasses. Right after a change, Undo always takes back that change.',
          help: 'safety',
        },
      ),
      '1.6': news(
        {
          title: 'A queue, tab by tab',
          text: 'In a window worked tab by tab, “Queue ›” in the context menu of saved tabs lines up what opens next. Numbers show the order. Drag tabs onto a number to put them there.',
          help: 'tab-by-tab',
        },
        {
          title: 'Open a tab with its window',
          text: 'In a window that opens its tabs one by one or tab by tab, right-click a tab and choose “Open with the window”. It then opens with the window like a pinned tab, at its own place, and stays saved when you close it.',
          help: 'tab-by-tab',
        },
        {
          title: 'Move windows to the archive and back',
          text: 'Drag a window, open or saved, onto the archive, or right-click it and choose “Move to the archive”. It keeps its name and favorite mark there, and an open one closes with all its tabs saved. “Move back to the list” or dragging it out brings it back without opening it.',
          help: 'states',
        },
        {
          title: 'Keep a window in the list',
          text: 'Right-click an unnamed window and choose “Keep in the list”. It then stays in the list with all its tabs when you close it, like a named one, also on your other devices with this version.',
          help: 'states',
        },
        {
          title: 'Dragging in the tree is easier',
          text: 'A label at the pointer says where the entries land, and spots that take nothing are grayed out. A collapsed window or entry opens when you rest on it. Under Settings → Appearance you can also have a preview shown where they land.',
          help: 'controls',
        },
        {
          title: 'Get missing titles',
          text: 'Right-click a window with saved tabs that show only their address and choose “Get missing titles”. Tab-Bat opens each page for a moment in the background and takes its title, so the websites are visited. By default the pages are then in the browser’s history.',
          help: 'controls',
        },
        {
          title: 'Search in the settings',
          text: 'The field at the top left of the settings finds a setting on any page by its name, its options or its hint, and opens it there.',
          help: 'search',
        },
      ),
      '1.5': news(
        {
          title: 'Sort windows the other way round',
          text: '“Sort windows ›” now also sorts by name from Z to A, by tab count with the fewest first and by last used with the oldest first.',
          help: 'lists',
        },
        {
          title: 'Move a tab to a target',
          text: 'Right-click a page and choose “Tab-Bat › Move this tab to ›” to move its tab to a window or tab group. In the tree, “Move ›” of tabs and tab groups lists the same targets.',
          help: 'controls',
        },
        {
          title: 'A reading mark, tab by tab',
          text: 'A window worked tab by tab shows “Opens next” at the tab that opens next, also on your other devices. “Open this tab next” in the context menu of a saved tab chooses it yourself.',
          help: 'tab-by-tab',
        },
        {
          title: 'Name and color for this profile',
          text: 'With more than one browser profile, switch on “Show a name and color for this profile” under Settings → The Tab-Bat window → This profile in each, and give each profile a name and a color. It is off by default. The name shows in the title of the Tab-Bat window, the color in a strip at the top of the Tab-Bat window and the side panel, and the first letter on the toolbar icon.',
          help: 'controls',
        },
        {
          title: 'Open tabs at the top',
          text: 'The numbers at the top of Tab-Bat show how many of all windows and tabs are open, for example “4/25” beside the window icon and “23/4,233” beside the tab icon. Point at them to read it in words.',
          help: 'states',
        },
      ),
      '1.4': news(
        {
          title: 'One by one, with pinned tabs',
          text: 'A window set to “Open tabs one by one only” now opens with its pinned tabs and, if it works tab by tab, with its next tab, also with “Open at start”. Before, it did not open at all.',
          help: 'controls',
        },
        {
          title: 'New lists arrive not loaded',
          text: 'Lists new to a device, also when you set up a new device, arrive there as “Not loaded” and show nothing in the tree. Under Settings → Lists you choose which ones to load. When lists arrive later, a notice says how many.',
          help: 'lists',
        },
        {
          title: 'Sort windows once',
          text: 'Right-click a list’s head or a section heading and choose “Sort windows ›” to put its windows in order by name, tab count or last used. Undo takes it back.',
          help: 'lists',
        },
        {
          title: 'Filter by state',
          text: 'The button next to the search shows only open entries, only saved ones or only favorites, also together with a search. Esc in the search clears both.',
          help: 'search',
        },
        {
          title: 'Add this page to',
          text: 'Right-click a page and choose “Tab-Bat › Add this page to ›” to add a copy of it to a window or tab group, as “Add link to” does for links.',
          help: 'controls',
        },
        {
          title: 'Partly open windows recognized',
          text: 'A saved window that had only some of its tabs open when it closed is recognized when the browser brings those tabs back, after a restart or when you reopen it in the browser. Before, it came back as a new window beside the saved one.',
          help: 'states',
        },
        {
          title: 'Context menu by keyboard',
          text: 'Enter or → on an entry with a list of choices, such as “Move ›”, puts the focus on its first choice. “‹ Back”, ← or Esc go back to that entry.',
          help: 'shortcuts',
        },
        {
          title: 'Side panel shortcut closes it',
          text: 'The keyboard shortcut for the side panel now also closes it when it is open in the current window.',
          help: 'controls',
          only: 'chrome',
        },
      ),
      '1.3': news(
        {
          title: 'Links keep their title',
          text: '“Add link to” saves a link with its label from the page, as Firefox does, instead of its bare address.',
          help: 'controls',
          only: 'chrome',
        },
        {
          title: 'Sync problems on the icon',
          text: 'The toolbar icon shows “!” when the sync needs attention, also with the Tab-Bat window closed. It can show the number of open tabs, too (settings, The Tab-Bat window).',
          help: 'lists',
        },
        {
          title: 'Undo history',
          text: 'The button beside Undo and Redo lists the steps with how long ago; a click goes back to any of them at once.',
          help: 'safety',
        },
        {
          title: 'Private, also in older backups',
          text: 'Making a list private can take its readable copies out of the older backups too, on every device: the internal ones and those in the storage locations, also one that is offline then.',
          help: 'private',
        },
        {
          title: 'Tab by tab, one at a time',
          text: 'Only closing the last open tab opens the next one; pinned tabs stay. When the active tab closes, the first remaining tab (or a random one) comes to the front.',
          help: 'tab-by-tab',
        },
        {
          title: 'Import by list',
          text: 'The import lists a backup’s windows under the list they come from, each list with a checkbox. A private list shows as “Private list” until its key opens it.',
          help: 'safety',
        },
        {
          title: 'Onto a list’s head',
          text: 'Drop tabs and windows on a list’s head, or move them there with Ctrl+X, to put them at the end of that list, also of an empty one. The arrow keys stop on the heads.',
          help: 'controls',
        },
      ),
      '1.2': news(
        {
          title: 'Coming from OneTab or Session Buddy',
          text: 'Paste OneTab’s list into the tree, or import it as a text file or OneTab’s HTML export: each group becomes a saved window with its name. The import reads Session Buddy’s JSON export too.',
          help: 'safety',
        },
        {
          title: 'Windows that open at start',
          text: 'Mark a window or section with “Open at start” (right-click): it opens when the browser starts, never twice. The browser’s empty start window can close by itself, too (settings, The Tab-Bat window).',
          help: 'controls',
        },
        {
          title: 'A quick look into the archive',
          text: 'A window you open from the archive shows “From archive” and goes back there with all its tabs when you close it. A name, a note, another tab or “Keep in the list” keeps it in the list.',
          help: 'states',
        },
        {
          title: 'Unload tabs',
          text: 'A moon marks an unloaded tab. “Unload tab”, “Unload tabs” and “Unload the other tabs” in the context menu free memory; the tabs load again when you go to them.',
          help: 'controls',
        },
        {
          title: 'Open without loading',
          text: 'A saved window can open with only its active tab loaded, the others with their titles but unloaded: from the context menu, or always with a setting.',
          help: 'controls',
        },
      ),
      '1.1': news(
        {
          title: 'Add a link to a window or tab group',
          text: 'Right-click a link in a page: “Tab-Bat: Add link to ›” puts it into a window or tab group, opened in the background where that window is open, else saved for later.',
          help: 'controls',
        },
        {
          title: 'Tab groups as favorites',
          text: 'A tab group can be a favorite now, like a window or a tab: it shows in the quick list, and its window stays in the list when you close it, like a named window.',
          help: 'controls',
        },
        {
          title: 'Close the other tabs and keep them',
          text: 'In the context menu of a tab: every other open tab of the window closes and stays saved in its place. One undo opens them all again.',
          help: 'controls',
        },
        {
          title: 'Search in the help',
          text: 'Ctrl+F in the open help goes to a search field at its top that shows only the parts with a match.',
          help: 'search',
        },
        {
          title: 'When the sync last ran',
          text: 'A storage location’s status shows when a round runs, when the last one got through, and when Tab-Bat tries again after a problem.',
          help: 'lists',
        },
        {
          title: 'The key right when connecting',
          text: 'Connecting a storage location your other devices already use asks for its key (or passphrase) right there, and says where to find it: “Show key” in the settings of a device that has it.',
          help: 'lists',
        },
        {
          title: 'Backups from storage locations',
          text: '⋯ → “Backup from a storage location …” lists the daily backups of every storage location, the Tab-Bat server included, to bring one back.',
          help: 'safety',
        },
        {
          title: 'Forget a storage location',
          text: '“Forget this storage location …” in its section makes this device forget it; nothing in it is deleted, and your lists here stay.',
          help: 'lists',
        },
        {
          title: 'Setup codes with the Tab-Bat server',
          text: 'A settings file or setup code with the access to the storage locations now brings the Tab-Bat server along too. Taking settings over asks in the same click for the access they need, such as for “Also search the text of pages”.',
          help: 'lists',
        },
        {
          title: 'What is stored where',
          text: 'The help’s part “Safety net” says what stays in this browser, what goes to a storage location, and which permissions Tab-Bat holds or asks for.',
          help: 'safety',
        },
        {
          title: 'Follow the active tab with Shift+click',
          text: 'Shift+click on “Show active tab” switches following the active tab on or off.',
          help: 'controls',
        },
        {
          title: 'Reset a section of the settings',
          text: 'A section with a setting changed ends with “Reset to the defaults …”, which lists what goes back before it does.',
        },
        {
          title: 'Ctrl+A selects step by step',
          text: 'Each Ctrl+A in the tree selects more: the window, its list, all lists that are not private, then the private lists, then the private windows, then everything with the archive.',
          help: 'controls',
        },
        {
          title: 'All windows of a list into another',
          text: 'Right-click a list’s head: “Move all windows to ›” or “Copy all windows to ›”. The “Move ›” of a window lists the other lists too.',
          help: 'lists',
        },
        {
          title: 'Tabs in containers marked',
          text: 'A box in a tab’s row marks a tab that is in a Firefox container, open or saved.',
          help: 'controls',
          only: 'firefox',
        },
        {
          title: 'What is new, at any time',
          text: 'The settings page “What is new” lists the news of every version, as does “Show what is new” in the help.',
          help: 'controls',
        },
      ),
    },
  },
  de: {
    newIn: (oldest: string, newest: string) =>
      oldest === newest ? `Neu in ${newest}:` : `Neu in ${oldest} bis ${newest}:`,
    version: (milestone: string) => `Version ${milestone}`,
    more: 'Mehr',
    close: 'Neuigkeiten ausblenden',
    inHelp: 'In der Hilfe',
    label: 'Neuigkeiten',
    showAll: 'Zeigen, was neu ist',
    nothingYet: 'Noch nichts Neues zu zeigen.',
    milestones: {
      '1.7': news(
        {
          title: 'Dieser Tab und dieses Fenster, an der Symbolleiste',
          text: 'Das Symbol von Tab-Bat in der Symbolleiste kümmert sich jetzt auch um den Tab, in dem du gerade bist: „Dieser Tab ›“ verschiebt ihn in ein anderes Fenster oder eine Tabgruppe und nimmt dich dorthin mit, fügt dort eine Kopie hinzu oder schließt und behält ihn. Das X in einem Fenstersymbol oben rechts schließt das ganze Fenster und behält es. Das ersetzt „Diese Seite hinzufügen zu“ und „Diesen Tab verschieben nach“ im Rechtsklick-Menü von Webseiten. „Link hinzufügen zu“ bleibt. „Dieser Tab ›“ und das X gibt es, solange „Schnellwahl am Symbol in der Symbolleiste zeigen“ (Einstellungen → Das Tab-Bat-Fenster) an ist.',
          help: 'quick-list',
        },
        {
          title: 'Weiter zum nächsten Tab, diesen behalten',
          text: 'In einem Fenster, das du Tab für Tab abarbeitest, nennt die Schnellwahl am Symbol in der Symbolleiste den Tab, der als Nächstes aufgeht. „Schließen und behalten, nächsten öffnen“ behält den aktuellen als gespeicherten Tab. „Nächsten öffnen, diesen offen lassen“ öffnet den nächsten daneben.',
          help: 'tab-by-tab',
        },
        {
          title: 'Keine doppelten Tabs mehr',
          text: 'Tab-Bat sagt, wenn ein Tab, den du verschiebst, kopierst oder hinzufügst, schon im Zielfenster ist (Einstellungen → Neue und verschobene Tabs). Zum Aufräumen wähle per Rechtsklick auf ein Fenster „Doppelte Tabs finden …“: Du siehst, was dort mehrfach ist, und wählst, welche Kopie bleibt.',
          help: 'states',
        },
        {
          title: 'Fenster sortieren, Favoriten zuerst',
          text: 'Im Kontextmenü eines Listenkopfs oder Abschnitts hat „Fenster sortieren ›“ einen neuen Schalter: „Favoriten zuerst, dann benannte“. Ist er an, holt jede Reihenfolge deine Favoriten nach oben und darunter die Fenster mit Namen. Er ist aus, bis du ihn einschaltest.',
          help: 'lists',
        },
        {
          title: 'Rückgängig für private Fenster getrennt',
          text: 'Private Fenster haben jetzt ihren eigenen Verlauf der Schritte. Ist ein Eintrag eines privaten Fensters ausgewählt, nehmen Rückgängig und Wiederholen nur zurück, was du dort getan hast, und beide Knöpfe zeigen einen kleinen Hut mit Brille. Direkt nach einer Änderung nimmt Rückgängig immer diese Änderung zurück.',
          help: 'safety',
        },
      ),
      '1.6': news(
        {
          title: 'Eine Warteschlange, Tab für Tab',
          text: 'In einem Fenster, das du Tab für Tab abarbeitest, legst du mit „Warteschlange ›“ im Kontextmenü gespeicherter Tabs fest, was als Nächstes aufgeht. Zahlen zeigen die Reihenfolge. Zieh Tabs auf eine Zahl, um sie dort einzureihen.',
          help: 'tab-by-tab',
        },
        {
          title: 'Einen Tab mit dem Fenster öffnen',
          text: 'Wähle in einem Fenster, dessen Tabs sich nur einzeln oder Tab für Tab öffnen, per Rechtsklick auf einen Tab „Mit dem Fenster öffnen“. Er geht dann wie ein angehefteter Tab mit dem Fenster auf, an seinem eigenen Platz, und bleibt gespeichert, wenn du ihn schließt.',
          help: 'tab-by-tab',
        },
        {
          title: 'Fenster ins Archiv verschieben und zurück',
          text: 'Zieh ein Fenster, offen oder gespeichert, auf das Archiv oder wähle per Rechtsklick „Ins Archiv verschieben“. Name und Favoritenmarke behält es dort, und ein offenes schließt sich, alle Tabs gespeichert. Mit „In die Liste zurückholen“ oder durch Herausziehen kommt es zurück, ohne dass es sich öffnet.',
          help: 'states',
        },
        {
          title: 'Ein Fenster in der Liste behalten',
          text: 'Wähle per Rechtsklick auf ein Fenster ohne Namen „In der Liste behalten“. Es bleibt dann mit allen Tabs in der Liste, wenn du es schließt, wie ein benanntes, auch auf deinen anderen Geräten mit dieser Version.',
          help: 'states',
        },
        {
          title: 'Leichter ziehen im Baum',
          text: 'Am Zeiger steht, wo die Einträge landen, und Stellen, die nichts aufnehmen, sind ausgegraut. Ein zugeklapptes Fenster oder ein zugeklappter Eintrag öffnet sich, wenn der Zeiger darauf ruht. Unter Einstellungen → Darstellung kannst du dir dort, wo sie landen, auch eine Vorschau zeigen lassen.',
          help: 'controls',
        },
        {
          title: 'Fehlende Titel holen',
          text: 'Wähle per Rechtsklick auf ein Fenster mit gespeicherten Tabs, die nur ihre Adresse zeigen, „Fehlende Titel holen“. Tab-Bat öffnet jede Seite kurz im Hintergrund und übernimmt ihren Titel, die Websites werden also besucht. Standardmäßig stehen die Seiten danach in der Chronik des Browsers.',
          help: 'controls',
        },
        {
          title: 'Suche in den Einstellungen',
          text: 'Das Feld links oben in den Einstellungen findet eine Einstellung auf jeder Seite, nach Name, Optionen oder Hinweis, und öffnet sie dort.',
          help: 'search',
        },
      ),
      '1.5': news(
        {
          title: 'Fenster andersherum sortieren',
          text: '„Fenster sortieren ›“ sortiert jetzt auch andersherum: nach Name von Z bis A, nach Anzahl der Tabs mit den wenigsten zuerst und nach letzter Nutzung mit den ältesten zuerst.',
          help: 'lists',
        },
        {
          title: 'Einen Tab zu einem Ziel verschieben',
          text: 'Klicke mit rechts in eine Seite und wähle „Tab-Bat › Diesen Tab verschieben nach ›“, um ihren Tab in ein Fenster oder eine Tabgruppe zu verschieben. Im Baum zeigt „Verschieben ›“ bei Tabs und Tabgruppen dieselben Ziele.',
          help: 'controls',
        },
        {
          title: 'Eine Lesemarke, Tab für Tab',
          text: 'Ein Fenster, das du Tab für Tab abarbeitest, zeigt „Geht als Nächstes auf“ an dem Tab, der als Nächstes aufgeht, auch auf deinen anderen Geräten. Mit „Diesen Tab als nächsten öffnen“ im Kontextmenü eines gespeicherten Tabs wählst du ihn selbst.',
          help: 'tab-by-tab',
        },
        {
          title: 'Name und Farbe für dieses Profil',
          text: 'Mit mehreren Browser-Profilen schaltest du in jedem unter Einstellungen → Das Tab-Bat-Fenster → Dieses Profil „Name und Farbe für dieses Profil zeigen“ ein und gibst dem Profil einen Namen und eine Farbe. Anfangs ist es aus. Der Name steht im Titel des Tab-Bat-Fensters, die Farbe in einem Streifen oben im Tab-Bat-Fenster und in der Seitenleiste und der erste Buchstabe am Symbol in der Symbolleiste.',
          help: 'controls',
        },
        {
          title: 'Offene Tabs oben',
          text: 'Die Zahlen oben in Tab-Bat zeigen, wie viele Fenster und Tabs von allen offen sind, zum Beispiel „4/25“ neben dem Fenster-Symbol und „23/4.233“ neben dem Tab-Symbol. Zeig auf sie, um es in Worten zu lesen.',
          help: 'states',
        },
      ),
      '1.4': news(
        {
          title: 'Einzeln, mit angehefteten Tabs',
          text: 'Ein Fenster auf „Nur einzeln öffnen“ geht jetzt mit seinen angehefteten Tabs auf und, wenn es Tab für Tab abgearbeitet wird, mit seinem nächsten Tab, auch mit „Beim Start öffnen“. Bisher ging es gar nicht auf.',
          help: 'controls',
        },
        {
          title: 'Neue Listen kommen nicht geladen an',
          text: 'Neue Listen kommen auf einem Gerät als „Nicht geladen“ an, auch wenn du es neu einrichtest, und zeigen dort nichts im Baum. Unter Einstellungen → Listen wählst du, welche du lädst. Kommen später Listen an, sagt ein Hinweis, wie viele.',
          help: 'lists',
        },
        {
          title: 'Fenster einmal sortieren',
          text: 'Klicke mit rechts auf den Kopf einer Liste oder eine Abschnittsüberschrift und wähle „Fenster sortieren ›“. Das ordnet ihre Fenster nach Name, Anzahl der Tabs oder letzter Nutzung, und Rückgängig nimmt es zurück.',
          help: 'lists',
        },
        {
          title: 'Nach Zustand filtern',
          text: 'Der Knopf neben der Suche zeigt nur offene Einträge, nur gespeicherte oder nur Favoriten, auch zusammen mit einer Suche. Esc in der Suche leert beides.',
          help: 'search',
        },
        {
          title: 'Diese Seite hinzufügen zu',
          text: 'Klicke mit rechts in eine Seite und wähle „Tab-Bat › Diese Seite hinzufügen zu ›“. Das fügt eine Kopie davon einem Fenster oder einer Tabgruppe hinzu, wie „Link hinzufügen zu“ es mit Links macht.',
          help: 'controls',
        },
        {
          title: 'Teils offene Fenster wiedererkannt',
          text: 'Ein gespeichertes Fenster, von dem beim Schließen nur einige Tabs offen waren, wird wiedererkannt, wenn der Browser diese Tabs zurückbringt: nach einem Neustart oder wenn du es im Browser wieder öffnest. Bisher kam es als neues Fenster neben dem gespeicherten zurück.',
          help: 'states',
        },
        {
          title: 'Kontextmenü mit der Tastatur',
          text: 'Enter oder → auf einem Eintrag mit einer Auswahl, etwa „Verschieben ›“, setzt den Fokus auf deren erste Wahl. „‹ Zurück“, ← oder Esc führen zurück zu diesem Eintrag.',
          help: 'shortcuts',
        },
        {
          title: 'Seitenleiste per Kürzel schließen',
          text: 'Das Tastenkürzel der Seitenleiste schließt sie jetzt auch, wenn sie im aktuellen Fenster offen ist.',
          help: 'controls',
          only: 'chrome',
        },
      ),
      '1.3': news(
        {
          title: 'Links behalten ihren Titel',
          text: '„Link hinzufügen zu“ speichert einen Link mit seiner Beschriftung von der Seite, wie in Firefox, statt nur mit seiner Adresse.',
          help: 'controls',
          only: 'chrome',
        },
        {
          title: 'Abgleich-Probleme am Symbol',
          text: 'Das Symbol in der Symbolleiste zeigt „!“, wenn beim Abgleich etwas schiefging, auch bei geschlossenem Tab-Bat-Fenster. Es kann auch die Anzahl der offenen Tabs zeigen (Einstellungen, Das Tab-Bat-Fenster).',
          help: 'lists',
        },
        {
          title: 'Verlauf der Schritte',
          text: 'Der Knopf neben Rückgängig und Wiederholen zeigt die Schritte und wie lange sie her sind; ein Klick geht auf einmal zu jedem davon zurück.',
          help: 'safety',
        },
        {
          title: 'Privat, auch in älteren Backups',
          text: 'Wird eine Liste privat, kann Tab-Bat ihre lesbaren Kopien auch aus älteren Backups entfernen, auf jedem Gerät: aus den internen und aus denen in den Speicherorten, auch wenn einer gerade nicht erreichbar ist.',
          help: 'private',
        },
        {
          title: 'Tab für Tab, einer nach dem anderen',
          text: 'Erst das Schließen des letzten offenen Tabs öffnet den nächsten; angeheftete Tabs bleiben. Schließt der aktive Tab, kommt der erste der übrigen (oder ein zufälliger) nach vorn.',
          help: 'tab-by-tab',
        },
        {
          title: 'Import nach Listen',
          text: 'Der Import zeigt die Fenster eines Backups unter der Liste, aus der sie kommen, jede Liste mit einem Kästchen. Eine private Liste steht als „Private Liste“ da, bis ihr Schlüssel sie öffnet.',
          help: 'safety',
        },
        {
          title: 'Auf den Kopf einer Liste',
          text: 'Leg Tabs und Fenster auf den Kopf einer Liste, mit der Maus oder mit Strg+X, um sie ans Ende dieser Liste zu setzen, auch einer leeren. Die Pfeiltasten halten auf den Köpfen.',
          help: 'controls',
        },
      ),
      '1.2': news(
        {
          title: 'Umzug von OneTab oder Session Buddy',
          text: 'Füge die Liste aus OneTab in den Baum ein oder importiere sie als Textdatei oder als HTML-Export von OneTab: Jede Gruppe wird ein gespeichertes Fenster mit ihrem Namen. Der Import liest auch den JSON-Export von Session Buddy.',
          help: 'safety',
        },
        {
          title: 'Fenster, die beim Start aufgehen',
          text: 'Markiere ein Fenster oder einen Abschnitt mit „Beim Start öffnen“ (Rechtsklick): Es öffnet sich beim Start des Browsers, nie doppelt. Auch das leere Startfenster des Browsers kann sich von selbst schließen (Einstellungen, Das Tab-Bat-Fenster).',
          help: 'controls',
        },
        {
          title: 'Kurz ins Archiv schauen',
          text: 'Ein Fenster, das du aus dem Archiv öffnest, zeigt „Aus dem Archiv“ und geht beim Schließen mit allen Tabs dorthin zurück. Ein Name, eine Notiz, ein weiterer Tab oder „In der Liste behalten“ behält es in der Liste.',
          help: 'states',
        },
        {
          title: 'Tabs entladen',
          text: 'Ein Mond zeigt einen entladenen Tab. „Tab entladen“, „Tabs entladen“ und „Andere Tabs entladen“ im Kontextmenü geben Arbeitsspeicher frei; die Tabs laden wieder, wenn du zu ihnen gehst.',
          help: 'controls',
        },
        {
          title: 'Öffnen ohne zu laden',
          text: 'Ein gespeichertes Fenster kann sich öffnen, ohne mehr als den aktiven Tab zu laden; die anderen zeigen ihren Titel, laden aber erst später: über das Kontextmenü oder immer, per Einstellung.',
          help: 'controls',
        },
      ),
      '1.1': news(
        {
          title: 'Link zu einem Fenster oder einer Tabgruppe hinzufügen',
          text: 'Rechtsklick auf einen Link in einer Seite: „Tab-Bat: Link hinzufügen zu ›“ bringt ihn in ein Fenster oder eine Tabgruppe, im Hintergrund geöffnet, wo das Fenster offen ist, sonst für später gespeichert.',
          help: 'controls',
        },
        {
          title: 'Tabgruppen als Favoriten',
          text: 'Auch eine Tabgruppe kann jetzt ein Favorit sein, wie ein Fenster oder ein Tab: Sie erscheint in der Schnellwahl, und ihr Fenster bleibt beim Schließen in der Liste wie ein benanntes Fenster.',
          help: 'controls',
        },
        {
          title: 'Andere Tabs schließen und behalten',
          text: 'Im Kontextmenü eines Tabs: Alle anderen offenen Tabs des Fensters schließen und bleiben an ihrem Platz gespeichert. Einmal Rückgängig öffnet sie alle wieder.',
          help: 'controls',
        },
        {
          title: 'Suche in der Hilfe',
          text: 'Strg+F in der offenen Hilfe führt zu einem Suchfeld oben, das nur die Teile mit einem Treffer zeigt.',
          help: 'search',
        },
        {
          title: 'Wann zuletzt abgeglichen wurde',
          text: 'Der Status eines Speicherorts zeigt, wann ein Abgleich läuft, wann der letzte durchkam und wann Tab-Bat es nach einem Problem wieder versucht.',
          help: 'lists',
        },
        {
          title: 'Der Schlüssel gleich beim Verbinden',
          text: 'Verbindest du einen Speicherort, den deine anderen Geräte schon nutzen, fragt Tab-Bat gleich dort nach seinem Schlüssel (oder seiner Passphrase) und sagt, wo er steht: „Schlüssel zeigen“ in den Einstellungen eines Geräts, das ihn hat.',
          help: 'lists',
        },
        {
          title: 'Backups aus Speicherorten',
          text: '⋯ → „Backup aus einem Speicherort …“ zeigt die täglichen Backups aller Speicherorte, auch des Tab-Bat-Servers, um eines zurückzuholen.',
          help: 'safety',
        },
        {
          title: 'Einen Speicherort vergessen',
          text: '„Diesen Speicherort vergessen …“ in seinem Abschnitt lässt dieses Gerät ihn vergessen; darin wird nichts gelöscht, und deine Listen hier bleiben.',
          help: 'lists',
        },
        {
          title: 'Einrichtungscodes mit dem Tab-Bat-Server',
          text: 'Eine Einstellungsdatei oder ein Einrichtungscode mit dem Zugang zu den Speicherorten nimmt jetzt auch den Tab-Bat-Server mit. Beim Übernehmen von Einstellungen fragt Tab-Bat im selben Klick nach dem Zugriff, den sie brauchen, etwa für „Auch im Text der Seiten suchen“.',
          help: 'lists',
        },
        {
          title: 'Was wo gespeichert wird',
          text: 'Der Teil „Sicherheitsnetz“ der Hilfe sagt, was in diesem Browser bleibt, was zu einem Speicherort geht und welche Berechtigungen Tab-Bat immer hat oder erfragt.',
          help: 'safety',
        },
        {
          title: 'Dem aktiven Tab folgen mit Umschalt+Klick',
          text: 'Umschalt+Klick auf „Aktiven Tab zeigen“ schaltet das Folgen ein oder aus.',
          help: 'controls',
        },
        {
          title: 'Einen Abschnitt der Einstellungen zurücksetzen',
          text: 'Ein Abschnitt mit einer geänderten Einstellung endet mit „Auf die Standardwerte zurücksetzen …“, das vorher zeigt, was zurückgeht.',
        },
        {
          title: 'Strg+A wählt Schritt für Schritt aus',
          text: 'Jedes Strg+A im Baum wählt mehr aus: das Fenster, seine Liste, alle Listen, die nicht privat sind, dann die privaten Listen, dann die privaten Fenster, dann alles mit dem Archiv.',
          help: 'controls',
        },
        {
          title: 'Alle Fenster einer Liste in eine andere',
          text: 'Rechtsklick auf den Kopf einer Liste: „Alle Fenster verschieben nach ›“ oder „Alle Fenster kopieren nach ›“. „Verschieben ›“ eines Fensters zeigt jetzt auch die anderen Listen.',
          help: 'lists',
        },
        {
          title: 'Tabs in Tab-Umgebungen markiert',
          text: 'Ein Kästchen in der Zeile eines Tabs zeigt, dass er in einer Tab-Umgebung von Firefox ist, offen oder gespeichert.',
          help: 'controls',
          only: 'firefox',
        },
        {
          title: 'Neuigkeiten jederzeit',
          text: 'Die Seite „Neuigkeiten“ in den Einstellungen listet die Neuigkeiten jeder Version, ebenso „Zeigen, was neu ist“ in der Hilfe.',
          help: 'controls',
        },
      ),
    },
  },
});
