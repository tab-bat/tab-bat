import { defineMessages } from '../define';

/**
 * A piece of a help text: plain text, a key (shown as `<kbd>`) or a bold term. Texts with
 * markup are lists of pieces, so that each language can place the markup where it fits.
 */
export type HelpPart = string | { kbd: string } | { b: string };

const kbd = (key: string): HelpPart => ({ kbd: key });
const b = (text: string): HelpPart => ({ b: text });

/** The help dialog. `click` is "Click" or "Double-click", depending on the settings. */
export default defineMessages({
  en: {
    button: 'Help',
    title: 'How Tab-Bat works',
    click: 'Click',
    doubleClick: 'Double-click',

    statesHeading: 'Open, saved, archived',
    open: 'Open',
    openText:
      'The tab or window is open in the browser. Open windows have a light colored background, open tabs have colored icons.',
    saved: 'Saved',
    savedText: (click: string) =>
      `Closed in the browser but kept in the list, in gray text with a gray icon. ${click} reopens it in its place.`,
    archive: 'Archive',
    archiveText:
      'Unnamed windows you close in the browser go to the archive at the end of the tree, on a gray background (unless you switched the archive off). Named windows stay at the top. “Keep in the list” in the context menu of an unnamed window, open or saved, makes it stay too, also for several selected ones. It then stays in the list with all its tabs when you close it, also on your other devices. A small mark in its row shows this, and the quick list shows it with the named windows. “Don’t keep in the list” switches it off again. An empty kept window goes when you close it, unlike an empty named one, which stays. A window that shows only new tabs or blank pages does not go to the archive, unless it has a tab group or is worked tab by tab. It goes away, and undo brings it back. How many closed windows a list keeps is set per list, under Settings → Lists → More …. “Move to the archive” in the context menu of a window, open or saved, puts it there yourself, also several selected ones. It keeps its name and marks there, but no longer “Keep in the list”, and an open window closes with all its tabs saved. If the archive is full, its oldest window goes. You can also drag windows onto the archive or its heading, where they go to the top. “Move back to the list” takes a window out again without opening it, with the icon in its row or in its context menu. Dragged out, it lands where you drop it. A window you took back stays in the list as with “Keep in the list”, also when you close it later. The archive never deletes a window that you named, marked as favorite or set to “Open tabs one by one only”, or that holds a note, a favorite tab group or a tab with a note or favorite mark. The same goes for a window worked tab by tab with a tab marked “Open with the window”. A window you open from the archive shows “From archive” and a dashed frame. When you close it, it goes back to the top of the archive with all its tabs, also the ones you opened. It becomes a normal window when you give it a name or a favorite mark it did not have, add or remove a tab, add a note, set it to “Open tabs one by one only”, mark it “Open at start”, work through it tab by tab, or move it. “Keep in the list” (in its context menu, or a click on the mark) keeps it for good. It then stays in the list with all its tabs whenever you close it, like a named window, also on your other devices. “Close and keep” on the window or one of its tabs keeps it whole this one time. After that it is a saved window like any other. Just after you close a window in the browser, a mark with a dashed frame says for a moment what becomes of it.',
    cleanup: 'Clean up',
    cleanupText:
      '“Clean up …” in the ⋯ menu lists saved tabs you have not used for a long time, and you delete them or keep them. Tab-Bat also suggests it now and then (see Settings). Entries with a note or a favorite mark and tabs marked “Open with the window” always stay.',
    cleanupDuplicatesText:
      '“Duplicate tabs …” in the ⋯ menu finds the same address more than once within a list. For one window, right-click it and choose “Find duplicate tabs …”; several selected windows are compared together. “Also compare with other windows” adds the copies elsewhere in the list. The part after # never counts. The part after ? counts, unless you clear the checkbox at the top. Private windows are left out. It keeps one of each (“Keep none” deletes them all). First choice is one in a window that stays (saved, named or favorite), then open comes before saved, and with a note or favorite before without.',
    cleanupShowText:
      'The “Show in the tree” button next to an entry shows it in the tree, with everything around it. “Back to clean-up” at the bottom brings the list back, with your choice.',
    head: 'The numbers at the top',
    headText:
      'At the top of Tab-Bat, “4/25” beside the window icon means that 4 of 25 windows are open, and “23/4,233” beside the tab icon that 23 of 4,233 tabs are open. The open number is bold. The numbers count every list in the tree and the private windows Tab-Bat shows. Windows in the archive, read-only lists and other devices’ trees are not counted. A search, a filter or collapsed lists and sections do not change the numbers. Pointing at the numbers says the same in words, with the version of Tab-Bat.',

    controlsHeading: 'Controls',
    clickItem: (click: string): HelpPart[] => [
      b(click),
      ' an entry to open it or bring it to the front. For a window with only some of its tabs open, this can also open the other tabs, depending on the settings.',
    ],
    selectItem: (double: boolean): HelpPart[] => [
      b('Select'),
      `: ${double ? 'Click' : 'Ctrl+click'} selects an entry, `,
      kbd('Ctrl'),
      '+click adds more, ',
      kbd('Shift'),
      '+click selects a range. Or drag a frame on an empty area. ',
      kbd('Ctrl'),
      '+',
      kbd('A'),
      ' selects the whole window. Pressed again, it selects its list, then all lists that are not private, then also the private lists, then also the private windows, then everything with the archive (on the head of a list, that list comes first). What is private comes last, so that a move or Delete right after does not take it along by surprise. Moving or copying it out still asks first. Only what is shown counts, not a collapsed list or the closed archive. Dragging, the context menu and keys then apply to all selected entries.',
    ],
    rightClickItem: [b('Right-click'), ': context menu with all actions.'] as HelpPart[],
    dragItem: [
      b('Drag'),
      ': reorder tabs and windows. A tab dropped on the middle of a tab becomes its child tab, and a window dropped on the middle of a window merges the two. Links from a web page, the address bar or another program can be dragged in too. They become tabs at the mark, open in a window that is open, otherwise saved for later. Entries of Tab-Bat can only be dragged within one view, for example not from the Tab-Bat window into the side panel (Firefox: sidebar).',
    ] as HelpPart[],
    dragAidsItem: [
      b('While dragging'),
      ': a label next to the pointer says where the entries land, and screen readers hear it. The picture at the pointer is a small chip with the icon and title, or the number for several entries. “After” a row and “before” the next one are one spot, marked by a line in the gap. Below the last entry inside an expanded one, the pointer further left puts the entries one or more levels up, and the line starts at that level. The spot changes only about 4 pixels past a border. Spots that take nothing are grayed out, and over them the label says why. A collapsed window or entry opens when the pointer rests on it for 0.7 seconds. Near the top or bottom edge, the list scrolls at an even pace. In Settings → Appearance you can have a preview of the entries or a placeholder shown where they would land, and the window or entry they land in.',
    ] as HelpPart[],
    closeText: ' closes it in the browser, and the entry stays saved.',
    closeOthersText:
      '“Close the other tabs and keep them” (right-click a tab) closes every other open tab of its window, pinned ones and those in tab groups too. The selected tabs stay open. Each closed tab stays saved where it was. A pinned one is pinned again when you open it, and undo opens them all again.',
    delete: 'Delete',
    deleteText: [
      ' deletes it from the list, and open entries are closed in the browser as well. Child tabs move up. With ',
      kbd('Shift'),
      ' they are deleted too.',
    ] as HelpPart[],
    rename: 'Rename',
    renameText: ' names a window. Named windows stay in the list when you close them.',
    favorite: 'Favorite',
    favoriteText: [
      ' (or ',
      kbd('F'),
      ') marks a window, tab, tab group or section as a favorite. A favorite window, or one with a favorite tab group, stays in the list when you close it, like a named window. All favorites show in the quick list.',
    ] as HelpPart[],
    privateText:
      'Private windows show under their own head “Private windows” if the browser allows Tab-Bat in them. They have everything a list can do, but they are never saved. Right-click the head to keep them all in a list or close them all, or Ctrl+drag one to copy it into a list. A private list can open its windows privately (Settings → Lists). If your browser opens every window as a private window, a saved window opens there too. Its entry stays saved, and Tab-Bat does not save what you do in the private window.',
    lock: 'One by one',
    lockText:
      ' a window set to “Open tabs one by one only” (right-click) never opens as a whole. This is for windows with very many tabs. Wherever you open it (for example with a click, Enter, the quick list, the address bar, its context menu, “Open in a private window” or from a read-only list), its pinned tabs open, and so do its tabs marked “Open with the window” (right-click a tab). If it works tab by tab, its next tab opens too. With none of these, nothing opens. If it is already open, it only comes to the front. When you undo its closing, or move it between private and normal windows, it comes back with the tabs that were open. Its tabs still open one by one or as a selection, and a saved tab group in it opens as a whole group. Before more tabs than set in the settings open at once, Tab-Bat asks.',
    openAtStart: 'Open at start',
    openAtStartText:
      ' a window or section marked “Open at start” (right-click, and “Don’t open at start” takes the mark off) opens when the browser starts. A window the browser brings back itself does not open twice. A marked window, like every window of a marked section, stays in the list when you close it, so that it opens at the next start too. A window set to “Open tabs one by one only” opens at start as it does when you open it, with its pinned tabs, its tabs marked “Open with the window” and, tab by tab, its next tab. With none of these it stays closed. In the settings (The Tab-Bat window), “Close the browser’s empty start window” closes the window that the browser starts with if it holds only a new tab. It does so as soon as the Tab-Bat window or a marked window is open, and only within the first seconds, as later you may be using its new tab. Nothing closes while other windows are open, nor a start page you chose in the browser’s settings. Both happen only when the browser starts, not when Tab-Bat is switched on again or updated while the browser runs.',
    quickList: 'Quick list',
    quickListText:
      ' in the toolbar (or Alt+Shift+F anywhere in the browser) lists the favorites, the open windows and the closed ones that are named or kept in the list. Enter goes to a window, and Shift+Enter or a right-click shows it in the tree. A click does what it does in the tree: in double-click mode it shows the window, and a double-click goes to it. Marks show windows set to one by one only and those that work tab by tab. The tooltip of a closed one-by-one window says what a click opens.',
    buttonsHint: 'The buttons appear when you hover over an entry.',
    closeAllText:
      '“Close all windows and keep them” in the ⋯ menu closes all windows in the browser, and they stay saved. Windows under “Private windows” close too, and nothing of them is kept. “Close all windows, keep them and quit”, at the very end of the menu, does the same and then quits the browser.',
    moveItem: [
      b('Move without dragging'),
      ': ',
      kbd('Ctrl'),
      '+',
      kbd('X'),
      ' or Move › With a click in the context menu picks up the selected entries. A click (or ',
      kbd('Enter'),
      ' or ',
      kbd('Ctrl'),
      '+',
      kbd('V'),
      ' on the chosen row) puts them next to a row. On a list’s head it puts them at the end of that list, also of an empty one, and tabs go into a new saved window there. ',
      kbd('Esc'),
      ' cancels. Open tabs moved into a closed window open the window with just these tabs. Under Settings → New and moved tabs, you can choose instead to open all its tabs or to close the moved ones. For tabs and tab groups, “Move ›” also lists the targets of “Add link to”: the windows and groups used last, the favorites, the windows set to “Open tabs one by one only”, “Open windows ›” and “Find a target …”. A click there moves them to the end of that window or group at once, as dropping them there would. If a tab was already in the window it comes into, a notice says so and offers to keep only the older one. You can switch that off under Settings → New and moved tabs.',
    ] as HelpPart[],
    addLinkItem: [
      b('Add link to'),
      ': right-click a link in a page, then choose “Tab-Bat: Add link to ›” and a target. The targets are a window or tab group used last, a favorite, a window set to “Open tabs one by one only”, an open window, or “Find a target …” to search them all. A window open here gets the link opened in the background, unless it opens tabs one by one only. Any other target gets it as a saved tab at its end. A link from a private window goes into a normal list only after Tab-Bat asks. It also asks when the link is already in the target window. In Firefox the link opens in the container that most of the target’s tabs are in. Under Settings → New and moved tabs, you can turn this menu entry off. For the page you are on, use “This tab ›” in the quick list at the toolbar icon. It is there while “Show the quick list at the toolbar icon” (Settings → The Tab-Bat window) is on.',
    ] as HelpPart[],
    lastOpenItem: [
      b('Open the tabs open last'),
      ': for a saved window, the context menu (or ',
      kbd('Alt'),
      '+',
      kbd('Enter'),
      ', or ',
      kbd('Alt'),
      '+double-click) opens only the tabs that were open when it was closed, not all of them.',
    ] as HelpPart[],
    splitItem: [
      b('Side by side'),
      ' (Chrome only): select two tabs, then choose “Show side by side” in the context menu to show them in Chrome’s split view. In the tree a frame joins the two. “No longer side by side” ends it.',
    ] as HelpPart[],
    soundItem: [
      b('Pinned and sound'),
      ': a pin marks a tab pinned in the browser, and it opens pinned again. “Pin tab” and “Unpin tab” in the context menu switch it. A loudspeaker shows an open tab that plays sound, crossed out when it is muted. A click on it, or “Mute tab” in the context menu, switches it.',
    ] as HelpPart[],
    unloadItem: [
      b('Unloaded tabs'),
      ': a moon marks an open tab that is unloaded. It stays in the browser’s tab strip with its title but takes almost no memory, and its page loads when you go to it. “Unload tab”, “Unload tabs” (of a window, a tab group or a selection) and “Unload the other tabs” in the context menu unload tabs. The active tab stays loaded, and so do tabs that play sound, unless you unload such a tab alone. Pinned tabs unload too. What was typed into a page and not sent may be lost. “Open without loading” opens a saved window with only its active tab loaded. Pinned tabs, new tab pages and addresses that are not on the web load as well. In an open window, it opens a saved tab or tab group behind the active one. Under Settings → Clicking and opening → “When a saved window opens”, you can make that the default for windows, and the menu then shows “Open and load all tabs”. Tabs marked “Open with the window” then load too, in windows whose tabs open one by one or tab by tab. “Also load tabs marked ‘Open with the window’” below that setting switches this off. With “Load all its tabs”, the menu has “Open without loading” instead, and with it the marked tabs stay unloaded too. A window set to “Open tabs one by one only” has neither entry. In Chrome such a tab shows its address in the browser’s tab strip until it loads. In Tab-Bat it keeps its title and icon.',
    ] as HelpPart[],
    titlesItem: [
      b('Missing titles'),
      ': a saved tab whose page never loaded shows only its address. “Get missing titles” in the context menu of a window, a tab group or a selection gets the titles of such tabs, and “Get title again” does it for a single saved tab or for the saved tabs of a selection. Tab-Bat opens a muted tab in the background, goes through the pages one after another, takes each title and closes the tab at the end. This visits the websites with your logins, so the pages are in the browser’s history, and the tab is in its recently closed tabs once. Two experiments in Settings → Advanced → Labs change this. With “Get titles: several pages at once”, up to three pages open at the same time, each in a tab of its own, and each stays in the recently closed tabs. That list holds 25 tabs, so from 25 pages on your own are pushed out of it, and Tab-Bat asks first. With “Get titles: in a private window”, the pages open in a minimized private window and go neither into the history nor into the recently closed tabs. This works only where Tab-Bat is allowed in private windows, and a page that needs a login usually gives no title there. All private windows share one session, and the pages would see the logins of yours. No titles are fetched this way while you have a private window of your own open, and opening one ends it. A notice says so. A link that does something when it is opened, such as logging out or unsubscribing, does it then too. If a page leads to another address, has no title, shows only an error or a warning, or does not answer within 15 seconds, the tab keeps the title it has, and a notice says so. “Stop” ends it early, titles already fetched stay, and one undo takes back all of them. Undo also ends it while it runs. If you go to such a tab while it is open, it stays open as an ordinary tab, except in the private window. It needs an open browser window that is not private. Tabs in private windows and private lists, and addresses of files such as .zip, have no such entry.',
    ] as HelpPart[],
    /** Shown in Firefox only. */
    containerItem: [
      b('Containers'),
      ': a symbol (a box) marks a tab that is in a Firefox container, open or saved. It does not say which one. With “Open saved tabs in their Firefox container” in the settings, a saved tab opens in its container again, on this device only.',
    ] as HelpPart[],
    /** Firefox has a sidebar of the current window instead of the side panel, and no docking. */
    sidePanelItem: (firefox: boolean): HelpPart[] =>
      firefox
        ? [
            b('Sidebar'),
            ': ',
            kbd('Alt'),
            '+',
            kbd('Shift'),
            '+',
            kbd('S'),
            ' (or “In the sidebar” at the bottom of the quick list) opens or closes Tab-Bat in Firefox’s sidebar of the current window.',
          ]
        : [
            b('Side panel'),
            ': ',
            kbd('Alt'),
            '+',
            kbd('Shift'),
            '+',
            kbd('S'),
            ' (or “In the side panel” at the bottom of the quick list) shows Tab-Bat in the browser’s side panel, anywhere in the browser, starting at the current window. The same keys close it again. ',
            b('Docking'),
            ' (Settings → The Tab-Bat window → Docking) keeps the Tab-Bat window at the left edge of its screen, and browser windows next to it if you like.',
          ],
    profileItem: (firefox: boolean): HelpPart[] => [
      b('This profile'),
      `: with more than one browser profile, their Tab-Bat windows look alike. Under Settings → The Tab-Bat window → This profile, you can give this profile a name and a color and switch them on. If you switch them on without a name, Tab-Bat fills in the name of this device, if it has one. The name then goes into the title of the Tab-Bat window. A strip in the color with the name sits at the top of the Tab-Bat window and the ${firefox ? 'sidebar' : 'side panel'}. The first letter of the name in the color marks the toolbar icon and the icon of the Tab-Bat page. Name and color stay on this device and are not synced. Switched off, they are kept.`,
    ],
    placeholderItem:
      'Addresses that can run code or come from elsewhere (data:, blob:, javascript:, view-source:, pages of other extensions), and most of the browser’s own pages, do not open directly. Instead a placeholder page says why and offers “Open anyway”. In a private window there is no placeholder page: such a tab stays saved and does not open.',
    newsText:
      'After an update that brings something new, a line at the top of the tree says once what is new on this device. “More” lists it with links to the help, and × hides the line. Small fixes show nothing. “Show what is new” lists the news of every version at any time, as does Settings → What is new.',
    showActive: 'Show active tab',
    showActiveText:
      ' next to the search shows the active tab of the last used window and expands whatever hides it. With “Follow the active tab” in the ⋯ menu, or Shift+click (Shift+Enter) on the button, the tree keeps up with every tab switch. The button is then highlighted, and the same again switches it off.',
    omniboxItem: [
      b('From the address bar'),
      ': type ',
      kbd('tb'),
      ' and a space, then what you are looking for. The browser suggests matching tabs and windows. Picking one brings it to the front or opens it, and Enter without picking shows the matches here. Private windows and private lists are never suggested.',
    ] as HelpPart[],
    searchModes: 'Search',
    searchModesText:
      'While you search, the button next to the arrows switches between showing only the matches and showing them highlighted in the whole tree. Enter and Shift+Enter go from match to match. When you clear the search, the chosen entry stays in view.',
    stateFilter: 'Filter by state',
    stateFilterText:
      ' next to the search shows only open entries, only saved ones or only favorites. A window in that state shows with everything in it, folded as it is. Of other windows only the tabs in that state show, with the tabs and groups they are in. Favorite tab groups and sections show whole. The archive, read-only lists and other devices’ trees do not show while a filter is on. If you also type a search, it finds only what the filter leaves and always shows only its matches. Enter and Shift+Enter in the search field go from entry to entry of what the filter shows, also while the field is empty. Esc in the search, or its ✕, clears the search and the filter together. Following the active tab leaves the filter as it is and does not show a tab it hides. Showing an entry of the quick list in the tree (Shift+Enter or a right-click), or a jump by keys, clears the filter to show it. After a reload all entries show again.',
    openWindows: 'Previous / next open window',
    openWindowsText:
      ' jump to the open windows one after another and show each one’s active tab, even if it is far down below saved tabs.',
    collapseAll: 'Collapse or expand all',
    collapseAllText:
      ' folds or unfolds all windows or all sections at once, and Undo takes it back.',

    groupsHeading: 'Tab groups',
    groupsSync:
      'The browser’s tab groups appear in the tree as colored entries in the window. Tab-Bat keeps them in sync both ways: when you rename a group, change its color, collapse it or drag tabs in or out, that applies in the browser too.',
    groupsNew: [
      'To make a new group, select tabs, then choose “Group tabs” in the context menu. Ungrouping leaves the tabs in place. If you hold ',
      kbd('Shift'),
      ' while deleting, the tabs are deleted too.',
    ] as HelpPart[],
    groupsClosed:
      'Closed groups stay saved and come back with their name and color when their tabs are reopened.',

    notesHeading: 'Notes, separators and sections',
    notesItem: (click: string): HelpPart[] => [
      b('Notes'),
      ' record why something is open (“compare prices”). Insert one with ',
      kbd('N'),
      ' or from the context menu, right below the current entry. ',
      `${click} or `,
      kbd('F2'),
      ' edits it, ',
      kbd('Ctrl'),
      '+',
      kbd('Enter'),
      ' saves. Only Tab-Bat sees notes. A window with notes keeps them when you close it, and its other open tabs go to the archive. To keep the window whole, name it.',
    ],
    separatorsItem: [
      b('Separators'),
      ' (',
      kbd('Shift'),
      '+',
      kbd('N'),
      ') are lines with optional text, between tabs or between windows.',
    ] as HelpPart[],
    sectionsItem: [
      b('Sections'),
      ': a separator between windows starts a section that groups the windows up to the next separator. You can name it, give it a color and collapse it. Its context menu opens or closes all its windows, or sorts them once (“Sort windows ›”). New windows appear above the first section. Deleting a section only removes the section, and the windows stay.',
    ] as HelpPart[],
    sectionsMove: [
      'Dragging a section heading (or ',
      kbd('Alt'),
      '+arrow keys) moves the whole section with its windows. Holding ',
      kbd('Shift'),
      ' while dragging (or ',
      kbd('Alt'),
      '+',
      kbd('Shift'),
      '+arrow keys) moves only the heading, even into a window. The context menu moves it into the window below and back.',
    ] as HelpPart[],

    copyHeading: 'Copy and paste',
    copyText: [
      kbd('Ctrl'),
      '+',
      kbd('C'),
      ' copies the selected entries as Markdown: sections as headings, windows as subheadings, tabs as links, notes as text. You can paste this into note-taking apps and paste it back with ',
      kbd('Ctrl'),
      '+',
      kbd('V'),
      '. It goes below the current entry or, with a list’s head focused (the arrow keys stop there), at the end of that list. Plain lists of addresses can be pasted too, and tabs without a window get a new one. Favicons, pinning and colors are not copied.',
    ] as HelpPart[],
    copyStructure:
      '“Copy with structure” in the context menu copies the entries as one line of text that only Tab-Bat reads. When you paste it into Tab-Bat (here or on another device), the entries come back with windows, child tabs, notes, groups, colors and pinning. The text is not encrypted. Whoever has it sees the addresses.',

    tabByTabHeading: 'Tab by tab',
    tabByTabText:
      'Tab by tab is for windows full of tabs to work through. “Tab by tab ›” in the context menu of a window opens a random saved tab. It can also switch on that the next saved tab, or a random one, opens when you close the window’s last open tab in the browser or delete it in Tab-Bat. A tab opened beside it, by the page or by you, just closes. Pinned tabs stay where they are. When only pinned tabs are left, the window stays open and the next tab opens in it. A pinned tab is never the next or a random tab. “Open with the window” in the context menu of a tab does the same for a tab that is not pinned. It opens with the window at its own place, does not count as a tab you are reading, and stays saved when you close it. A window icon in its row shows the mark, and “Don’t open with the window” takes it off. The mark works only in windows whose tabs open one by one or tab by tab. A pinned tab can have it too. That tab opens with the window anyway, and the mark makes sure that it still does once you unpin it. With the mark, a pinned tab also stays saved when you close it. In order, after the last saved tab it goes on from the top, with the short note “Back to the top of the window”. When no saved tab is left, Tab-Bat says so. When the active tab closes, the window’s first open tab, the leftmost one, comes to the front (with “the next one”), or a random open tab (with “a random one”). This happens only while more than one other tab stays open, and a pinned tab never comes to the front. A mark at the window shows that it is on, and choosing the same entry again switches it off. When you close the last open tab, the browser closes the window with it, and a moment later Tab-Bat opens it again with the next tab. Until then, the window’s row and its head at the top of the list show “Opening the next tab …”, and the next tab’s row shows “Opens in a moment”. If the tree follows the active tab, that tab comes into view. “Close and delete, without opening the next” finishes a tab without opening another. To go on without finishing the tab, use the quick list at the toolbar icon. It names the next tab, and “Close and keep, open the next” keeps the current one as a saved tab, while “Open the next, leave this one open” opens the next beside it.',
    readingMarkItem: [
      b('Reading mark'),
      ': a window worked tab by tab has a reading mark. It shows which tab opens next: that tab’s row shows “Opens next”, in a narrow side panel only its icon. In order it is always shown, at random only on a tab you chose. The mark moves on by itself. A saved tab that opens on its own while no other tab of the window is open (pinned tabs and tabs that open with the window do not count) takes it: the next tab, or a saved tab you open yourself. Opening the whole window, or several of its tabs at once, leaves the mark where it is. A tab that opens beside an open one does not take it. With the experiment “Tab by tab: the reading mark follows the active tab” in Settings → Advanced → Labs, the tab you bring to the front takes it after a moment instead, unless it is pinned, opens with the window or is an empty new tab. Closing the window then keeps its open tabs saved in it, except empty new tabs, and leaves the mark on that tab. With only one tab open, closing the window still counts as done, and the next tab opens.',
    ] as HelpPart[],
    queueItem: [
      b('Queue'),
      ': a queue holds the saved tabs you want to read before the window goes on in order or at random. “Queue ›” in the context menu of a saved tab has “Open this tab next”, which puts it at the front, and “Add to queue”, which puts it at the end. Both also work on several selected tabs, which keep their order in the window. The first tab that waits shows “Opens next”, the others show their place as a number. The tab you are reading has no number and keeps its mark. When you finish it, the first of the queue opens. When the queue is empty, the window goes on in order or at random. In the menu of a tab in the queue, “Open next”, “Move up”, “Move down”, “Move to place …” and “Move to the end” change its place, and “Remove from queue” takes it out. A right-click on the number shows these entries at once. You can also drag saved tabs of the same window onto a number: they wait at that place, and their place in the tree stays. A tab you delete, pin, choose “Open with the window” for or move to another window or list leaves the queue, and the others move up. In a closed window, the tab you were reading comes first and the queue follows it. “Open this tab next” on another tab then takes its place. “Clear queue” in the context menu of the window empties the queue. A device with Tab-Bat 1.5 opens only the first tab of the queue and then goes on in order or at random.',
    ] as HelpPart[],
    markAndQueueItem: [
      b('Reading mark and queue'),
      ': “Open a random tab” looks at neither the mark nor the queue, but the tab it opens takes the mark when no other tab of the window is open (pinned tabs and tabs that open with the window do not count here either), also in place of a tab you chose. When the marked tab goes without a next one opening (you delete it, move it to another window or list, pin it or choose “Open with the window” for it), the mark goes on to the first tab of the queue. With an empty queue it goes to the following saved tab in order, and goes away at random. When the window ends while the tab you are reading is open (“Close and keep”, the browser closing, or the window’s close button with several tabs open), that tab stays saved with its mark and opens next time, on every device. Closing the window with only one open tab counts as done, and the next tab opens. To stop, use “Close and keep”. Switched off, the mark and the queue stay but do nothing. Switched on again while the window is open, the reading mark goes to the active tab. When two devices work through the same window at the same time, two of its tabs can end up with the mark. The one further up in the window then counts, until the mark moves on.',
    ] as HelpPart[],

    listsHeading: 'Lists and devices',
    listsText:
      'Tab-Bat can keep several lists of windows, for example Work and Home (Settings → Lists). Active lists show in the tree, each under its head. Read-only lists show at the bottom, and lists that are not loaded stay saved but out of the way. Backups and exports made on this device hold a list’s entries only once it has been active here. New windows the browser opens on its own go to the list with the dot. A window opened from a window of a list stays in that list. To move windows to another list, drag them onto its head (hold Ctrl to copy them), or use “Move ›” and “Copy into list ›” in their context menu. Tabs dragged onto a list head go into a new saved window at the end of that list. The context menu of a list head moves or copies all its windows at once (“Move all windows to ›”, “Copy all windows to ›”). Open windows stay open, and the archive stays with its list. Before you delete a list, you can keep its windows by moving or copying them to another list through this menu. “Sort windows ›” in the same menu puts the windows of the list in order once: by name (A to Z or Z to A), by tab count (most or fewest first) or by last used (latest or oldest first). Last used means when a window was last in front on this device. Windows without a name, and windows never in front here, come last in both directions. With “Favorites first, then named” switched on in this menu, every order brings the favorites to the top, then the windows with a name, and sorts within these groups. “Group only, keep the order” leaves the order in the groups as it is. Each section is sorted on its own, and its heading stays in place. A note moves with the window above it, and the archive stays as it is. After that the order stays as you leave it. Undo takes the sorting back, and windows that came since or were moved in another list keep their place. At a section heading, the context menu sorts only that section.',
    listsSettingsText:
      'In the settings each list has a name, its status and “More …” with rename, move up, archive size, private, hide or leave, and delete. When you leave a private list, Tab-Bat offers to take a copy along as a file, best sealed with a passphrase. To import it later, you need only that passphrase. With a storage location, each list also shows which devices seen from here have it active, and when and where it was last changed.',
    listsDeleteText:
      'Deleting a list deletes it on all devices. If another device may still use it, Tab-Bat says so and offers to hide it only here. A device that uses a list deleted elsewhere keeps it and asks whether to keep it, which brings it back everywhere, or to delete it there as well. Deleting or leaving a private list closes its open windows. Only private windows of a list set to open privately stay open, under “Private windows”, and are saved nowhere.',
    storageText:
      'A storage location (WebDAV, a Tab-Bat server or, in Chrome, a folder synced by your cloud) keeps your lists outside the browser and syncs them between your devices. By default they are encrypted with a key only your devices have. You set one up under Settings → Data and devices → Storage location. The icon in Tab-Bat’s toolbar shows when it last synced, a ring while it syncs, or a “!” when something went wrong. The settings say when an attempt failed and that Tab-Bat tries again. Tab-Bat’s icon in the browser’s toolbar shows the “!” too, so that you see it while the Tab-Bat window is closed. Pointing at it tells you what the sync icon in Tab-Bat says (each storage location with a problem, what failed and since when), or that a save failed. Under Settings → The Tab-Bat window, the icon can also show the number of open tabs. A list can be locked on this device: it was made private or given a new key on another device, and there is no key for it here. Such a list is not synced and shows the “!” too, until you enter its key under Settings → Lists or set it to “Not loaded” there. The key is found only in a storage location that holds the private list, so set up that storage location here too. Without the key, you can copy the windows of a list that is active here into another active list. Showing a list loads the icons of its entries from their websites, also for entries added on other devices. Those websites see that, and when, the list is viewed here. Saved tabs of private lists never load icons. They show only icons the browser already has (Chrome), or a neutral icon (Firefox). In Firefox, connecting WebDAV or a Tab-Bat server also asks for “browsing activity”. That means your tabs’ addresses and titles. They go only to your storage location, encrypted by default, and never to the developer. Without this permission nothing goes there. When you connect a storage location, Tab-Bat sees whether it is empty or already in use. If it is empty, this device makes the key and shows it for you to write down. If your other devices already use it, Tab-Bat asks for its key (or passphrase) right there, and this device then uses that key for its other storage locations too. If Tab-Bat finds encrypted files there but not the file that says which key they need, it writes nothing and offers to try again, for example when your cloud has copied the whole folder. So on a second device you enter the address and token (or choose the folder) first, then the key. A device that has the key shows it under Settings → Data and devices → Storage location → Key that encrypts the storage location → “Show key”. With a folder or WebDAV, one of your devices can instead confirm the new one with a comparison code. “Forget this storage location …” in its section, or “Forget all storage locations …” at the end of Data and devices, makes this device forget the storage location’s address, login or folder, its status and the access for it. Nothing in the storage location and none of your lists here is deleted. The key stays unless you remove it too.',
    devicesText:
      'Each browser profile that uses the storage location counts as a device. Settings → Data and devices → Other devices lists them with their active lists. Lists from your other devices arrive on this device as “Not loaded”, also when you set up a new device. Under Settings → Lists you choose which ones to load here. When lists arrive later, after the setup, a notice in the Tab-Bat window and a line in Settings → Lists say how many arrived, and their rows there say “New here”. Closing the notice, or choosing how such a list is loaded, ends the note for it. Read-only lists show at the bottom of the tree below the archive as “Other lists”, collapsed at first. From there you can open a tab or window, or copy it into your own list. Entries of a private list open only in a private window and are not copied. Settings can go along too (Settings → Data and devices → Also sync these settings). Some changes from another device are not taken over by themselves: those that drop a question, delete sooner or more, or keep the text of pages. A notice says so, and the settings show the change so that you can take it over or keep yours.',
    privateListsText:
      'A private list has a key of its own, and only devices with that key see it. Another device joins with an invitation code (TBL-…) or directly with the list’s key (TBK-…). With an invitation code, you confirm on both devices after both show the same comparison code. A private list can open its windows as private windows. A list can be made private, get a new key or be made public again only while it is loaded on this device (“Active” or “Read only”) and not locked here. A locked list opens again once its current key is entered. The storage location still sees that a private list exists, when it changes, how much it holds and which devices use it. Its name and entries stay sealed. Older backups keep a list made private as it was until they are replaced. “Make private and remove from older backups” takes it out of this device’s automatic backups at once. It takes it out of this device’s daily backups in the storage locations as soon as each one can be reached (Settings → Lists says what still waits). Your other devices do the same with their own backups when they next sync; a device without the list’s key does so only once its key is entered there. This cannot be undone. Backups of devices with an older Tab-Bat, files in the download folder and a Tab-Bat server’s own backups of its database stay as they are. Moving or copying entries out of a private list into another asks first, because there they are stored without its key. Tab-Bat also asks before pasting there what was copied out of a private list in the tree (not elsewhere), and before an undo or redo that would take entries out of one. In a selection of private and normal windows, only those that change their kind close and open again. One undo takes the whole move back.',

    safetyHeading: 'Safety net',
    undoText: [
      b('Undo'),
      ' (',
      kbd('Ctrl'),
      '+',
      kbd('Z'),
      ', or the Undo button in the toolbar) takes back almost every change in Tab-Bat: deleting, closing, moving, importing, even deleting everything. It leaves out “Move to new window” with open tabs and “Show side by side”. ',
      kbd('Ctrl'),
      '+',
      kbd('Y'),
      ' redoes it. The button beside them opens the history. The steps to undo are above the line “Now” and those to redo below it, each with how long ago it was. A click goes back (or forward) to that step and takes every step up to it at once. The last 30 steps each way are kept until the browser closes. “Clear history” at the bottom forgets the steps after a question. Private windows have a history of their own, with 30 steps each way. While you have an entry of a private window selected, Undo and Redo take back only what you did there, and both buttons show a small hat and glasses. Right after a change, they always mean that change. While there are private steps, the history has two tabs, “Normal” and “Private”. The private steps go when their window closes. They may go earlier while no Tab-Bat window is open: the browser then stops Tab-Bat in the background when it has nothing to do, and Tab-Bat stores private steps nowhere. If you move a tab between a private and a normal window, that step is under “Normal”.',
    ] as HelpPart[],
    backupsText:
      'Automatic backups in this browser (⋯ → Automatic backups) protect against a mistake, also against an update that goes wrong. One is made before every update of Tab-Bat (“before the update to …”). A backup into the download folder also survives a new browser. A backup in a storage location also survives the loss of the device: each storage location keeps a backup of every device a day, the last 14. ⋯ → Backup from a storage location lists them for every storage location (folder, WebDAV and Tab-Bat server) and device. “Add” brings the windows of one back, each into its list, and asks for the key of the storage location if this device does not have it. Windows of a list that is not active on this device are left out: set the list to “Active” first and wait until it is loaded. Settings → Data and devices → Where your backups are shows what you are protected against. After a crash, entries whose list lost its name and settings stay in the private list “Recovered list”. It is in no backup and is not synced until you make it public in Settings → Lists.',
    bookmarksText:
      '“Export as bookmarks” in the ⋯ menu writes a bookmark file that browsers, OneTab and Session Buddy can import. Windows, groups and sections become folders, and tabs become bookmarks. “Import …” reads such files too, and a folder with bookmarks becomes a saved window. Private lists are not exported, nor tabs whose address would run code.',

    importText:
      '“Import …” in the ⋯ menu reads Tab-Bat exports and backups (from Tab-Bat 0.48.12 on), and Tabs Outliner exports (made there with “Export to file”). The groups of Tabs Outliner become sections, and notes, separators and nesting come along. A Tab-Bat backup lists its windows under the list they come from. Each list has a checkbox that chooses or leaves all its windows. An encrypted private list shows as “Private list”, with its name and windows once its key has opened it. “Import …” also reads the daily backup a storage location keeps for each device, as a file. The file is in the storage location’s folder “backups”, one folder per device, but ⋯ → Backup from a storage location is easier. Pick the file, and Tab-Bat opens it with the key of the storage location, or asks for the key if this device does not have it. A backup too large for one file lies in several beside it (the same name with .part1-…, .part2-… and so on). Pick them together. OneTab’s list (“Import / Export URLs” there, or a group copied there) comes along too: paste its text into the tree, or save it as a text file and import that. OneTab’s export as a web page (HTML) works as well. Each group becomes a saved window, named like the group, with the titles of its tabs. Session Buddy’s export as JSON works too. Its collections become sections and their windows saved windows, and tabs from private windows stay out. Afterwards “Link open windows to saved ones” in the ⋯ menu links windows that are open to the saved entries that match them. It uses the same rule as at the browser’s start: at least half of the pages of the larger window are in common, and the match is clearly better than the next one. (A saved window also counts by the tabs alone that were open when it closed. Here a single page in common can be enough, at the start it takes at least two.) When in doubt, a window is not linked and stays as it is. A notice says how many were linked and how many had no clear match.',
    storedText: [
      b('Stored in this browser'),
      ' (on this device): your lists, the settings, the automatic backups, the access to your storage locations with their key and, only while “Also search the text of pages” is on, the text of pages. Removing Tab-Bat deletes all of it. A storage location gets your lists, one backup of each device a day and, if you choose, your settings, encrypted by default. Files you save (exports, settings files, the backup into the download folder) stay where you save them. Private windows are kept in memory only and reach none of these, unless you keep one in a list, let a private list open its windows privately, or add a single link or page from one after Tab-Bat asks. Nothing goes to the developer.',
    ] as HelpPart[],
    permissionsText: [
      b('Permissions'),
      ' held always, as Tab-Bat cannot work without them: tabs, tab groups, keeping its data in the browser (also beyond the usual limit) and alarms (a sync round every few minutes). In Chrome they also include display information (window positions), favicons, the side panel, the menu on links (“Add link to”) and, for the menu on links, reading the label of the link you used it on, in that one tab. In Firefox they also include menus (on links and on the tab strip). Everything else is asked for only in the click that needs it, also when you take over settings that need it from a settings file, a setup code or another device. Those are: access to the address of a WebDAV or Tab-Bat server when you connect it (in Firefox together with the consent to share “browsing activity”), access to all pages and to reading them when you switch on “Also search the text of pages”, downloads for the backup into the download folder, and in Firefox cookies for “Open saved tabs in their Firefox container” (Tab-Bat reads no cookies). When you switch a feature off, or remove its storage location, Tab-Bat gives its permission back.',
    ] as HelpPart[],
    privacyText:
      'The privacy policy says it in full, with what a storage location still sees and why Tab-Bat holds each permission:',
    privacyLink: 'Tab-Bat’s privacy policy',
    privacyUrl: 'https://tab-bat.com/en/privacy/',

    contents: 'Contents',
    searchLabel: 'Search the help',
    searchPlaceholder: 'Search the help (Ctrl+F)',
    noMatches: 'No matches',
    matchOf: (match: number, count: number) => `Match ${match} of ${count}`,
    helpSearchItem: [
      'In this help, ',
      kbd('Ctrl'),
      '+',
      kbd('F'),
      ' goes to the field at its top, which searches the help. Only the parts with a match stay, ',
      kbd('Enter'),
      ' goes to the next match (',
      kbd('Shift'),
      '+',
      kbd('Enter'),
      ' back), and ',
      kbd('Esc'),
      ' clears the field.',
    ] as HelpPart[],
    settingsSearchItem: [
      'In the settings, the field at the top left searches all pages for names, options and hints. The arrow keys move through the matches, ',
      kbd('Enter'),
      ' opens the setting on its page, and ',
      kbd('Esc'),
      ' clears the field.',
    ] as HelpPart[],
    searchHeading: 'Search',
    searchText: [
      kbd('Ctrl'),
      '+',
      kbd('F'),
      ' or ',
      kbd('/'),
      ' goes to the search. It finds tabs by title, address, note and window name, also in read-only lists.',
    ] as HelpPart[],
    searchWordsText:
      '“Search in your own words” (Settings → Search, on at first): filler words like “the tab where I read …” drop out, and small typos count in words of five letters or more. Not every word has to match, and the best matches come first, exact ones before those with a typo. When it is switched off, every word has to match as you typed it.',
    searchPageTextText:
      '“Also search the text of pages” (Settings → Search, off at first): Tab-Bat reads the web pages open when you switch it on, and then each page as it loads. It keeps on this device what they say about themselves (description, headings), or else their beginning. It never does this in private windows, and never for tabs of private lists. Only the pages open when you switch it on and those loaded since then are found, and pages are never fetched. It needs access to all pages and the permission to read them, which the browser asks for when you switch it on. When you switch it off, the text is deleted and the access given back.',

    quickListHeading: 'Quick list',
    quickListIconText:
      'With “Show the quick list at the toolbar icon” (Settings → The Tab-Bat window, on at first), the icon and the shortcut open it as a small window at the toolbar. There you can also name the current window, mark it as a favorite or choose its list. The X in a window symbol at the top right closes the window and keeps it. “This tab ›” is about the tab you are on: “Move to ›” moves it to another window or tab group and takes you there, “Add a copy to ›” adds its page there and leaves the tab open, and “Close and keep” closes it and keeps it in the tree. In a window worked tab by tab, “Delete without opening the next” finishes the tab, and two buttons above open the next tab: one closes and keeps this one, the other leaves it open. “Back” or Esc goes one step back. In a private window Tab-Bat asks before a tab or page goes into a normal one. It also asks when the target window already has the tab: you can then close this one and keep the one there. At its bottom, “Show in Tab-Bat” shows this tab in the Tab-Bat window or in the side panel (Firefox: sidebar). When it is switched off, the icon opens Tab-Bat, and the shortcut shows the quick list inside it.',

    privateHeading: 'Private windows',
    privateKeepText:
      'With “Offer to keep a private window when it closes” (Settings → Private windows), a notice offers to keep its addresses as a saved window. Otherwise a closed private window is gone. Nothing from a private window is saved, synced, backed up or searched by page text unless you take it into a list. A single link or page also goes into a list (a normal one, or a private one, where it is sealed with that list’s key) if you add it with “Tab-Bat: Add link to ›” or “Add a copy to ›” in the quick list and say yes when Tab-Bat asks. Then only its address and title go along. You can also move a tab out of a private window into a list, by dragging it, with “Move ›” or with “Move to ›” in the quick list. Tab-Bat asks first here too, unless you chose not to be asked again (the quick list always asks). The tab then closes in the private window, and its address opens again as a normal tab or stays saved in the list.',

    bugsHeading: 'Reporting bugs',
    bugsText:
      'If Tab-Bat behaves oddly, “Save diagnostic log …” in the ⋯ menu helps. The file contains the latest events with identifiers, but no page titles or addresses.',
    bugsReport:
      'Found a bug, or missing something? Report it on GitHub, with the diagnostic log if it helps:',
    bugsLink: 'Tab-Bat’s issues on GitHub',

    labsHeading: 'Labs',
    labsText:
      'Settings → Advanced → Labs has experiments: new ways of doing something, switched on or off on this device only. Each says what it changes, and one that starts switched on says so. An experiment may change or go away in a later version, and one that proves itself becomes a normal part of Tab-Bat. If something behaves oddly while one is on, switch it off and say so in a bug report.',
    labsTitlesText:
      'Two experiments are for “Get missing titles” and “Get titles again” (see Missing titles): “Get titles: several pages at once” and “Get titles: in a private window”.',
    labsMarkText:
      'One experiment is for windows worked tab by tab (see Reading mark): “Tab by tab: the reading mark follows the active tab”.',

    shortcutsHeading: 'Keyboard shortcuts',
    settings: 'Settings …',
  },
  de: {
    button: 'Hilfe',
    title: 'So funktioniert Tab-Bat',
    click: 'Klick',
    doubleClick: 'Doppelklick',

    statesHeading: 'Offen, gespeichert, archiviert',
    open: 'Offen',
    openText:
      'Tab oder Fenster ist im Browser geöffnet. Offene Fenster sind leicht farbig hinterlegt, offene Tabs haben farbige Symbole.',
    saved: 'Gespeichert',
    savedText: (click: string) =>
      `Im Browser geschlossen, aber in der Liste behalten, mit grauer Schrift und grauem Symbol. ${click} öffnet es wieder an seinem Platz.`,
    archive: 'Archiv',
    archiveText:
      'Schließt du ein Fenster ohne Namen im Browser, kommt es ins Archiv am Ende des Baums, auf grauem Grund (außer du hast das Archiv abgeschaltet). Benannte Fenster bleiben oben. „In der Liste behalten“ im Kontextmenü eines Fensters ohne Namen, offen oder gespeichert, lässt es ebenfalls oben bleiben, auch für mehrere ausgewählte. Es bleibt dann mit allen Tabs in der Liste, wenn du es schließt, auch auf deinen anderen Geräten. Eine kleine Markierung in seiner Zeile zeigt das, und die Schnellwahl zeigt es bei den benannten Fenstern. „Nicht mehr in der Liste behalten“ schaltet es wieder ab. Ein leeres behaltenes Fenster verschwindet beim Schließen, ein leeres benanntes bleibt. Ein Fenster, das nur neue Tabs oder leere Seiten zeigt, kommt nicht ins Archiv, außer es enthält eine Tabgruppe oder wird Tab für Tab abgearbeitet. Es verschwindet, und Rückgängig holt es zurück. Wie viele geschlossene Fenster eine Liste behält, stellst du je Liste ein, unter Einstellungen → Listen → Mehr …. Mit „Ins Archiv verschieben“ im Kontextmenü eines Fensters, offen oder gespeichert, legst du es selbst dort ab, auch mehrere ausgewählte. Name und Markierungen behält es dort, „In der Liste behalten“ aber nicht, und ein offenes Fenster schließt sich, alle Tabs gespeichert. Ist das Archiv voll, fällt sein ältestes Fenster weg. Du kannst Fenster auch auf das Archiv oder seine Überschrift ziehen, sie kommen dann nach oben. „In die Liste zurückholen“ holt ein Fenster wieder heraus, ohne es zu öffnen, über das Symbol in seiner Zeile oder im Kontextmenü. Ziehst du es heraus, landet es dort, wo du es ablegst. Ein zurückgeholtes Fenster bleibt wie mit „In der Liste behalten“ in der Liste, auch wenn du es später schließt. Das Archiv löscht nie ein Fenster, das du benannt, als Favorit markiert oder auf „Nur einzeln öffnen“ gestellt hast oder das eine Notiz, eine Tabgruppe mit Favoritenmarke oder einen Tab mit Notiz oder Favoritenmarke enthält. Dasselbe gilt für ein Fenster, das du Tab für Tab abarbeitest und in dem ein Tab mit „Mit dem Fenster öffnen“ ist. Ein Fenster, das du aus dem Archiv öffnest, zeigt „Aus dem Archiv“ und einen gestrichelten Rahmen. Schließt du es, geht es mit allen Tabs zurück oben ins Archiv, auch mit denen, die du geöffnet hast. Zu einem normalen Fenster wird es, wenn du ihm einen Namen oder eine Favoritenmarke gibst, die es nicht hatte, einen Tab hinzufügst oder entfernst, eine Notiz hinzufügst, es auf „Nur einzeln öffnen“ stellst, mit „Beim Start öffnen“ markierst, Tab für Tab durchgehst oder verschiebst. „In der Liste behalten“ (im Kontextmenü oder per Klick auf die Markierung) behält es dauerhaft. Es bleibt dann mit allen Tabs in der Liste, sooft du es schließt, wie ein benanntes Fenster, auch auf deinen anderen Geräten. „Schließen und behalten“ beim Fenster oder bei einem seiner Tabs behält es dieses eine Mal ganz. Danach ist es ein gespeichertes Fenster wie jedes andere. Gleich nachdem du ein Fenster im Browser geschlossen hast, sagt eine Markierung mit gestricheltem Rahmen einen Moment lang, was aus ihm wird.',
    cleanup: 'Aufräumen',
    cleanupText:
      '„Aufräumen …“ im Menü ⋯ listet gespeicherte Tabs, die du lange nicht benutzt hast, und du löschst oder behältst sie. Tab-Bat schlägt das Aufräumen auch ab und zu vor (siehe Einstellungen). Einträge mit Notiz oder Favoritenmarke und Tabs mit „Mit dem Fenster öffnen“ bleiben immer.',
    cleanupDuplicatesText:
      '„Doppelte Tabs …“ im Menü ⋯ findet dieselbe Adresse mehrfach in einer Liste. Für ein einzelnes Fenster wählst du per Rechtsklick darauf „Doppelte Tabs finden …“, mehrere ausgewählte Fenster werden zusammen verglichen. „Auch mit anderen Fenstern vergleichen“ nimmt die Kopien im Rest der Liste dazu. Was nach # kommt, zählt nie. Was nach ? kommt, zählt, außer du nimmst oben den Haken aus dem Kästchen. Private Fenster bleiben außen vor. Von jeder Adresse bleibt ein Tab („Keinen behalten“ löscht alle). Vorrang hat ein Tab in einem Fenster, das bleibt (gespeichert, benannt oder Favorit), danach offen vor gespeichert und mit Notiz oder Favorit vor ohne.',
    cleanupShowText:
      'Der Knopf „Im Baum zeigen“ neben einem Eintrag zeigt ihn im Baum, mit allem, was ihn umgibt. „Zurück zum Aufräumen“ unten bringt die Liste wieder, mit deiner Auswahl.',
    head: 'Die Zahlen oben',
    headText:
      'Oben in Tab-Bat heißt „4/25“ neben dem Fenster-Symbol, dass 4 von 25 Fenstern offen sind, und „23/4.233“ neben dem Tab-Symbol, dass 23 von 4.233 Tabs offen sind. Die offene Zahl ist fett. Gezählt werden alle Listen im Baum und die privaten Fenster, die Tab-Bat zeigt. Fenster im Archiv, lesende Listen und die Bäume anderer Geräte zählen nicht mit. Eine Suche, ein Filter oder zugeklappte Listen und Abschnitte ändern die Zahlen nicht. Zeigst du auf die Zahlen, steht dasselbe in Worten da, dazu die Version von Tab-Bat.',

    controlsHeading: 'Bedienung',
    clickItem: (click: string): HelpPart[] => [
      b(click),
      ' auf einen Eintrag öffnet ihn oder holt ihn nach vorn. Bei einem Fenster, von dem nur einige Tabs offen sind, öffnet er je nach Einstellung auch die übrigen Tabs.',
    ],
    selectItem: (double: boolean): HelpPart[] => [
      b('Auswählen'),
      `: ${double ? 'Klick' : 'Strg+Klick'} wählt einen Eintrag aus, `,
      kbd('Strg'),
      '+Klick weitere, ',
      kbd('Umschalt'),
      '+Klick einen Bereich. Oder du ziehst einen Rahmen auf freier Fläche auf. ',
      kbd('Strg'),
      '+',
      kbd('A'),
      ' wählt das ganze Fenster aus. Drückst du es noch einmal, wählt es seine Liste aus, dann alle Listen, die nicht privat sind, dann auch die privaten Listen, dann auch die privaten Fenster, dann alles mit dem Archiv (auf dem Kopf einer Liste zuerst diese Liste). Was privat ist, kommt zuletzt, damit ein Verschieben oder Entf gleich danach es nicht unversehens mitnimmt. Verschiebst oder kopierst du es aus einer privaten Liste hinaus, fragt Tab-Bat weiterhin vorher. Es zählt nur, was zu sehen ist, keine zugeklappte Liste und nicht das geschlossene Archiv. Ziehen, Kontextmenü und Tasten wirken dann auf alle ausgewählten Einträge.',
    ],
    rightClickItem: [b('Rechtsklick'), ': Kontextmenü mit allen Aktionen.'],
    dragItem: [
      b('Ziehen'),
      ': Tabs und Fenster umsortieren. Ziehst du einen Tab auf die Mitte eines Tabs, wird er zum Unter-Tab. Ziehst du ein Fenster auf die Mitte eines Fensters, führt Tab-Bat beide zusammen. Auch Links aus einer Webseite, der Adressleiste oder einem anderen Programm kannst du hineinziehen. Sie werden an der Marke zu Tabs, offen in einem offenen Fenster, sonst gespeichert für später. Einträge von Tab-Bat lassen sich nur innerhalb einer Ansicht ziehen, zum Beispiel nicht aus dem Tab-Bat-Fenster in die Seitenleiste.',
    ],
    dragAidsItem: [
      b('Beim Ziehen'),
      ': Neben dem Zeiger steht, wo die Einträge landen, und Screenreader lesen es vor. Am Zeiger hängt ein kleines Schild mit Symbol und Titel, bei mehreren Einträgen ihre Anzahl. „Nach“ einer Zeile und „vor“ der nächsten sind eine Stelle, markiert durch eine Linie in der Lücke. Unter dem letzten Eintrag in einem aufgeklappten Eintrag setzt der Zeiger weiter links die Einträge eine oder mehrere Ebenen höher, und die Linie beginnt auf dieser Ebene. Die Stelle wechselt erst etwa 4 Pixel hinter einer Grenze. Stellen, die nichts aufnehmen, sind ausgegraut, und über ihnen steht am Zeiger, warum. Ein zugeklapptes Fenster oder ein zugeklappter Eintrag öffnet sich, wenn der Zeiger 0,7 Sekunden darauf ruht. Nahe am oberen oder unteren Rand scrollt die Liste gleichmäßig. Unter Einstellungen → Darstellung kannst du dir dort, wo sie landen würden, eine Vorschau der Einträge oder einen Platzhalter zeigen lassen, dazu das Fenster oder den Eintrag, in dem sie landen.',
    ],
    closeText: ' schließt im Browser, der Eintrag bleibt gespeichert.',
    closeOthersText:
      '„Andere Tabs schließen und behalten“ (Rechtsklick auf einen Tab) schließt alle anderen offenen Tabs seines Fensters, auch angeheftete und die in Tabgruppen. Die ausgewählten Tabs bleiben offen. Die geschlossenen Tabs bleiben an ihrem Platz gespeichert. Ein angehefteter ist wieder angeheftet, wenn du ihn öffnest, und Rückgängig öffnet sie alle wieder.',
    delete: 'Löschen',
    deleteText: [
      ' löscht aus der Liste, offene Einträge werden dabei auch im Browser geschlossen. Unter-Tabs rücken hoch. Mit ',
      kbd('Umschalt'),
      ' werden sie mitgelöscht.',
    ],
    rename: 'Umbenennen',
    renameText: ' benennt ein Fenster. Benannte Fenster bleiben beim Schließen in der Liste.',
    favorite: 'Favorit',
    favoriteText: [
      ' (oder ',
      kbd('F'),
      ') markiert ein Fenster, einen Tab, eine Tabgruppe oder einen Abschnitt als Favorit. Ein Fenster als Favorit oder eines mit einer Tabgruppe als Favorit bleibt beim Schließen in der Liste, wie ein benanntes Fenster. Alle Favoriten erscheinen in der Schnellwahl.',
    ],
    privateText:
      'Private Fenster stehen unter einem eigenen Kopf „Private Fenster“, wenn der Browser Tab-Bat dort erlaubt. Sie können alles, was eine Liste kann, werden aber nie gespeichert. Mit einem Rechtsklick auf den Kopf übernimmst du alle in eine Liste oder schließt alle, mit Strg+Ziehen kopierst du eines in eine Liste. Eine private Liste kann ihre Fenster privat öffnen (Einstellungen → Listen). Öffnet dein Browser jedes Fenster als privates Fenster, öffnet sich auch ein gespeichertes Fenster so. Sein Eintrag bleibt gespeichert, und was du im privaten Fenster machst, speichert Tab-Bat nicht.',
    lock: 'Einzeln öffnen',
    lockText:
      ' ein Fenster mit „Nur einzeln öffnen“ (Rechtsklick) öffnet sich nie als Ganzes. Das ist für Fenster mit sehr vielen Tabs gedacht. Wo immer du es öffnest (zum Beispiel per Klick, Enter, Schnellwahl, Adressleiste, sein Kontextmenü, „Privat öffnen“ oder aus einer lesenden Liste), gehen seine angehefteten Tabs auf und die Tabs, für die du „Mit dem Fenster öffnen“ gewählt hast (Rechtsklick auf einen Tab). Wird es Tab für Tab abgearbeitet, geht auch sein nächster Tab auf. Gibt es nichts davon, geht nichts auf. Ist es schon offen, kommt es nur nach vorn. Machst du sein Schließen rückgängig oder verschiebst du es zwischen privaten und normalen Fenstern, kommt es mit den Tabs zurück, die offen waren. Seine Tabs öffnen sich weiter einzeln oder als Auswahl, eine gespeicherte Tabgruppe darin als ganze Gruppe. Bevor mehr Tabs auf einmal aufgehen als in den Einstellungen festgelegt, fragt Tab-Bat nach.',
    openAtStart: 'Beim Start öffnen',
    openAtStartText:
      ' ein Fenster oder Abschnitt mit „Beim Start öffnen“ (Rechtsklick, „Nicht mehr beim Start öffnen“ nimmt die Markierung weg) öffnet sich beim Start des Browsers. Ein Fenster, das der Browser selbst wiederherstellt, öffnet sich nicht doppelt. Ein markiertes Fenster bleibt, wie jedes Fenster eines markierten Abschnitts, in der Liste, wenn du es schließt, damit es sich auch beim nächsten Start öffnet. Ein Fenster mit „Nur einzeln öffnen“ öffnet sich beim Start so, wie wenn du es öffnest, mit seinen angehefteten Tabs, seinen Tabs mit „Mit dem Fenster öffnen“ und Tab für Tab mit seinem nächsten Tab. Gibt es nichts davon, bleibt es zu. In den Einstellungen (Das Tab-Bat-Fenster) schließt „Das leere Startfenster des Browsers schließen“ das Fenster, mit dem der Browser startet, wenn darin nur ein neuer Tab ist. Das geschieht, sobald das Tab-Bat-Fenster oder ein markiertes Fenster offen ist, und nur in den ersten Sekunden, denn danach nutzt du seinen neuen Tab vielleicht schon. Solange andere Fenster offen sind, schließt sich nichts, auch keine Startseite, die du in den Einstellungen des Browsers gewählt hast. Beides gilt nur beim Start des Browsers, nicht wenn Tab-Bat bei laufendem Browser wieder eingeschaltet oder aktualisiert wird.',
    quickList: 'Schnellwahl',
    quickListText:
      ' in der Werkzeugleiste (oder Alt+Umschalt+F überall im Browser) listet die Favoriten, die offenen und die geschlossenen Fenster, die benannt oder in der Liste behalten sind. Enter wechselt zum Fenster, Umschalt+Enter oder ein Rechtsklick zeigt es im Baum. Ein Klick wirkt wie im Baum: Im Doppelklick-Modus zeigt er das Fenster, ein Doppelklick wechselt hin. Zeichen zeigen Fenster mit „Nur einzeln öffnen“ und solche, die Tab für Tab laufen. Der Tooltip eines geschlossenen Einzeln-Fensters sagt, was ein Klick öffnet.',
    buttonsHint: 'Die Knöpfe erscheinen, wenn die Maus über einem Eintrag steht.',
    closeAllText:
      '„Alle Fenster schließen und behalten“ im Menü ⋯ schließt alle Fenster im Browser, und sie bleiben gespeichert. Fenster unter „Private Fenster“ schließen auch, von ihnen bleibt nichts. „Alle Fenster schließen, behalten und beenden“ ganz am Ende des Menüs macht dasselbe und beendet danach den Browser.',
    moveItem: [
      b('Verschieben ohne Ziehen'),
      ': ',
      kbd('Strg'),
      '+',
      kbd('X'),
      ' oder Verschieben › Per Klick im Kontextmenü nimmt die ausgewählten Einträge auf. Ein Klick (oder ',
      kbd('Enter'),
      ' oder ',
      kbd('Strg'),
      '+',
      kbd('V'),
      ' auf der gewählten Zeile) setzt sie neben eine Zeile. Auf dem Kopf einer Liste kommen sie ans Ende dieser Liste, auch einer leeren, und Tabs kommen dort in ein neues gespeichertes Fenster. ',
      kbd('Esc'),
      ' bricht ab. Offene Tabs, die in ein geschlossenes Fenster kommen, öffnen das Fenster nur mit diesen Tabs. Unter Einstellungen → Neue und verschobene Tabs kannst du stattdessen alle seine Tabs öffnen oder die verschobenen schließen lassen. Für Tabs und Tabgruppen zeigt „Verschieben ›“ auch die Ziele von „Link hinzufügen zu“: die zuletzt benutzten Fenster und Gruppen, die Favoriten, die Fenster mit „Nur einzeln öffnen“, „Offene Fenster ›“ und „Ziel suchen …“. Ein Klick dort verschiebt sie sofort ans Ende dieses Fensters oder dieser Gruppe, so als hättest du sie dorthin gezogen. War ein Tab schon in dem Fenster, in das er kommt, sagt das ein Hinweis und bietet an, nur den älteren zu behalten. Unter Einstellungen → Neue und verschobene Tabs kannst du das ausschalten.',
    ],
    addLinkItem: [
      b('Link hinzufügen zu'),
      ': Rechtsklick auf einen Link in einer Seite, dann „Tab-Bat: Link hinzufügen zu ›“ und ein Ziel wählen. Zur Wahl stehen ein zuletzt benutztes Fenster oder eine Tabgruppe, ein Favorit, ein Fenster mit „Nur einzeln öffnen“, ein offenes Fenster oder „Ziel suchen …“, um alle zu durchsuchen. In einem hier offenen Fenster öffnet sich der Link im Hintergrund, außer das Fenster öffnet Tabs nur einzeln. Jedes andere Ziel bekommt ihn als gespeicherten Tab an seinem Ende. Ein Link aus einem privaten Fenster kommt erst nach einer Nachfrage von Tab-Bat in eine normale Liste. Es fragt auch, wenn der Link schon im Zielfenster ist. In Firefox öffnet sich der Link in der Tab-Umgebung, in der die meisten Tabs des Ziels sind. Unter Einstellungen → Neue und verschobene Tabs kannst du diesen Menüeintrag ausschalten. Für die Seite, auf der du gerade bist, nimm „Dieser Tab ›“ in der Schnellwahl am Symbol in der Symbolleiste. Es gibt sie dort, solange „Schnellwahl am Symbol in der Symbolleiste zeigen“ (Einstellungen → Das Tab-Bat-Fenster) an ist.',
    ] as HelpPart[],
    lastOpenItem: [
      b('Zuletzt offene Tabs öffnen'),
      ': Bei einem gespeicherten Fenster öffnet das Kontextmenü (oder ',
      kbd('Alt'),
      '+',
      kbd('Enter'),
      ' oder ',
      kbd('Alt'),
      '+Doppelklick) nur die Tabs, die beim Schließen offen waren, nicht alle.',
    ],
    splitItem: [
      b('Nebeneinander'),
      ' (nur Chrome): Wähle zwei Tabs aus, dann zeigt „Nebeneinander zeigen“ im Kontextmenü sie in der geteilten Ansicht von Chrome. Im Baum verbindet ein Rahmen die beiden. „Nicht mehr nebeneinander“ beendet es.',
    ],
    soundItem: [
      b('Angeheftet und Ton'),
      ': Eine Nadel zeigt einen Tab, der im Browser angeheftet ist, und er öffnet sich auch wieder angeheftet. „Tab anheften“ und „Tab lösen“ im Kontextmenü schalten um. Ein Lautsprecher zeigt einen offenen Tab, der Ton abspielt, durchgestrichen, wenn er stummgeschaltet ist. Ein Klick darauf oder „Tab stummschalten“ im Kontextmenü schaltet um.',
    ],
    unloadItem: [
      b('Entladene Tabs'),
      ': Ein Mond zeigt einen offenen Tab, der entladen ist. Er bleibt mit seinem Titel in der Tableiste des Browsers, braucht aber kaum Arbeitsspeicher, und seine Seite lädt, wenn du zu ihm gehst. „Tab entladen“, „Tabs entladen“ (eines Fensters, einer Tabgruppe oder einer Auswahl) und „Andere Tabs entladen“ im Kontextmenü entladen Tabs. Der aktive Tab bleibt geladen, und Tabs, die Ton abspielen, bleiben es auch, außer du entlädst so einen Tab allein. Angeheftete Tabs werden auch entladen. Was in eine Seite getippt und nicht abgeschickt wurde, kann verloren gehen. „Öffnen ohne zu laden“ öffnet ein gespeichertes Fenster, in dem nur der aktive Tab lädt. Angeheftete Tabs, neue Tabs und Adressen, die nicht im Web liegen, laden auch. In einem offenen Fenster öffnet es einen gespeicherten Tab oder eine gespeicherte Tabgruppe hinter dem aktiven Tab. Unter Einstellungen → Klicken und Öffnen → „Wenn sich ein gespeichertes Fenster öffnet“ kannst du das zum Standard für Fenster machen, und das Menü zeigt dann „Öffnen und alle Tabs laden“. Tabs mit „Mit dem Fenster öffnen“ laden dann auch, in Fenstern, deren Tabs sich nur einzeln oder Tab für Tab öffnen. „Auch Tabs mit ‚Mit dem Fenster öffnen‘ laden“ unter dieser Einstellung schaltet das aus. Bei „Alle Tabs laden“ gibt es im Menü stattdessen „Öffnen ohne zu laden“, und damit bleiben auch die markierten Tabs entladen. Ein Fenster mit „Nur einzeln öffnen“ hat keinen der beiden Einträge. In Chrome zeigt so ein Tab in der Tableiste des Browsers seine Adresse, bis er lädt. In Tab-Bat behält er Titel und Symbol.',
    ],
    titlesItem: [
      b('Fehlende Titel'),
      ': Ein gespeicherter Tab, dessen Seite nie geladen hat, zeigt nur seine Adresse. „Fehlende Titel holen“ im Kontextmenü eines Fensters, einer Tabgruppe oder einer Auswahl holt die Titel solcher Tabs, „Titel neu holen“ den eines einzelnen gespeicherten Tabs oder die der gespeicherten Tabs einer Auswahl. Tab-Bat öffnet einen stummgeschalteten Tab im Hintergrund, geht darin die Seiten nacheinander durch, übernimmt jeden Titel und schließt den Tab am Ende. Dabei werden die Websites mit deinen Anmeldungen besucht, die Seiten stehen also in der Chronik des Browsers, und der Tab steht einmal unter den zuletzt geschlossenen Tabs. Zwei Experimente unter Einstellungen → Erweitert → Labor ändern das. Mit „Titel holen: mehrere Seiten gleichzeitig“ öffnen sich bis zu drei Seiten zugleich, jede in einem eigenen Tab, und jede bleibt unter den zuletzt geschlossenen Tabs. In diese Liste passen 25 Tabs, ab 25 Seiten werden deine eigenen also daraus verdrängt, und Tab-Bat fragt vorher. Mit „Titel holen: in einem privaten Fenster“ öffnen sich die Seiten in einem minimierten privaten Fenster und kommen weder in die Chronik noch unter die zuletzt geschlossenen Tabs. Das geht nur, wenn Tab-Bat in privaten Fenstern erlaubt ist, und eine Seite, die eine Anmeldung braucht, liefert dort meist keinen Titel. Alle privaten Fenster teilen sich eine Sitzung, die Seiten würden also die Anmeldungen in deinen sehen. Solange du ein eigenes privates Fenster offen hast, werden so keine Titel geholt, und öffnest du eines, endet das Holen. Ein Hinweis sagt es. Ein Link, der beim Öffnen etwas auslöst, etwa eine Abmeldung oder das Abbestellen eines Newsletters, tut das auch dann. Führt eine Seite auf eine andere Adresse, hat sie keinen Titel, zeigt sie nur einen Fehler oder eine Warnung oder antwortet sie nicht innerhalb von 15 Sekunden, behält der Tab seinen Titel, und ein Hinweis sagt es. „Abbrechen“ beendet es vorher, schon geholte Titel bleiben, und einmal Rückgängig nimmt alle zurück. Rückgängig beendet es auch, während es läuft. Gehst du zu so einem Tab, während er offen ist, bleibt er als normaler Tab offen, außer im privaten Fenster. Es muss ein Browserfenster offen sein, das nicht privat ist. Tabs in privaten Fenstern und privaten Listen und Adressen von Dateien wie .zip haben keinen solchen Eintrag.',
    ],
    containerItem: [
      b('Tab-Umgebungen'),
      ': Ein Symbol (ein Kästchen) zeigt einen Tab, der in einer Tab-Umgebung von Firefox ist, offen oder gespeichert. In welcher, zeigt es nicht. Mit „Gespeicherte Tabs in ihrer Tab-Umgebung öffnen“ in den Einstellungen öffnet sich ein gespeicherter Tab wieder in seiner Tab-Umgebung, nur auf diesem Gerät.',
    ],
    sidePanelItem: (firefox: boolean): HelpPart[] =>
      firefox
        ? [
            b('Seitenleiste'),
            ': ',
            kbd('Alt'),
            '+',
            kbd('Umschalt'),
            '+',
            kbd('S'),
            ' (oder „In der Seitenleiste“ ganz unten in der Schnellwahl) öffnet oder schließt Tab-Bat in der Seitenleiste von Firefox, beim aktuellen Fenster.',
          ]
        : [
            b('Seitenleiste'),
            ': ',
            kbd('Alt'),
            '+',
            kbd('Umschalt'),
            '+',
            kbd('S'),
            ' (oder „In der Seitenleiste“ ganz unten in der Schnellwahl) zeigt Tab-Bat in der Seitenleiste des Browsers, überall im Browser, beim aktuellen Fenster. Dieselben Tasten schließen sie wieder. ',
            b('Andocken'),
            ' (Einstellungen → Das Tab-Bat-Fenster → Andocken) hält das Tab-Bat-Fenster am linken Rand seines Bildschirms, auf Wunsch die Browserfenster daneben.',
          ],
    profileItem: (firefox: boolean): HelpPart[] => [
      b('Dieses Profil'),
      `: Mit mehreren Browser-Profilen sehen ihre Tab-Bat-Fenster gleich aus. Unter Einstellungen → Das Tab-Bat-Fenster → Dieses Profil kannst du diesem Profil einen Namen und eine Farbe geben und sie einschalten. Schaltest du sie ohne Namen ein, trägt Tab-Bat den Namen dieses Geräts ein, falls es einen hat. Der Name steht dann im Titel des Tab-Bat-Fensters. Ein Streifen in der Farbe mit dem Namen steht oben im Tab-Bat-Fenster und in der ${firefox ? 'Seitenleiste von Firefox' : 'Seitenleiste'}. Der erste Buchstabe des Namens in der Farbe markiert das Symbol in der Symbolleiste und das Symbol der Tab-Bat-Seite. Name und Farbe bleiben auf diesem Gerät und werden nicht abgeglichen. Schaltest du es aus, bleiben sie erhalten.`,
    ],
    placeholderItem:
      'Adressen, die Code ausführen können oder von anderswo stammen (data:, blob:, javascript:, view-source:, Seiten anderer Erweiterungen), und die meisten eigenen Seiten des Browsers öffnen sich nicht direkt. Stattdessen sagt eine Platzhalterseite, warum, und bietet „Trotzdem öffnen“ an. In einem privaten Fenster gibt es keine Platzhalterseite: Dort bleibt ein solcher Tab gespeichert und öffnet sich nicht.',
    newsText:
      'Nach einem Update, das Neues bringt, sagt eine Zeile oben im Baum einmal auf diesem Gerät, was neu ist. „Mehr“ listet es mit Links in die Hilfe, × blendet die Zeile aus. Kleine Korrekturen zeigen nichts. „Zeigen, was neu ist“ listet jederzeit die Neuigkeiten aller Versionen, genau wie Einstellungen → Neuigkeiten.',
    showActive: 'Aktiven Tab zeigen',
    showActiveText:
      ' neben der Suche zeigt den aktiven Tab des zuletzt benutzten Fensters und klappt dafür auf, was ihn verdeckt. Mit „Dem aktiven Tab folgen“ im Menü ⋯ oder Umschalt+Klick (Umschalt+Enter) auf den Knopf läuft der Baum bei jedem Tab-Wechsel mit. Der Knopf ist dann hervorgehoben, und dasselbe noch einmal schaltet es aus.',
    omniboxItem: [
      b('Aus der Adressleiste'),
      ': Tippe ',
      kbd('tb'),
      ' und ein Leerzeichen, dann das Gesuchte. Der Browser schlägt passende Tabs und Fenster vor. Wählst du einen Vorschlag, kommt er nach vorn oder öffnet sich, und Enter ohne Auswahl zeigt die Treffer hier. Private Fenster und private Listen werden nie vorgeschlagen.',
    ],
    searchModes: 'Suche',
    searchModesText:
      'Während du suchst, schaltet der Knopf neben den Pfeilen zwischen zwei Ansichten um: nur die Treffer oder die Treffer hervorgehoben im ganzen Baum. Enter und Umschalt+Enter gehen von Treffer zu Treffer. Leerst du die Suche, bleibt der gewählte Eintrag im Bild.',
    stateFilter: 'Nach Zustand filtern',
    stateFilterText:
      ' neben der Suche zeigt nur offene Einträge, nur gespeicherte oder nur Favoriten. Ein Fenster in diesem Zustand erscheint mit allem, was darin ist, so zugeklappt, wie es ist. Von anderen Fenstern erscheinen nur die Tabs in diesem Zustand, mit den Tabs und Gruppen, in denen sie stecken. Tabgruppen und Abschnitte, die Favoriten sind, erscheinen ganz. Das Archiv, lesende Listen und die Bäume anderer Geräte bleiben ausgeblendet, solange ein Filter an ist. Suchst du zusätzlich, findet die Suche nur, was der Filter übrig lässt, und zeigt immer nur die Treffer. Enter und Umschalt+Enter im Suchfeld gehen von Eintrag zu Eintrag durch das, was der Filter zeigt, auch bei leerem Feld. Esc in der Suche oder ihr ✕ leert Suche und Filter zusammen. Folgt der Baum dem aktiven Tab, bleibt der Filter, wie er ist. Einen Tab, den der Filter ausblendet, zeigt der Baum dann nicht. Zeigst du einen Eintrag der Schnellwahl im Baum (Umschalt+Enter oder ein Rechtsklick) oder springst du mit den Tasten, wird der Filter geleert, um den Eintrag zu zeigen. Lädst du neu, sind wieder alle Einträge zu sehen.',
    openWindows: 'Voriges / nächstes offenes Fenster',
    openWindowsText:
      ' springen der Reihe nach zu den offenen Fenstern und zeigen jeweils deren aktiven Tab, auch wenn er weit unten unter gespeicherten Tabs liegt.',
    collapseAll: 'Alles auf- oder zuklappen',
    collapseAllText:
      ' klappt alle Fenster oder alle Abschnitte auf einmal zu oder auf, und Rückgängig nimmt es zurück.',

    groupsHeading: 'Tabgruppen',
    groupsSync:
      'Die Tabgruppen des Browsers erscheinen im Baum als farbige Einträge im Fenster. Tab-Bat hält sie in beide Richtungen gleich: Benennst du eine Gruppe um, änderst ihre Farbe, klappst sie zu oder ziehst Tabs hinein oder heraus, gilt das auch im Browser.',
    groupsNew: [
      'Für eine neue Gruppe wählst du Tabs aus, dann „Als Gruppe zusammenfassen“ im Kontextmenü. Auflösen lässt die Tabs stehen. Hältst du beim Löschen ',
      kbd('Umschalt'),
      ' gedrückt, werden die Tabs mitgelöscht.',
    ],
    groupsClosed:
      'Geschlossene Gruppen bleiben gespeichert und kommen mit Name und Farbe zurück, wenn ihre Tabs wieder geöffnet werden.',

    notesHeading: 'Notizen, Trenner und Abschnitte',
    notesItem: (click: string): HelpPart[] => [
      b('Notizen'),
      ' halten fest, warum etwas offen ist („Preis vergleichen“). Du fügst eine mit ',
      kbd('N'),
      ' oder über das Kontextmenü ein, direkt unter dem aktuellen Eintrag. ',
      `${click} oder `,
      kbd('F2'),
      ' bearbeitet sie, ',
      kbd('Strg'),
      '+',
      kbd('Enter'),
      ' speichert. Notizen sieht nur Tab-Bat. Ein Fenster mit Notizen behält sie beim Schließen, und seine übrigen offenen Tabs kommen ins Archiv. Um das Fenster ganz zu behalten, benenne es.',
    ],
    separatorsItem: [
      b('Trenner'),
      ' (',
      kbd('Umschalt'),
      '+',
      kbd('N'),
      ') sind Linien mit optionalem Text, zwischen Tabs oder zwischen Fenstern.',
    ],
    sectionsItem: [
      b('Abschnitte'),
      ': Ein Trenner zwischen Fenstern beginnt einen Abschnitt, der die Fenster bis zum nächsten Trenner zusammenfasst. Du kannst ihn benennen, einfärben und zuklappen. Sein Kontextmenü öffnet oder schließt alle seine Fenster oder sortiert sie einmal („Fenster sortieren ›“). Neue Fenster erscheinen oberhalb des ersten Abschnitts. Löschst du einen Abschnitt, löst sich nur der Abschnitt auf, und die Fenster bleiben.',
    ],
    sectionsMove: [
      'Ziehst du die Überschrift eines Abschnitts (oder drückst ',
      kbd('Alt'),
      '+Pfeile), wandert der ganze Abschnitt mit seinen Fenstern. Hältst du beim Ziehen ',
      kbd('Umschalt'),
      ' gedrückt (oder drückst ',
      kbd('Alt'),
      '+',
      kbd('Umschalt'),
      '+Pfeile), wandert nur die Überschrift, auch in ein Fenster hinein. Das Kontextmenü verschiebt sie in das Fenster darunter und zurück.',
    ],

    copyHeading: 'Kopieren und Einfügen',
    copyText: [
      kbd('Strg'),
      '+',
      kbd('C'),
      ' kopiert die ausgewählten Einträge als Markdown: Abschnitte als Überschriften, Fenster als Unterüberschriften, Tabs als Links, Notizen als Text. Das kannst du in Notizen-Programme übernehmen und mit ',
      kbd('Strg'),
      '+',
      kbd('V'),
      ' wieder einfügen. Es kommt unter den aktuellen Eintrag oder, mit dem Fokus auf dem Kopf einer Liste (die Pfeiltasten halten dort), ans Ende dieser Liste. Auch einfache Listen von Adressen kannst du einfügen, und Tabs ohne Fenster bekommen ein neues. Favicons, Anheften und Farben kommen nicht mit.',
    ],
    copyStructure:
      '„Mit Struktur kopieren“ im Kontextmenü kopiert die Einträge als eine Zeile Text, die nur Tab-Bat liest. Fügst du sie in Tab-Bat ein (hier oder auf einem anderen Gerät), kommen die Einträge mit Fenstern, Unter-Tabs, Notizen, Gruppen, Farben und Anheften zurück. Der Text ist nicht verschlüsselt. Wer ihn hat, sieht die Adressen.',

    tabByTabHeading: 'Tab für Tab',
    tabByTabText:
      'Tab für Tab ist für Fenster voller Tabs, die du abarbeiten willst. „Tab für Tab ›“ im Kontextmenü eines Fensters öffnet einen zufälligen gespeicherten Tab. Oder es schaltet ein, dass der nächste gespeicherte Tab oder ein zufälliger aufgeht, wenn du den letzten offenen Tab des Fensters im Browser schließt oder in Tab-Bat löschst. Ein daneben geöffneter Tab, von der Seite oder von dir, schließt nur. Angeheftete Tabs bleiben, wo sie sind. Sind nur noch angeheftete Tabs offen, bleibt das Fenster offen, und der nächste Tab geht darin auf. Ein angehefteter Tab ist nie der nächste oder ein zufälliger Tab. „Mit dem Fenster öffnen“ im Kontextmenü eines Tabs bewirkt dasselbe für einen Tab, der nicht angeheftet ist. Er geht mit dem Fenster an seinem eigenen Platz auf, zählt nicht als Tab, den du gerade liest, und bleibt gespeichert, wenn du ihn schließt. Ein Fenster-Symbol in seiner Zeile zeigt die Markierung, und „Nicht mehr mit dem Fenster öffnen“ nimmt sie weg. Sie wirkt nur in Fenstern, deren Tabs sich nur einzeln oder Tab für Tab öffnen. Auch ein angehefteter Tab kann sie haben. Er geht ohnehin mit dem Fenster auf, und mit der Markierung tut er das auch noch, wenn du ihn löst. Außerdem bleibt er mit ihr gespeichert, wenn du ihn schließt. Der Reihe nach geht es nach dem letzten gespeicherten Tab oben weiter, mit dem kurzen Hinweis „Wieder oben im Fenster“. Ist kein gespeicherter Tab mehr übrig, sagt Tab-Bat das. Schließt der aktive Tab, kommt der erste offene Tab des Fensters, der ganz links, nach vorn (bei „den nächsten“) oder ein zufälliger offener Tab (bei „einen zufälligen“). Das gilt nur, solange mehr als ein anderer Tab offen bleibt, und ein angehefteter kommt nie nach vorn. Ein Zeichen am Fenster zeigt, dass es an ist, und derselbe Eintrag noch einmal schaltet es aus. Schließt du den letzten offenen Tab, schließt der Browser das Fenster mit, und Tab-Bat öffnet es einen Moment später mit dem nächsten Tab wieder. Bis dahin zeigen die Zeile des Fensters und sein Kopf oben in der Liste „Nächster Tab geht auf …“, und die Zeile des nächsten Tabs zeigt „Geht gleich auf“. Folgt die Liste dem aktiven Tab, holt sie diesen Tab ins Bild. „Schließen und löschen, ohne nächsten zu öffnen“ erledigt einen Tab, ohne einen weiteren zu öffnen. Willst du weitergehen, ohne den Tab zu erledigen, nimm die Schnellwahl am Symbol in der Symbolleiste. Sie nennt den nächsten Tab. „Schließen und behalten, nächsten öffnen“ behält den aktuellen als gespeicherten Tab, „Nächsten öffnen, diesen offen lassen“ öffnet den nächsten daneben.',
    readingMarkItem: [
      b('Lesemarke'),
      ': Ein Fenster, das du Tab für Tab abarbeitest, hat eine Lesemarke. Sie zeigt, welcher Tab als Nächstes aufgeht: Dessen Zeile zeigt „Geht als Nächstes auf“, in einer schmalen Seitenleiste nur das Symbol. Der Reihe nach steht sie immer da, zufällig nur an einem Tab, den du gewählt hast. Die Lesemarke wandert von selbst weiter. Ein gespeicherter Tab, der allein aufgeht, während kein anderer Tab des Fensters offen ist (angeheftete und solche, die mit dem Fenster aufgehen, zählen nicht), bekommt sie: der nächste Tab oder ein gespeicherter Tab, den du selbst öffnest. Öffnest du das ganze Fenster oder mehrere seiner Tabs auf einmal, bleibt sie, wo sie ist. Ein Tab, der neben einem offenen aufgeht, bekommt sie nicht. Mit dem Experiment „Tab für Tab: Die Lesemarke folgt dem aktiven Tab“ unter Einstellungen → Erweitert → Labor bekommt sie stattdessen nach einem Moment der Tab, den du nach vorn holst, außer er ist angeheftet, geht mit dem Fenster auf oder ist ein leerer neuer Tab. Schließt du dann das Fenster, bleiben seine offenen Tabs darin gespeichert, außer leeren neuen Tabs, und die Lesemarke bleibt auf diesem Tab. Ist nur ein Tab offen, gilt das Schließen des Fensters weiterhin als erledigt, und der nächste Tab geht auf.',
    ] as HelpPart[],
    queueItem: [
      b('Warteschlange'),
      ': In der Warteschlange stehen die gespeicherten Tabs, die du lesen willst, bevor es der Reihe nach oder zufällig weitergeht. „Warteschlange ›“ im Kontextmenü eines gespeicherten Tabs hat „Diesen Tab als nächsten öffnen“ für den Anfang und „In die Warteschlange“ für das Ende. Beides geht auch mit mehreren ausgewählten Tabs, die ihre Reihenfolge im Fenster behalten. Der erste wartende Tab zeigt „Geht als Nächstes auf“, die anderen zeigen ihren Platz als Zahl. Der Tab, den du gerade liest, hat keine Zahl und behält die Lesemarke. Bist du mit ihm fertig, geht der erste der Warteschlange auf. Ist sie leer, geht es der Reihe nach oder zufällig weiter. Im Menü eines wartenden Tabs ändern „Als nächsten öffnen“, „Eins nach vorn“, „Eins nach hinten“, „Auf Platz …“ und „Ans Ende“ seinen Platz, und „Aus der Warteschlange nehmen“ nimmt ihn heraus. Ein Rechtsklick auf die Zahl zeigt diese Einträge sofort. Du kannst gespeicherte Tabs desselben Fensters auch auf eine Zahl ziehen: Sie warten dann an diesem Platz, und ihr Platz im Baum bleibt. Ein Tab, den du löschst, anheftest, in ein anderes Fenster oder eine andere Liste verschiebst oder für den du „Mit dem Fenster öffnen“ wählst, verlässt die Warteschlange, und die anderen rücken auf. In einem geschlossenen Fenster kommt zuerst der Tab, den du gelesen hast, und danach die Warteschlange. „Diesen Tab als nächsten öffnen“ bei einem anderen Tab nimmt dann seine Stelle ein. „Warteschlange leeren“ steht im Kontextmenü des Fensters. Ein Gerät mit Tab-Bat 1.5 öffnet nur den ersten Tab der Warteschlange und macht dann der Reihe nach oder zufällig weiter.',
    ] as HelpPart[],
    markAndQueueItem: [
      b('Lesemarke und Warteschlange'),
      ': „Zufälligen Tab öffnen“ achtet weder auf die Lesemarke noch auf die Warteschlange, aber der Tab, den es öffnet, bekommt sie, wenn kein anderer Tab des Fensters offen ist (angeheftete und solche, die mit dem Fenster aufgehen, zählen auch hier nicht), auch statt eines Tabs, den du gewählt hast. Geht der markierte Tab, ohne dass ein nächster aufgeht (du löschst ihn, verschiebst ihn in ein anderes Fenster oder eine andere Liste, heftest ihn an oder wählst für ihn „Mit dem Fenster öffnen“), wandert sie zum ersten Tab der Warteschlange. Ist die leer, wandert sie der Reihe nach zum folgenden gespeicherten Tab und verschwindet bei „einen zufälligen“. Endet das Fenster, während der Tab offen ist, den du gerade liest („Schließen und behalten“, der Browser beendet sich, oder das Schließen-Kreuz des Fensters bei mehreren offenen Tabs), bleibt dieser Tab mit der Lesemarke gespeichert und geht beim nächsten Mal auf, auf jedem Gerät. Schließt du das Fenster mit nur einem offenen Tab, gilt der Tab als erledigt, und der nächste geht auf. Zum Aufhören nimm „Schließen und behalten“. Ausgeschaltet bleiben Lesemarke und Warteschlange gespeichert, wirken aber nicht. Schaltest du es bei offenem Fenster wieder ein, kommt die Lesemarke auf den aktiven Tab. Arbeiten zwei Geräte gleichzeitig dasselbe Fenster ab, können zwei seiner Tabs die Lesemarke haben. Dann zählt der weiter oben im Fenster, bis die Lesemarke weiterwandert.',
    ] as HelpPart[],

    listsHeading: 'Listen und Geräte',
    listsText:
      'Tab-Bat kann mehrere Listen von Fenstern führen, zum Beispiel Arbeit und Zuhause (Einstellungen → Listen). Aktive Listen stehen im Baum, jede unter ihrem Kopf. Lesende Listen stehen ganz unten, nicht geladene bleiben gespeichert, aber aus dem Weg. Backups und Exporte von diesem Gerät enthalten die Einträge einer Liste erst, wenn sie hier einmal aktiv war. Neue Fenster, die der Browser von sich aus öffnet, kommen in die Liste mit dem Punkt. Öffnest du ein Fenster aus einem Fenster einer Liste, bleibt es in dieser Liste. Um Fenster in eine andere Liste zu verschieben, ziehst du sie auf deren Kopf (mit Strg kopierst du sie), oder du nimmst „Verschieben ›“ und „In Liste kopieren ›“ in ihrem Kontextmenü. Ziehst du Tabs auf den Kopf einer Liste, kommen sie in ein neues gespeichertes Fenster am Ende dieser Liste. Das Kontextmenü des Kopfs einer Liste verschiebt oder kopiert alle ihre Fenster auf einmal („Alle Fenster verschieben nach ›“, „Alle Fenster kopieren nach ›“). Offene Fenster bleiben dabei offen, und das Archiv bleibt bei seiner Liste. Bevor du eine Liste löschst, behältst du ihre Fenster, indem du sie über dieses Kontextmenü in eine andere Liste verschiebst oder kopierst. „Fenster sortieren ›“ im selben Menü bringt die Fenster der Liste einmal in eine Reihenfolge: nach Name (A bis Z oder Z bis A), nach Anzahl der Tabs (meiste oder wenigste zuerst) oder nach letzter Nutzung (neueste oder älteste zuerst). Letzte Nutzung heißt, wann ein Fenster auf diesem Gerät zuletzt vorne war. Fenster ohne Namen und Fenster, die hier nie vorne waren, kommen in beiden Richtungen ans Ende. Ist in diesem Menü „Favoriten zuerst, dann benannte“ an, holt jede Reihenfolge die Favoriten nach oben, darunter die Fenster mit Namen, und sortiert innerhalb dieser Gruppen. „Nur gruppieren, Reihenfolge behalten“ lässt die Reihenfolge in den Gruppen, wie sie ist. Jeder Abschnitt wird für sich sortiert, seine Überschrift bleibt an ihrem Platz. Eine Notiz wandert mit dem Fenster über ihr, und das Archiv bleibt, wie es ist. Danach bleibt die Reihenfolge so, wie du sie lässt. Rückgängig nimmt das Sortieren zurück. Fenster, die seitdem dazukamen oder in einer anderen Liste verschoben wurden, bleiben dabei, wo sie sind. An einer Abschnittsüberschrift sortiert das Kontextmenü nur diesen Abschnitt.',
    listsSettingsText:
      'In den Einstellungen hat jede Liste Name, Status und „Mehr …“ mit Umbenennen, Nach oben, Archivgröße, Privat, Ausblenden oder Verlassen und Löschen. Verlässt du eine private Liste, kannst du eine Kopie als Datei mitnehmen, am besten mit einer Passphrase versiegelt. Für einen späteren Import brauchst du dann nur diese Passphrase. Mit einem Speicherort zeigt jede Liste auch, welche von hier sichtbaren Geräte sie aktiv haben und wann und wo sie zuletzt geändert wurde.',
    listsDeleteText:
      'Löschst du eine Liste, ist sie auf allen Geräten gelöscht. Nutzt ein anderes Gerät sie vielleicht noch, sagt Tab-Bat das und bietet an, sie nur hier auszublenden. Ein Gerät, das eine anderswo gelöschte Liste nutzt, behält sie und fragt, ob du sie behalten willst (dann kommt sie überall zurück) oder auch dort löschen. Löschst oder verlässt du eine private Liste, werden ihre offenen Fenster geschlossen. Nur private Fenster einer Liste, die privat öffnet, bleiben offen, unter „Private Fenster“, und werden nirgends gespeichert.',
    storageText:
      'Ein Speicherort (WebDAV, ein Tab-Bat-Server oder in Chrome ein Ordner, den deine Cloud abgleicht) bewahrt deine Listen außerhalb des Browsers auf und gleicht sie zwischen deinen Geräten ab. Standardmäßig sind sie mit einem Schlüssel verschlüsselt, den nur deine Geräte haben. Einrichten kannst du einen Speicherort unter Einstellungen → Daten und Geräte → Speicherort. Das Symbol in der Werkzeugleiste von Tab-Bat zeigt, wann zuletzt abgeglichen wurde, einen Ring während des Abgleichs oder ein „!“, wenn etwas schiefging. In den Einstellungen steht, wann ein Versuch fehlschlug und dass Tab-Bat es erneut versucht. Das Symbol von Tab-Bat in der Symbolleiste des Browsers zeigt das „!“ auch, damit du es bei geschlossenem Tab-Bat-Fenster siehst. Zeigst du mit der Maus darauf, sagt es dasselbe wie das Abgleich-Symbol in Tab-Bat (jeden Speicherort mit Problem, was schiefging und seit wann) oder meldet ein fehlgeschlagenes Speichern. Unter Einstellungen → Das Tab-Bat-Fenster kann das Symbol auch die Anzahl der offenen Tabs zeigen. Eine Liste kann auf diesem Gerät gesperrt sein, wenn sie auf einem anderen Gerät privat gemacht oder mit neuem Schlüssel versehen wurde und ihr Schlüssel hier fehlt. Sie wird dann nicht abgeglichen und zeigt ebenfalls das „!“, bis du ihren Schlüssel unter Einstellungen → Listen eingibst oder sie dort auf „Nicht geladen“ stellst. Der Schlüssel findet sich nur in einem Speicherort, der die private Liste enthält. Richte diesen Speicherort also auch hier ein. Ohne Schlüssel kannst du die Fenster einer hier aktiven Liste in eine andere aktive Liste kopieren. Zeigt Tab-Bat eine Liste an, lädt es die Symbole ihrer Einträge von deren Websites, auch für Einträge von anderen Geräten. Diese Websites sehen also, dass und wann die Liste hier angesehen wird. Gespeicherte Tabs privater Listen laden nie ein Symbol. Sie zeigen nur Symbole, die der Browser schon hat (Chrome), sonst ein neutrales Symbol (Firefox). In Firefox fragt das Verbinden von WebDAV oder einem Tab-Bat-Server auch nach „Surf-Aktivität“. Gemeint sind Adressen und Titel deiner Tabs. Sie gehen nur zu deinem Speicherort, standardmäßig verschlüsselt, und nie zum Entwickler. Ohne diese Berechtigung geht nichts dorthin. Verbindest du einen Speicherort, sieht Tab-Bat, ob er leer ist oder schon genutzt wird. Ist er leer, erzeugt dieses Gerät den Schlüssel und zeigt ihn dir zum Aufschreiben. Nutzen ihn schon deine anderen Geräte, fragt Tab-Bat gleich dort nach seinem Schlüssel (oder seiner Passphrase), und dieses Gerät nutzt diesen Schlüssel dann auch für seine anderen Speicherorte. Findet Tab-Bat dort verschlüsselte Dateien, aber nicht die Datei, die sagt, welchen Schlüssel sie brauchen, schreibt es nichts und bietet an, es erneut zu versuchen, etwa wenn deine Cloud den ganzen Ordner kopiert hat. Auf einem zweiten Gerät gibst du also zuerst Adresse und Token ein (oder wählst den Ordner), dann den Schlüssel. Ein Gerät, das den Schlüssel hat, zeigt ihn unter Einstellungen → Daten und Geräte → Speicherort → Schlüssel, der den Speicherort verschlüsselt → „Schlüssel zeigen“. Bei Ordner und WebDAV kann stattdessen auch eines deiner Geräte das neue mit einem Vergleichscode bestätigen. „Diesen Speicherort vergessen …“ in seinem Abschnitt oder „Alle Speicherorte vergessen …“ am Ende von Daten und Geräte lässt dieses Gerät Adresse, Anmeldung oder Ordner des Speicherorts vergessen, dazu den Stand des Speicherorts und den Zugriff darauf. Im Speicherort und von deinen Listen hier wird nichts gelöscht. Der Schlüssel bleibt, außer du entfernst ihn mit.',
    devicesText:
      'Jedes Browser-Profil, das den Speicherort nutzt, zählt als Gerät. Einstellungen → Daten und Geräte → Andere Geräte zeigt sie mit ihren aktiven Listen. Listen von deinen anderen Geräten kommen auf diesem Gerät als „Nicht geladen“ an, auch wenn du ein neues Gerät einrichtest. Unter Einstellungen → Listen wählst du, welche davon hier geladen werden. Kommen später Listen an, nach dem Einrichten, sagen ein Hinweis im Tab-Bat-Fenster und eine Zeile unter Einstellungen → Listen, wie viele angekommen sind, und ihre Zeilen dort zeigen „Neu hier“. Schließt du den Hinweis oder wählst du, wie so eine Liste geladen wird, ist er für sie erledigt. Lesende Listen stehen unten im Baum unter dem Archiv als „Andere Listen“, zuerst zugeklappt. Von dort öffnest du einen Tab oder ein Fenster oder übernimmst es in deine eigene Liste. Einträge einer privaten Liste öffnen sich nur in einem privaten Fenster und werden nicht übernommen. Auch Einstellungen können mitgehen (Einstellungen → Daten und Geräte → Auch diese Einstellungen abgleichen). Manche Änderungen von einem anderen Gerät übernimmt Tab-Bat nicht von selbst: solche, die eine Nachfrage abschalten, früher oder mehr löschen oder den Text von Seiten speichern. Ein Hinweis sagt es dir, und die Einstellungen zeigen die Änderung, damit du sie übernimmst oder deine behältst.',
    privateListsText:
      'Eine private Liste hat einen eigenen Schlüssel, und nur Geräte mit diesem Schlüssel sehen sie. Ein anderes Gerät tritt mit einem Einladungscode (TBL-…) bei oder direkt mit dem Schlüssel der Liste (TBK-…). Den Einladungscode bestätigst du auf beiden Geräten, nachdem beide denselben Vergleichscode zeigen. Eine private Liste kann ihre Fenster als private Fenster öffnen. Privat machen, einen neuen Schlüssel geben oder wieder öffentlich machen lässt sich eine Liste nur, solange sie auf diesem Gerät geladen und hier nicht gesperrt ist („Aktiv“ oder „Nur lesen“). Eine gesperrte Liste öffnet sich wieder, sobald ihr aktueller Schlüssel eingegeben ist. Der Speicherort sieht trotzdem, dass es eine private Liste gibt, wann sie sich ändert, wie viel sie enthält und welche Geräte sie nutzen. Name und Einträge bleiben versiegelt. Ältere Backups behalten eine privat gemachte Liste, wie sie war, bis sie ersetzt werden. „Privat machen und aus älteren Backups entfernen“ nimmt sie gleich aus den automatischen Backups dieses Geräts. Aus seinen täglichen Backups in den Speicherorten nimmt es sie, sobald der jeweilige Speicherort erreichbar ist (Einstellungen → Listen zeigt, was noch wartet). Deine anderen Geräte tun dasselbe mit ihren eigenen Backups bei ihrem nächsten Abgleich; ein Gerät ohne den Schlüssel der Liste erst, wenn dort ihr Schlüssel eingegeben ist. Das lässt sich nicht rückgängig machen. Backups von Geräten mit einem älteren Tab-Bat, Dateien im Download-Ordner und die eigenen Backups eines Tab-Bat-Servers von seiner Datenbank bleiben, wie sie sind. Verschiebst oder kopierst du Einträge aus einer privaten Liste in eine andere, fragt Tab-Bat vorher, denn dort werden sie ohne ihren Schlüssel gespeichert. Tab-Bat fragt auch, bevor dort eingefügt wird, was im Baum (nicht anderswo) aus einer privaten Liste kopiert wurde, und vor einem Rückgängig oder Wiederholen, das Einträge aus einer privaten Liste herausnähme. Bei einer Auswahl aus privaten und normalen Fenstern schließen sich nur die, die ihre Art wechseln, und gehen neu auf. Ein Rückgängig nimmt die ganze Verschiebung zurück.',

    safetyHeading: 'Sicherheitsnetz',
    undoText: [
      b('Rückgängig'),
      ' (',
      kbd('Strg'),
      '+',
      kbd('Z'),
      ' oder der Knopf in der Werkzeugleiste) nimmt fast jede Änderung in Tab-Bat zurück: Löschen, Schließen, Verschieben, Importieren, sogar das Löschen von allem. Nicht dabei sind „In neues Fenster verschieben“ bei offenen Tabs und „Nebeneinander zeigen“. ',
      kbd('Strg'),
      '+',
      kbd('Y'),
      ' stellt sie wieder her. Der Knopf daneben öffnet den Verlauf. Über der Linie „Jetzt“ stehen die Schritte zum Rückgängigmachen, darunter die zum Wiederholen, jeweils mit der Zeit, die seitdem vergangen ist. Ein Klick geht zu diesem Schritt zurück (oder vor) und nimmt dabei alle Schritte bis dorthin auf einmal. Die letzten 30 Schritte in jede Richtung bleiben, bis der Browser schließt. „Verlauf leeren“ ganz unten vergisst die Schritte nach einer Frage. Private Fenster haben einen eigenen Verlauf mit 30 Schritten in jede Richtung. Solange ein Eintrag eines privaten Fensters ausgewählt ist, nehmen Rückgängig und Wiederholen nur zurück, was du dort getan hast, und beide Knöpfe zeigen einen kleinen Hut mit Brille. Direkt nach einer Änderung gelten sie immer für diese Änderung. Solange es private Schritte gibt, hat der Verlauf zwei Reiter, „Normal“ und „Privat“. Die privaten Schritte verschwinden, wenn ihr Fenster schließt. Solange kein Tab-Bat-Fenster offen ist, können sie schon früher verschwinden: Der Browser hält Tab-Bat dann im Hintergrund an, wenn es nichts zu tun hat, und private Schritte speichert Tab-Bat nirgends. Verschiebst du einen Tab zwischen einem privaten und einem normalen Fenster, steht dieser Schritt unter „Normal“.',
    ],
    backupsText:
      'Automatische Backups in diesem Browser (⋯ → Automatische Backups) schützen gegen Versehen, auch gegen ein Update, das schiefgeht. Vor jedem Update von Tab-Bat entsteht eins („vor dem Update auf …“). Ein Backup in den Download-Ordner übersteht auch einen neuen Browser. Ein Backup im Speicherort übersteht auch den Verlust des Geräts: Jeder Speicherort bewahrt von jedem Gerät ein Backup am Tag auf, die letzten 14. ⋯ → Backup aus einem Speicherort zeigt sie für jeden Speicherort (Ordner, WebDAV und Tab-Bat-Server) und jedes Gerät. „Hinzufügen“ holt die Fenster eines davon zurück, jedes in seine Liste, und fragt nach dem Schlüssel des Speicherorts, wenn er auf diesem Gerät nicht liegt. Fenster einer Liste, die auf diesem Gerät nicht aktiv ist, bleiben dabei weg: Stell die Liste vorher auf „Aktiv“ und warte, bis sie geladen ist. Einstellungen → Daten und Geräte → Wo deine Backups liegen zeigt, wogegen du geschützt bist. Nach einem Absturz bleiben Einträge, deren Liste Name und Einstellungen verloren hat, in der privaten Liste „Gerettete Liste“. Sie ist in keinem Backup und wird nicht abgeglichen, bis du sie unter Einstellungen → Listen öffentlich machst.',
    bookmarksText:
      '„Als Lesezeichen exportieren“ im Menü ⋯ schreibt eine Lesezeichen-Datei, die Browser, OneTab und Session Buddy importieren können. Fenster, Gruppen und Abschnitte werden darin zu Ordnern, Tabs zu Lesezeichen. „Importieren …“ liest solche Dateien auch, und ein Ordner mit Lesezeichen wird ein gespeichertes Fenster. Private Listen werden nicht exportiert, und Tabs, deren Adresse Code ausführen würde, auch nicht.',

    importText:
      '„Importieren …“ im Menü ⋯ liest Exporte und Backups von Tab-Bat (ab Tab-Bat 0.48.12) und Exporte von Tabs Outliner (dort mit „Export to file“ gemacht). Aus den Gruppen von Tabs Outliner werden Abschnitte; Notizen, Trenner und Verschachtelung kommen mit. Ein Backup von Tab-Bat zeigt seine Fenster unter der Liste, aus der sie kommen. Jede Liste hat ein Kästchen, das alle ihre Fenster auswählt oder abwählt. Eine verschlüsselte private Liste steht dort als „Private Liste“, mit Namen und Fenstern, sobald ihr Schlüssel sie geöffnet hat. „Importieren …“ liest auch das tägliche Backup, das ein Speicherort für jedes Gerät aufhebt, als Datei. Die Datei liegt im Ordner „backups“ des Speicherorts, ein Ordner pro Gerät. Einfacher geht es über ⋯ → Backup aus einem Speicherort. Wähle die Datei, und Tab-Bat öffnet sie mit dem Schlüssel des Speicherorts oder fragt nach ihm, wenn er auf diesem Gerät nicht liegt. Ein Backup, das für eine Datei zu groß ist, liegt in mehreren daneben (gleicher Name mit .part1-…, .part2-… usw.). Wähle sie zusammen aus. Auch die Liste aus OneTab („Import / Export URLs“ dort oder eine dort kopierte Gruppe) kommt mit: Füge ihren Text in den Baum ein oder speichere ihn als Textdatei und importiere diese. Den Export von OneTab als Webseite (HTML) liest Tab-Bat auch. Jede Gruppe wird ein gespeichertes Fenster, benannt wie die Gruppe, mit den Titeln ihrer Tabs. Auch den Export von Session Buddy als JSON liest Tab-Bat. Die Sammlungen von Session Buddy werden Abschnitte, ihre Fenster gespeicherte Fenster, und Tabs aus privaten Fenstern bleiben draußen. Danach verknüpft „Offene Fenster mit gespeicherten verknüpfen“ im Menü ⋯ offene Fenster mit den gespeicherten Einträgen, die zu ihnen passen. Dabei gilt dieselbe Regel wie beim Start des Browsers: Mindestens die Hälfte der Seiten des größeren Fensters ist gemeinsam, und die Entsprechung ist deutlich besser als die nächste. (Ein gespeichertes Fenster zählt auch allein mit den Tabs, die beim Schließen offen waren. Hier kann eine gemeinsame Seite reichen, beim Start braucht es mindestens zwei.) Im Zweifel wird ein Fenster nicht verknüpft und bleibt, wie es ist. Eine Meldung sagt, wie viele verknüpft wurden und wie viele keine eindeutige Entsprechung hatten.',
    storedText: [
      b('In diesem Browser gespeichert'),
      ' (auf diesem Gerät): deine Listen, die Einstellungen, die automatischen Backups, der Zugang zu deinen Speicherorten mit ihrem Schlüssel und, nur solange „Auch im Text der Seiten suchen“ an ist, der Text von Seiten. Entfernst du Tab-Bat, ist all das gelöscht. Ein Speicherort bekommt deine Listen, von jedem Gerät ein Backup am Tag und, wenn du willst, deine Einstellungen, standardmäßig verschlüsselt. Dateien, die du speicherst (Exporte, Einstellungsdateien, das Backup in den Download-Ordner), bleiben, wo du sie speicherst. Private Fenster hält Tab-Bat nur im Arbeitsspeicher, und sie erreichen nichts davon, außer du behältst eins in einer Liste, lässt eine private Liste ihre Fenster privat öffnen oder fügst nach der Nachfrage von Tab-Bat einen einzelnen Link oder eine Seite daraus hinzu. Nichts geht an den Entwickler.',
    ] as HelpPart[],
    permissionsText: [
      b('Berechtigungen'),
      ', die Tab-Bat immer hat, weil es ohne sie nicht arbeiten kann: Tabs, Tabgruppen, Daten im Browser ablegen (auch über die übliche Grenze hinaus) und Alarme (eine Abgleichsrunde alle paar Minuten). In Chrome kommen dazu Bildschirminformationen (Fensterpositionen), Favicons, die Seitenleiste, das Menü auf Links („Link hinzufügen zu“) und dafür das Lesen der Beschriftung des Links, auf dem du es benutzt hast, in diesem einen Tab. In Firefox kommen Menüs dazu (auf Links und in der Tableiste). Alles andere erfragt Tab-Bat erst bei dem Klick, der es braucht, auch wenn du Einstellungen, die es brauchen, aus einer Einstellungsdatei, einem Einrichtungscode oder von einem anderen Gerät übernimmst. Das sind der Zugriff auf die Adresse eines WebDAV- oder Tab-Bat-Servers, wenn du ihn verbindest (in Firefox zusammen mit der Zustimmung, „Surf-Aktivität“ zu teilen), der Zugriff auf alle Seiten und darauf, sie zu lesen, wenn du „Auch im Text der Seiten suchen“ einschaltest, Downloads für das Backup in den Download-Ordner und in Firefox Cookies für „Gespeicherte Tabs in ihrer Tab-Umgebung öffnen“ (Tab-Bat liest keine Cookies). Schaltest du eine Funktion aus oder entfernst ihren Speicherort, gibt Tab-Bat ihre Berechtigung zurück.',
    ] as HelpPart[],
    privacyText:
      'Ausführlich steht es in der Datenschutzerklärung, mit dem, was ein Speicherort trotzdem sieht, und wozu Tab-Bat jede Berechtigung braucht:',
    privacyLink: 'Datenschutzerklärung von Tab-Bat',
    privacyUrl: 'https://tab-bat.com/de/datenschutz/',

    contents: 'Inhalt',
    searchLabel: 'Hilfe durchsuchen',
    searchPlaceholder: 'Hilfe durchsuchen (Strg+F)',
    noMatches: 'Keine Treffer',
    matchOf: (match: number, count: number) => `Treffer ${match} von ${count}`,
    helpSearchItem: [
      'In dieser Hilfe springt ',
      kbd('Strg'),
      '+',
      kbd('F'),
      ' in das Feld ganz oben, das die Hilfe durchsucht. Nur die Teile mit einem Treffer bleiben, ',
      kbd('Enter'),
      ' springt zum nächsten Treffer (',
      kbd('Umschalt'),
      '+',
      kbd('Enter'),
      ' zurück), und ',
      kbd('Esc'),
      ' leert das Feld.',
    ],
    settingsSearchItem: [
      'In den Einstellungen sucht das Feld links oben auf allen Seiten nach Namen, Optionen und Hinweisen. Die Pfeiltasten gehen durch die Treffer, ',
      kbd('Enter'),
      ' öffnet die Einstellung auf ihrer Seite, und ',
      kbd('Esc'),
      ' leert das Feld.',
    ],
    searchHeading: 'Suche',
    searchText: [
      kbd('Strg'),
      '+',
      kbd('F'),
      ' oder ',
      kbd('/'),
      ' springt in die Suche. Sie findet Tabs nach Titel, Adresse, Notiz und Fenstername, auch in lesenden Listen.',
    ],
    searchWordsText:
      '„Suche in eigenen Worten“ (Einstellungen → Suche, anfangs an): Füllwörter wie „der Tab, wo ich … gelesen habe“ fallen weg, und kleine Tippfehler zählen in Wörtern ab fünf Buchstaben. Nicht jedes Wort muss passen, und die besten Treffer kommen zuerst, genaue vor solchen mit Tippfehler. Ist sie ausgeschaltet, muss jedes Wort so passen, wie du es getippt hast.',
    searchPageTextText:
      '„Auch im Text der Seiten suchen“ (Einstellungen → Suche, anfangs aus): Tab-Bat liest die Webseiten, die beim Einschalten offen sind, und danach jede Seite beim Laden. Es behält auf diesem Gerät, was sie über sich selbst sagen (Beschreibung, Überschriften), sonst ihren Anfang. In privaten Fenstern tut es das nie, und nie für Tabs privater Listen. Gefunden werden nur die Seiten, die beim Einschalten offen sind, und die seitdem geladenen. Seiten werden nie abgerufen. Dafür braucht Tab-Bat Zugriff auf alle Seiten und die Erlaubnis, sie zu lesen, die der Browser beim Einschalten erfragt. Schaltest du es aus, wird der Text gelöscht und der Zugriff zurückgegeben.',

    quickListHeading: 'Schnellwahl',
    quickListIconText:
      'Mit „Schnellwahl am Symbol in der Symbolleiste zeigen“ (Einstellungen → Das Tab-Bat-Fenster, anfangs an) öffnen das Symbol und das Tastenkürzel sie als kleines Fenster an der Symbolleiste. Dort kannst du auch das aktuelle Fenster benennen, als Favorit markieren oder seine Liste wählen. Das X in einem Fenstersymbol oben rechts schließt das Fenster und behält es. Bei „Dieser Tab ›“ geht es um den Tab, in dem du gerade bist: „Verschieben nach ›“ bringt ihn in ein anderes Fenster oder eine Tabgruppe und dich gleich mit, „Kopie hinzufügen zu ›“ fügt seine Seite dort hinzu und lässt den Tab offen, und „Schließen und behalten“ schließt ihn und behält ihn im Baum. In einem Fenster, das du Tab für Tab abarbeitest, beendet „Löschen, ohne nächsten zu öffnen“ den Tab. Zwei Knöpfe darüber öffnen dort den nächsten Tab: Der eine schließt und behält diesen, der andere lässt ihn offen. „Zurück“ oder Esc führt einen Schritt zurück. In einem privaten Fenster fragt Tab-Bat, bevor ein Tab oder eine Seite in ein normales kommt. Es fragt auch, wenn das Zielfenster den Tab schon hat: Dann kannst du diesen schließen und den dort behalten. Ganz unten zeigt „In Tab-Bat zeigen“ diesen Tab im Tab-Bat-Fenster oder in der Seitenleiste. Ist die Einstellung aus, öffnet das Symbol Tab-Bat, und das Tastenkürzel zeigt die Schnellwahl darin.',

    privateHeading: 'Private Fenster',
    privateKeepText:
      'Mit „Beim Schließen eines privaten Fensters anbieten, es zu übernehmen“ (Einstellungen → Private Fenster) bietet ein Hinweis an, seine Adressen als gespeichertes Fenster zu behalten. Sonst ist ein geschlossenes privates Fenster weg. Nichts aus einem privaten Fenster wird gespeichert, abgeglichen, gesichert oder im Seitentext durchsucht, solange du es nicht in eine Liste übernimmst. Auch ein einzelner Link oder eine Seite kommt in eine Liste (eine normale oder eine private, dort mit deren Schlüssel versiegelt), wenn du „Tab-Bat: Link hinzufügen zu ›“ oder „Kopie hinzufügen zu ›“ in der Schnellwahl benutzt und auf die Nachfrage von Tab-Bat Ja sagst. Dann kommen nur Adresse und Titel mit. Du kannst auch einen Tab aus einem privaten Fenster in eine Liste verschieben, durch Ziehen, mit „Verschieben ›“ oder mit „Verschieben nach ›“ in der Schnellwahl. Auch hier fragt Tab-Bat vorher, außer du willst nicht mehr gefragt werden (die Schnellwahl fragt immer). Der Tab schließt dann im privaten Fenster, und seine Adresse öffnet sich wieder als normaler Tab oder bleibt in der Liste gespeichert.',

    bugsHeading: 'Fehler melden',
    bugsText:
      'Verhält sich Tab-Bat seltsam, hilft „Diagnose-Protokoll speichern …“ im Menü ⋯. Die Datei enthält die letzten Ereignisse mit Kennungen, aber keine Seitentitel oder Adressen.',
    bugsReport:
      'Einen Fehler gefunden oder fehlt dir etwas? Melde es auf GitHub, wenn es hilft, mit dem Diagnose-Protokoll:',
    bugsLink: 'Die Issues von Tab-Bat auf GitHub',

    labsHeading: 'Labor',
    labsText:
      'Unter Einstellungen → Erweitert → Labor gibt es Experimente: neue Wege, etwas zu tun, nur auf diesem Gerät ein- oder ausgeschaltet. Jedes sagt, was es ändert, und eines, das anfangs an ist, sagt das dazu. Ein Experiment kann sich in einer späteren Version ändern oder wegfallen, und eines, das sich bewährt, wird ein normaler Teil von Tab-Bat. Verhält sich etwas seltsam, während eines an ist, schalte es aus und schreib es in einen Fehlerbericht.',
    labsTitlesText:
      'Zwei Experimente gelten für „Fehlende Titel holen“ und „Titel neu holen“ (siehe Fehlende Titel): „Titel holen: mehrere Seiten gleichzeitig“ und „Titel holen: in einem privaten Fenster“.',
    labsMarkText:
      'Eines gilt für Fenster, die du Tab für Tab abarbeitest (siehe Lesemarke): „Tab für Tab: Die Lesemarke folgt dem aktiven Tab“.',

    shortcutsHeading: 'Tastenkürzel',
    settings: 'Einstellungen …',
  },
});
