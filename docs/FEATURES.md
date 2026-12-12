# Tab-Bat features

What Tab-Bat can do, as it behaves today. This file is the source for the in-app help, the store texts, the website and the screenshots. Every change to what users see or can do updates it.

Conventions: menu paths use "⋯" for the menu at the top of the tree window and "context menu" for the right-click menu of an entry. Keys are given for Windows and Linux; on a Mac, Ctrl is ⌘, Alt is ⌥ and Delete is ⌫ (see [Keyboard](#keyboard)). Defaults are named where a setting exists.

## 1. Overview

Tab-Bat is a browser extension for Chrome and Firefox that shows all browser windows and their tabs as one tree in a window of its own, and keeps the windows you close: named ones for good, the others in the archive for a while. Every window and tab in the tree is either open (in the browser right now), saved (closed in the browser, kept in the tree to reopen later) or in the archive (unnamed windows closed in the browser, kept for a while). Tabs can be nested below the tab they came from, windows can be named, grouped into sections and annotated with notes, and almost every change can be undone. Windows belong to lists, for example "Work" and "Home"; several lists can be shown at once, and each device chooses which ones it loads. A storage location (in Chrome a folder synced by any cloud, WebDAV, or a self-hosted Tab-Bat server) keeps the lists outside the browser, end-to-end encrypted by default with a key only your devices have, and syncs them between devices. Automatic backups, exports and an import from Tabs Outliner, bookmark files, OneTab and Session Buddy protect against mistakes and make moving easy. Private windows appear in the tree while they are open but are never stored anywhere, unless you explicitly take them into a list. Tab-Bat is inspired by Tabs Outliner and has no account and no tracking, and sends your data nowhere except to the storage locations you set up; like the browser, it may load a tab's icon from the tab's site (see [PRIVACY.md](PRIVACY.md)).

## 2. The tree and its states

### Windows and tabs

- Each browser window is a window entry in the tree, with its tabs below it. New windows and tabs appear in the tree as they open; order changes in the browser's tab strip are followed.
- Unnamed windows are labeled by their sites (default), their sites' icons, or their active tab (Settings → Appearance → "Unnamed windows show"). The tooltip of an unnamed window lists all its pages. Named windows always show their name.
- Hovering an entry shows its buttons: for a window "Name window", close and delete; for a tab close and delete; a favorite mark for favorites.
- The toolbar shows an overview: open windows, all windows and all tabs in the tree (without the archive). Its tooltip shows the version. Where it does not fit beside the buttons (a narrow window), it takes a line of its own below them.
- A window's header row stays visible at the top while you scroll through its tabs and leads back to the window row. An expanded window taller than the view gets buttons to jump to its active tab (A) and to its last tab.
- Tabs show their page icon (favicon). In Chrome it comes from the browser's own icon cache first, then from the page's address; in Firefox only from the page. Loading an icon from the page contacts its site, also for saved tabs that came from another device by sync; tabs of private windows and of lists that open privately only show icons that need no network. Saved tabs of every private list never load their icon from their site: in Chrome they show what the browser's icon cache has, in Firefox a neutral icon until they are open. Icons that are too light or too dark for the theme get a subtle backing.

### Nested tabs

- A tab opened from another tab (a link, "open in new tab") appears below it as a child tab. Children can be collapsed with their parent.
- Tab and Shift+Tab indent an entry below the one above or outdent it. "Flatten hierarchy" in the context menu of a window, group or tab moves all nested tabs to one level.
- Deleting a tab moves its children up one level; with Shift (or "Delete with child tabs") they are deleted too.
- Ctrl+T puts a new blank tab at the end of the window, as the browser does (default), or below the current tab, in the tree and right next to it in the tab strip (Settings → New and moved tabs). The shortcut "New tab, alternative behavior" (Alt+Shift+T in Firefox; in Chrome not set until you choose a key) does the other one. Links always go below their page.
- Optionally, dragging a tab in the browser's tab strip takes the tabs below it in the tree along (Settings → New and moved tabs → "Tabs below a dragged tab come along"; off by default: they stay and take its place in the tree).

### Tab groups

- The browser's tab groups appear as colored entries inside their window. Renaming, color, collapsing and dragging tabs in or out work both ways between Tab-Bat and the browser.
- New group: select tabs, context menu → "Group tabs" (or "Add to new group" for one tab). "Ungroup (keep tabs)" removes the group; with Shift while deleting, the tabs go too ("Delete group with tabs").
- Closed groups stay saved and come back with name and color when their tabs are reopened. A saved tab that belongs to a group opens inside that group.
- Group colors: gray, blue, red, yellow, green, pink, purple, cyan, orange. Pinned tabs cannot be grouped (the browser refuses).

### Notes

- Notes record why something is open ("compare prices"). Insert with N (or Insert), or context menu → "Insert › Note" / "Note above", right below (or above) the current entry. Click/double-click or F2 edits, Enter adds a line, Ctrl+Enter saves.
- A tab can also carry a note of its own: context menu → "Note on the tab …" (F2 on a tab).
- Only Tab-Bat sees notes. When a window with notes is closed, its notes stay in it, with its saved tabs and the tabs with a note or a favorite mark; its other open tabs go to the archive as a window of their own.
- A note of just `---`, `===` or `...` becomes a separator, as in Tabs Outliner.

### Separators and sections

- Separators (Shift+N, or "Insert › Separator") are lines with optional text, between tabs or between windows.
- A separator between windows starts a section that groups the windows up to the next separator. "New section from here" in "Insert ›" starts one above a window. New windows appear above the first section.
- Sections can be named, colored, collapsed and marked as favorite. Their context menu opens all their saved windows ("Open all windows") or closes all their open ones ("Close all windows and keep them"), and sorts their windows once ("Sort windows ›", see [Sorting windows](#sorting-windows)).
- Deleting a section ("Remove section (keep windows)") removes only the heading; the windows stay.
- Dragging a section heading (or Alt+↑/↓) moves the whole section with its windows. Shift while dragging (on a Mac also ⌘), or Alt+Shift+↑/↓, moves only the heading, even into a window. The context menu moves a section heading into the window below ("Move into the window below") and a separator inside a window back out ("Make section above the window").

### Open, saved and archive

- **Open**: the window or tab is open in the browser. Open windows have a lightly colored background, open tabs colored icons.
- **Saved**: closed in the browser but kept in the tree, in gray text with a gray icon. Opening it reopens it in its place. A tab you open yourself with the same address stays a tab of its own: the saved entry stays saved, also when that tab closes.
- **Archive**: unnamed windows you close in the browser go to the archive at the end of each list, set apart on a gray ground with a fixed heading. Each list keeps the last 20 closed windows by default; the size is set per list (Settings → Lists → "More …" → Archive: a number up to 500, "Keep all windows" or "No archive"). Making an archive smaller asks first, takes a backup, and can be undone; if the backup fails, nothing is deleted and the archive keeps its size. A smaller size set on another device takes the same way here (backup first, undoable). "Clear archive" at the archive heading deletes all archived windows (undoable).
- **New tabs only**: a window you close in the browser that shows only new tabs or blank pages (Chrome's and Firefox's new tab, also in a window of a private list, and `about:blank`) does not go to the archive; nothing of it stays, and its closing mark says "Closing". Undo brings it back. What you chose to keep keeps it as before: a name, a favorite mark, a favorite tab group, "Open tabs one by one only", "Tab by tab", "Open at start", a note, a saved or marked tab, a tab group. When a window keeps its saved entries and its other open tabs are only new tabs or blank pages, those go instead of to the archive as a window of their own; its closing mark says "Saved entries stay". A window opened from the archive goes back there as before. Windows of new tabs already in the archive stay there.
- A window stays saved as a whole (not archived) when you close it in the browser if it is named, a favorite, holds a favorite tab group, is set to open one by one only, or is marked "Open at start" (itself, or as a window of a marked section). A window that holds notes, section headings, saved tabs or marked tabs keeps just those; its other open tabs go to the archive as a window of their own. A tab with a note or a favorite mark stays saved when it or its window is closed.
- The archive never deletes what you chose to keep: a window you named, marked as favorite or set to open one by one only, one with a favorite tab group, or one with a note or a tab with a note or favorite mark in it. Naming, marking as favorite or setting one by one only takes a window out of the archive; such windows do not count toward the archive size.
- **Opened from the archive**: a window opened from the archive (one tab of it or all) shows a mark "From archive" and a dashed frame. Closing it, or its last open tab, sends it back to the top of the archive whole, the tabs that were open kept as saved entries; a tab of it closed while the window stays open is kept too. Naming it, marking it as favorite, setting it to open one by one only or to work through it tab by tab (where a closed tab goes, as in any such window), a note, a tab with a note or a favorite mark, another tab, a tab taken out, or moving it make it a normal window; taking such a change back with undo makes it one from the archive again. "Keep in the list" (context menu, also for a selection with such windows among them, or a click on the mark, whose target is at least 24 px high) and every "Close and keep" (the window, a tab of it, a tab group of it, the other tabs, all windows) keep it whole: closed, it stays in the list with all its tabs, like a named window. A restart in between keeps it; if the browser does not bring it back, it returns to the archive at the start. If the list's archive was set to "No archive" meanwhile, it stays as a saved window. The mark is of this device only; other devices show the window as a saved one.
- **Closing mark**: for the two seconds after a window is closed in the browser, before Tab-Bat decides what becomes of it (a browser shutdown looks the same at first), the window keeps a dashed frame and a mark that says what will happen: "Going to the archive" (also for a window from the archive, which keeps its ghost), "Stays in the list" (a kept window), "Open tabs to the archive" (its saved entries stay), "Saved entries stay" (its list keeps no archive) or "Closing" (nothing of it stays, also for a window of new tabs only). Screen readers hear the mark; its tooltip says it in a sentence. The mark goes once it is decided.
- When the browser quits, its windows are not archived: at the next start Tab-Bat recognizes them again and links them to their entries. Windows opened from outside (session restore, other programs) are recognized as saved windows where the tabs match. "Link open windows to saved ones" in ⋯ does this on demand, for example after an import, and says how many windows it linked and how many open windows had no clear match. Everywhere the same rule: at least half of the pages of the larger window in common (a saved window counts also by the tabs that were open when it closed, which is what the browser brings back: at the start with at least two of them in common, for a window just opened only when it shows exactly those, at least two; by the menu also one); pages open in many windows (and new tab pages) count less than a page only one window has, and a window is linked only when its match is clearly better than the next one. A window of only new tab pages (a new window) is never linked to a saved one. When in doubt it is not linked: the open window is added as a window of its own and the saved one stays, so nothing is lost.

### Closing, keeping and deleting

- **Close and keep** (the close button, Delete on an open entry, Backspace, context menu "Close and keep") closes the window or tab in the browser; the entry stays saved. Backspace never deletes.
- **Delete** (the delete button, Delete on a saved entry, context menu "Delete" or "Close and delete") removes the entry from the tree; open entries are closed in the browser as well. Child tabs move up; Shift+Delete deletes them too, open ones included.
- Both work on every selected entry at once. Both can be undone.
- **Close the other tabs and keep them** (context menu of a tab, Shift+Backspace, not on a Mac; a browser shortcut can be set for the current window): every other open tab of the tab's window closes in the browser and stays saved in its place, pinned ones and those in tab groups too (a group stays in the tree with its saved tabs). The selected tabs stay open; with tabs selected in several windows, each window keeps its own. Saved tabs, notes and sections stay as they are, and the window stays open. A saved pinned tab is pinned again when it opens. One undo opens them all again. Not offered in private windows (nothing there is kept).
- In private windows there is only "Close": they are never kept. The close button, the menu and the quick list offer no "Close and keep" or "Close the other tabs and keep them" there, Backspace and Shift+Backspace leave them open, Delete closes them.

### Named, favorite and one-by-one windows

- **Named**: "Rename …" or F2 names a window (also in the quick list popup). Named windows stay in the list when closed and always show their name.
- **Favorite**: "Mark as favorite" or F marks a window, tab, tab group or section with a favorite mark (★). A favorite window, or one with a favorite tab group, stays in the list when closed, like a named one. All favorites show in the quick list and among the targets of "Add link to".
- **Open at start**: see [At browser start](#at-browser-start).
- **One by one**: context menu → "Open tabs one by one only". Such a window never opens as a whole: for windows with very many tabs. Its pinned tabs are its start tabs: opening the closed window (click, Enter, the context menu, the quick list in the tree and the toolbar popup, the address bar, "Open at start", "Open in a private window") opens its saved pinned tabs in a new window and, if it works "Tab by tab", its next tab (in order the first saved tab that is not pinned, at random any of them), which comes to the front. Without pinned tabs and without tab by tab nothing opens and the tree shows the window with a notice that says to pin tabs to open them with the window; with tab by tab and no saved unpinned tab left, only the pinned tabs open and "You have been through all tabs of this window." shows (not when the browser start opens it). From a read-only list and in "Open in a private window" its pinned tabs open pinned and its next tab comes to the front. The context menu of the closed window names it: "Open with the next tab", "Open with a random tab" or "Open pinned tabs" (Enter). Undo of its close and a confirmed move between private and normal windows put it back with the tabs that were open, not its pinned and next tab. An open one-by-one window only comes to the front; "Open the N tabs open last", a selection of its tabs, and a saved tab group of it (which opens as a whole group) open as before. "Open in a private window" opens the same tabs privately and changes nothing. A mark (a tab coming out of a window) shows in the row; its tooltip and accessible name say what opening it does. When you set a window to one by one, Tab-Bat says that pinned tabs open with the window and offers to switch on "Tab by tab" for it (once).

### Several lists in the tree

Active lists each show under their own head ("My list" is the first list); read-only lists show at the bottom under "Other lists"; private windows show under "Private windows". See [Lists and devices](#6-lists-and-devices) and [Private windows](#7-private-windows-and-private-lists).

## 3. Working with the tree

### Click modes

- **Double-click (default, recommended)**: a click selects, a double-click opens an entry or brings it to the front, like files in a file manager. It acts on the entry under its first click, even if the list moved before the second.
- **Single click**: a click opens or brings to the front, like a link; Ctrl or Shift select.
- Set in Settings → Clicking and opening → "Opening tabs and windows" and in the setup. Help, tooltips and the quick list follow the chosen mode.
- Alt+click (single-click mode) or Alt+double-click on a saved window opens only the tabs that were open last.

### Selection

- Select with a click (double-click mode) or Ctrl+click (single-click mode); Ctrl+click adds or removes, Shift+click selects a range. Or drag a frame on an empty area (with Ctrl or Shift it adds to the selection).
- Keyboard: Space toggles, Shift+↑/↓ extends. Esc clears.
- **Ctrl+A widens step by step**: the whole window of the focus (on a section's heading: the section with its windows), pressed again its list, then all lists that are not private, then also the private lists, then also the private windows, then everything with the archive; pressed after that, everything stays selected. What is private comes in steps of its own, last, because a move or Delete often follows; moving or copying a selection with private entries out still asks first (see "Moving between private and normal"). Starting in a private list or in the private windows, the first steps stay there (the window, that list) and the wider steps keep it in. Steps that would add nothing are passed over. On the head of a list it starts with that list, on the archive's head with the archive, which the wider steps then keep. Only what the tree shows is selected: not a collapsed list, a collapsed section or the closed archive, so that a key pressed next never acts on entries out of sight. The read-only lists at the bottom have their own selection and are never part of it. The step follows from what is selected: Esc, a click or an arrow key that selects one row starts again at the window.
- Dragging, the context menu and keys then apply to all selected entries. Opening, closing and deleting act on each selected entry; moving and copying act on the outermost ones, with their children.

### Context menu

- Right-click an entry (or Shift+F10) for all actions, grouped in the same order for every kind of entry: open and show, arrange, properties, insert, copy, and closing and deleting at the bottom. Keys that do the same are shown on the right.
- With the keys: ↑/↓, Home/End and Enter; Esc closes. Enter or → on an entry with “›” (a list of choices) puts the focus on its first choice, and a screen reader hears the list's heading; “‹ Back”, ← or Esc returns to the entry that opened it, and only Esc on the entries closes the menu.
- Shift+right-click shows the browser's own menu instead (for example to inspect).
- Right-clicking a list head offers "New window in this list" (for private windows "New private window"), collapse/expand, "Move all windows to ›", "Sort windows ›", "Lists in the settings …" and "Copy all windows to ›"; the head of the private windows also offers "Keep all" and "Close all" (and no moving, copying or sorting of all).
- Main entries by kind:
  - Window: Open / Bring to front / Open all tabs / Only bring to front (a closed one-by-one window: Open with the next tab / Open with a random tab / Open pinned tabs), Open without loading / Open and load all tabs, "Open the N tabs open last", Unload tabs, Open in a private window, New tab in this window, Move ›, Merge with ›, Rename, favorite, Open tabs one by one only, Open at start / Don't open at start, Tab by tab ›, Insert ›, Copy, Copy with structure, Copy into list ›, Close and keep, Delete / Close and delete.
  - Tab: Open / Show, Open in a private window, Open without loading (a saved tab of an open window), New tab below, Mute/Unmute tab, Unload tab, Unload the other tabs, Move ›, Move to new window, Add to new group, Pin/Unpin tab, No longer side by side, Flatten hierarchy, note on the tab, favorite, Insert ›, Copy, Copy with structure, Copy address, Close and keep, Close the other tabs and keep them, Delete, Delete with child tabs.
  - Several selected: Open, Open without loading / Open and load all tabs (both with saved tabs of open windows), Open in a private window, Unload tabs, Unload the other tabs, Move ›, Move to new window, Group tabs, Show side by side (two tabs, Chrome), Merge windows, favorites, Open windows one by one only, Copy, Copy with structure, Copy addresses, Copy into list › (windows), Keep in the list (windows opened from the archive), Close and keep, Close the other tabs and keep them (open tabs among them), Delete.

### Drag and drop

- Drag tabs and windows to reorder them. A drop mark shows where they land.
- A tab dropped on the middle of a tab becomes its child tab. A window dropped on the middle of a window merges the two ("Merge windows" and "Merge with ›" in the context menu do the same).
- **Copy**: hold Ctrl while dropping (⌥ on a Mac) to copy instead of move; copies are saved entries.
- **Alone**: hold Shift (also ⌘ on a Mac) to move only a section heading without its windows.
- Drop windows onto a list head to move them into that list (Ctrl copies). Tabs dropped there go into a new saved window at the end of that list; open ones open that window with them, or close and stay saved there, as Settings → New and moved tabs says. From a read-only list, dragging always copies. Between a private and a normal list, see [Moving between private and normal](#moving-between-private-and-normal).

### Moving windows to another list

- From the context menu, without dragging: "Move ›" of a window (or of several selected windows) lists the other active lists ("Into the list “Work”"), and "Copy into list ›" copies them there. A list's head offers "Move all windows to ›" and "Copy all windows to ›" for all its windows at once.
- They do what dropping the windows onto that list's head does: they go to its end, in their order, with their section headings and notes; open windows stay open and are in the new list from then on, nothing opens or closes; copies are saved entries. Out of a private list (or between a list that opens privately and one that does not) the same question comes as for dragging.
- "All windows" are the list's saved and open windows, its section headings and notes, not its archive: archived windows stay with their list, whose archive size decides how long they are kept.
- Only active lists are offered, never the list the windows are in; the heads of a read-only list and of the private windows offer neither. Hundreds of windows go in one step (one save), and one undo takes it back.
- To keep a list's windows before deleting it, move them first: the question when deleting a list says so.

### Sorting windows

- "Sort windows ›" in the context menu of a list's head puts the list's windows in order once: "By name (A to Z)", "By name (Z to A)", "By tab count (most first)", "By tab count (fewest first)", "By last used (latest first)" or "By last used (oldest first)". Each direction is an entry of its own (no modifier key on the click), so the keys and screen readers reach both; the two directions of an order stand together, set apart from the next order by a line. Nothing keeps them sorted: windows added or moved later go where they always go, and the order stays as the user leaves it. A short notice says the order ("Windows sorted by name (Z to A)."), or that the windows were already in it.
- By name: the window's own name, compared as the interface language sorts (upper and lower case alike, accents not, numbers by their value, so "Window 2" comes before "Window 10"); windows without a name come after the named ones. By tab count: all tabs of the window, also those in groups and nested ones. By last used: when the window was last in front in the browser on this device (the same as the quick list's "used last first"); windows never in front here, such as those from another device, come last. The other direction turns only the order of the windows that have a name or were in front here: windows without a name, and windows never in front here, come last in both directions, so that the named and known windows stay together at the top.
- Equal windows keep their order. Each section is sorted on its own and its heading stays in place, as do the windows before the first section among themselves. A note on the top level moves with the window above it; notes before the first window of a section stay at its start. Archived windows stay as they are.
- The context menu of a section heading ("Sort windows ›") sorts only that section.
- Offered in active lists only, not at the heads of read-only lists or of the private windows (nor at their sections), and only with at least two windows to put in order; unlike "Move all windows to ›" it needs no other list. Hundreds of windows are saved in one step, and one undo step takes it back: the windows the sort moved go back to where they were, while windows that came since (a new browser window, one from another device) and the order of other lists, changed since here or on another device, stay as they are. It syncs like any other move, with one change per window whose place changed.

### Moving without dragging

- Ctrl+X or context menu → "Move › With a click (instead of dragging)" picks up the selected entries. A click (or a chosen row and Enter or Ctrl+V) puts them next to a row; a click on a list's head (or the head focused and Enter or Ctrl+V) puts them at the end of that list, as dropping them there does, also into an empty list (tabs in a new saved window there). Esc cancels. A notice at the bottom shows how many entries are moving; the row or list head the arrow keys reach comes up above it, as it does above any other notice. On a list's head, Home and End go to the first and the last row or head of the tree.
- Alt+↑/↓ moves the entry up or down (sections as a whole); Alt+Shift+Home/End (context menu "Move › To the top / To the bottom") moves it to the top or bottom (windows in the list, tabs in the window).
- "Move to new window" puts selected tabs into a new window.
- Open tabs moved into a closed window: by default the window opens with just these tabs. Settings → New and moved tabs → "Open tabs moved into a closed window" can instead open all its tabs, or close the moved tabs so the window stays closed.

### Copy and paste

- Ctrl+C copies the selected entries as Markdown: sections as headings, windows as subheadings, tabs as links, notes as text. Paste it into note-taking apps, and back with Ctrl+V below the current entry, or with a list's head focused at the end of that list. Plain lists of addresses can be pasted too; tabs without a window get a new one. OneTab's list pasted keeps its groups as saved windows and the titles. Favicons, pinning and colors are not copied. Pasting into another list what was copied out of a private list in the same tree asks first, as copying out of it does ([Moving between private and normal](#moving-between-private-and-normal)); the clipboard itself carries no mark, so text copied elsewhere pastes without a question.
- "Copy with structure" copies entries as one line of text that only Tab-Bat reads. Pasted into Tab-Bat (here or on another device) they come back with windows, child tabs, notes, groups, colors and pinning. The text is not encrypted: whoever has it sees the addresses.
- "Copy address" / "Copy addresses" copies only the addresses.

### Dropping links from outside

Links from a web page, the address bar or another program can be dragged into the tree. They become tabs at the drop mark, in one undo step: in a window that is open in the browser they open there, in the background and at that place in the tab strip; elsewhere (a saved window, a section) they become saved tabs to open later. Above the limit of "Ask before opening" they stay saved. Only web addresses (http, https) and files are taken.

### Add link to and Add this page to (the browser's right-click menu)

- Right-click a link in a web page: "Tab-Bat: Add link to ›" lists targets, windows and tab groups, in sections: the targets used last (0 to 10, 3 by default), the favorites, the windows set to "Open tabs one by one only", "Open windows ›" and "Find a target …". A window with groups is a submenu with "(whole window)" first. Every window and group shows its number of tabs after its name, open and saved, e.g. "Reading (12)". At most 15 entries on a level; everything else through "Find a target …", a small Tab-Bat window with the quick list's search.
- A window open in this browser gets the link opened in the background at its end (in an open group, inside the group). A closed window, one set to open tabs one by one only, one worked through "Tab by tab" and a closed group get it as a saved tab at their end. A window open only on another device gets it saved; that device opens it there, as it does with every tab added to a window open on it. One undo step takes the link away (and closes it if it was opened).
- Private: the browser's menu shows no window of a private list or a private window; those are reachable through "Find a target …". A link on a page in a private window (or in a private list) goes into a normal list only after a question (where it shows: see "The question" below); the targets are marked ⚠ already in the menu (in Chrome while the private window is in front: a right-click straight after switching windows may still show the menu without them, the question comes all the same). Into the private windows, or within its own private list, it goes without a question.
- Firefox: the link opens in the container most of the target's tabs are in.
- The saved link's title is the link's text (Firefox gives it with the click). Chrome gives none: Tab-Bat reads the link's label in that tab (its title, its text, its `aria-label` or an image's `alt`, from every link there with the same address, so that a picture without text takes the title beside it); nothing found, a page that refuses scripts or no answer within a second: the address. Not in private windows. Once the tab loads, the page's own title follows as for any tab.
- Add this page to: right-click a page (not a link on it): "Tab-Bat › Add this page to ›" has the same targets, sections, ⚠ marks, questions and "Find a target …" window, and adds the page the same way as a copy: the page stays open where it is. Its title is the tab's title. The targets used last are shared by both menus. It shows only on web pages and local files (`file://`), not on Tab-Bat's own pages or the browser's. A local file is added like a link to one: in a window open here its copy opens only where the browser lets Tab-Bat open files (Chrome with "Allow access to file URLs"); elsewhere the copy shows the placeholder page that explains it ("Placeholder page" below), and a saved target keeps it as a saved tab. The menu does not ask for file access itself: whether Chrome shows it on a local file without "Allow access to file URLs" is not checked (headless Chrome shows no menu, and the test Chrome gives file access); a click there adds the file all the same. Not in the tab strip's menu in Firefox, which keeps "New tab below" there on its own.
- Move this tab to: right-click a page: "Tab-Bat › Move this tab to ›" has the same targets, sections and "Find a target …" window, and moves the tab itself (not a copy) to the end of the chosen window or group, with the tabs below it in the tree, as dropping it there in the tree does: into an open window it moves as it is; a closed window opens with it, or with "Close the moved tabs" it is saved there before it closes ("Open tabs moved into a closed window"). One undo step brings it back: moved back open, with its history (only if the browser refuses the move is it closed there and opened again where it was); a window the move emptied closes without a step of its own, so the first undo brings it back. With both menus on pages on, the browser shows one entry "Tab-Bat ›" with "Add this page to ›" and "Move this tab to ›" below it; with one of them, that one alone as "Tab-Bat: …". The menu is built ahead for all windows, so it also lists the tab's own window; a click there puts the tab at the end of it, as a drop there does. From a private window or a private list it moves only after the question the tree asks before such a drop, always asked here (no "do not ask again"), where the question of "Add link to" shows; the targets are marked ⚠ as in the other menus. A tab Tab-Bat does not know yet (just opened) is not moved; a notice says so. Not in the tab strip's menu in Firefox.
- The question: it shows as a dialog in the Tab-Bat window when that is open, and the window comes to the front with the keyboard. Otherwise a small Tab-Bat window opens for it, also when only the side panel is open (the browser leaves the keyboard in the page, so a keyboard or screen-reader user would not notice a question there). The dialog names the link, page or tab, starts on "Cancel", and Esc or "Cancel" is a no. Several questions come one after the other, after a question of the Tab-Bat window itself that is still open. Closing the Tab-Bat window while it asks counts as no for every question it holds; so does its connection to the background ending (the questions end there with a notice that they no longer wait). When the target is gone by the time of the answer, a small Tab-Bat window opens to pick another. "Find a target …" always opens the small window.
- Move › in the Tab-Bat window: for tabs and tab groups (one or several selected), "Move ›" lists, below its own entries, the same targets: the targets used last (↻), the favorites (★), the windows set to "Open tabs one by one only", "Open windows ›" and "Find a target …" (the quick list as a picker). A window with groups opens its own list with "(whole window)" first; "‹ Back" goes one list back. The window all of them are in is not offered (nor are its groups); a group is offered only for tabs. Private windows and windows of private lists are offered as dragging allows, with the same question as a drop. A click moves them as dropping them at the end of the target does, as one undo step.
- The targets used last are one history for the three browser menus and "Move ›"; a target in a private window or private list is never kept in it.
- Settings → New and moved tabs: "Offer “Add link to” in the browser’s right-click menu", "Offer “Add this page to” in the browser’s right-click menu" and "Offer “Move this tab to” in the browser’s right-click menu" (each on by default), and "Targets used last at the top of these menus" (also for "Move ›").

### Pinned tabs and sound

- A pin marks a tab pinned in the browser; a saved pinned tab opens pinned again. "Pin tab" / "Unpin tab" in the context menu switch it, for open and saved tabs.
- A loudspeaker shows an open tab playing sound (filled, in the accent color), crossed out and faint when muted, so that many muted tabs stay calm and the one that plays stands out. A click on it, or "Mute tab" / "Unmute tab" in the context menu, switches.

### Unloaded tabs

- A moon marks an open tab that is unloaded: it stays in the browser's tab strip but its page is not in memory, and it loads when it comes to the front. The mark follows the browser, also for tabs the browser's own memory saver unloads; screen readers hear "Unloaded". Of this device only, like sound: not synced, not imported.
- "Unload tab", "Unload tabs" (an open window, an open tab group, a selection) and "Unload the other tabs" (the other tabs of the windows of the tab or selection) in the context menu ask the browser to unload them. The active tab of a window always stays loaded (its "Unload tab" is shown grayed out with the reason under it; the arrow keys reach it, so that screen readers read the reason, and choosing it does nothing); tabs that play sound stay loaded unless one is unloaded alone. Pinned tabs unload too. A notice says how many were unloaded and how many the browser refused. A page loses what was typed into it and not sent.
- "Open without loading" opens a saved window with only the tab that comes to the front loaded (the window opens with that tab; if it cannot, with its first tab, which then loads too); its other tabs open unloaded where the browser allows it: web addresses (http, https), not pinned (Firefox refuses), not a new tab page. Firefox opens them unloaded at once with the entry's title; Chrome opens them all, then unloads each as soon as it knows its address, all waiting together (its tab strip shows the address until the tab loads; a page that has not answered within five seconds loads). The entries keep their titles and icons, unless in Chrome a page brought its own before it was unloaded; an entry keeps its title also when the page answers at another address (a redirect) without a title of its own. A title that only shows the address (the browser's stand-in while a page has no title) never replaces the title of an entry whose address the tab shows, loaded or not. For a partly open window it opens the saved tabs so, for a saved tab of an open window it opens the tab behind the active one, for a saved tab group of an open window its tabs, and for a selection each saved entry.
- Settings → Clicking and opening → "When a saved window opens": "Load all its tabs" (default) or "Load only the active tab", which makes opening a window (click, Enter, quick list, address bar, undo) open it without loading; the context menu then offers "Open and load all tabs". A saved tab opened alone comes to the front and loads either way. "Ask before opening many tabs at once", "Open tabs one by one only" and "Tab by tab" hold as before. A window still opening when the background stops finishes the same way.
- Tab-Bat never unloads tabs by itself; the browsers have their own memory savers for that.

### Side by side (Chrome only)

Select two tabs, then "Show side by side" shows them in Chrome's split view. In the tree a frame joins the two, with a mark on the left between them; they stay together when moved (drag either row or the mark); "No longer side by side" ends it. Chrome refuses if one is pinned and the other not, or they are in different groups.

### Containers (Firefox only)

A box at the end of a tab's title marks a tab that is in a Firefox container, open or saved, with the tooltip "In a Firefox container". It is shown whether or not "Open saved tabs in their Firefox container" is on. It does not say which container: names and colors would need a permission that switches Firefox's containers on for every user (see [decision 0017](decisions/0017-browser-support.md)). The container stays on this device: other devices' trees and synced entries show no box.

### Undo and redo

- Ctrl+Z (or the Undo button in the toolbar) takes back almost every change: deleting, closing, moving, merging, importing, cleaning up, collapsing all, even deleting everything. Ctrl+Y or Ctrl+Shift+Z (or the Redo button) redoes it. The buttons' tooltips name the step.
- The history (the clock button beside Undo and Redo) lists the steps: those to undo above the line "Now", the oldest at the top and the next one right above the line, and those to redo below it, grayed, the next one right below the line; a line on the left runs from "Older" at the top down to an arrow at "Now", with a dot for each step (the next undo filled), below "Now" on dashed through the steps to redo, again with an arrow down; each with its name and how long ago (a step says what it did and names its entries: "Moved: “Work” and 3 more", "Renamed: “Holidays”", "Mark as favorite: “Recipes”"; an entry without a name of its own is not named; a long name is cut with "…", the tooltip has all of it), and below them how many steps are kept. A click on a step undoes (or redoes) every step up to and including it at once, with one notice ("Undone: 3 steps"); each stays a step of its own, so Redo and Undo take them back one by one again. Keyboard: ↑/↓, Enter, Esc. Each step asks as it would alone: one question first for the private lists any of them would take entries out of; if a step then still would (another change came meanwhile), it stops before that step and says so.
- Undo takes back only what the step changed, on the tree as it is now: a field changed since by something else stays, and of a reordered list of entries (the top level, a window) only the entries the step moved go back to where they were; what came since and order changes made since elsewhere (here or on another device) stay.
- Undo keeps the last 30 steps until the browser closes or Tab-Bat is updated, also when the browser stops Tab-Bat's background while it is quiet (then up to 2 MB of steps: after very large steps, fewer). Steps that touch a private list or the private windows, or name one of their entries (a copy out of one), are kept in memory only: after such a stop, undo goes back only as far as the step after the newest of them. For older states use [backups](#9-backups-import-and-export).

### Collapse and expand

← / → collapse (sections too) or go to the parent / expand; + and − expand and collapse. "Collapse or expand all" in the toolbar (Ctrl+Shift+←/→) folds or unfolds all windows or all sections at once; Undo takes it back.

### Keyboard

The keys in the tree, while not typing in a field (also listed in the help and in Settings → Keyboard shortcuts):

| Keys                        | Action                                                                  |
| --------------------------- | ----------------------------------------------------------------------- |
| ↑ / ↓                       | Previous / next entry or list head                                      |
| ← / →                       | Collapse (sections too) or go to the parent entry / expand              |
| Home / End                  | First / last entry of the list (again: of the next list or the archive) |
| Alt+Home / Alt+End          | Window row / last tab of the window                                     |
| A                           | Active tab of the window                                                |
| S                           | Back to where you were before the last jump (again: there again)        |
| Alt+Page Up / Alt+Page Down | Previous / next open window (its active tab)                            |
| Ctrl+Shift+← / →            | Collapse / expand all windows                                           |
| Enter                       | Open or bring to the front                                              |
| Alt+Enter                   | Saved window: open only the tabs open last                              |
| + / −                       | Expand / collapse                                                       |
| Space                       | Toggle selection                                                        |
| Shift+↑ / ↓                 | Extend selection                                                        |
| Ctrl+A                      | Select the whole window (again: its list, normal lists, private, all)   |
| Delete                      | Close (open) or delete (saved)                                          |
| Backspace                   | Close, stays saved (never deletes; not on a Mac)                        |
| Shift+Backspace             | Close the other tabs of the window and keep them (not on a Mac)         |
| Shift+Delete                | Delete with child tabs, open ones too                                   |
| F2                          | Rename window or section, edit a note or the note on a tab              |
| F                           | Mark as favorite or remove the mark                                     |
| N or Insert                 | Insert note right below                                                 |
| Shift+N                     | Insert separator; on the top level it starts a section                  |
| Ctrl+Enter                  | Save note (Enter starts a new line)                                     |
| Alt+↑ / ↓                   | Move up / down (sections as a whole)                                    |
| Alt+Shift+↑ / ↓             | Move only the section heading                                           |
| Alt+Shift+Home / End        | Move to the top / bottom                                                |
| Ctrl+X                      | Move with a click instead of dragging                                   |
| Ctrl (held while dragging)  | Copy as saved entries                                                   |
| Tab / Shift+Tab             | Indent / outdent                                                        |
| Ctrl+C / Ctrl+V             | Copy as Markdown / paste below the entry                                |
| Shift+F10                   | Context menu                                                            |
| Ctrl+F or /                 | Search                                                                  |
| Enter / Shift+Enter         | In the search: next / previous match                                    |
| Esc                         | Clear search and state filter, or selection                             |
| Ctrl+Z / Ctrl+Y             | Undo / redo (Ctrl+Shift+Z redoes too)                                   |
| ?                           | Help                                                                    |

On a Mac: Home/End are ⌘↑/⌘↓, Alt+Home/End are ⌥⌘←/→, Alt+Page Up/Down are ⌥⌘↑/↓, Alt+Shift+Home/End are ⌥⇧⌘←/→, copying while dragging uses ⌥.

Shortcuts anywhere in the browser (changeable in the browser's extension shortcuts: in Chrome at chrome://extensions/shortcuts, in Firefox in about:addons → the gear menu → "Manage Extension Shortcuts"). Settings → Keyboard shortcuts and the help list them apart from the keys in the tree, with the keys the browser really has set, "not set" for those without one:

| Default     | Action                                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| Alt+Shift+Q | Open Tab-Bat                                                                                                                |
| Alt+Shift+F | Quick list                                                                                                                  |
| Alt+Shift+S | Tab-Bat in the side panel, at the current window; pressed again, it closes the panel (Firefox: opens or closes the sidebar) |
| Alt+Shift+T | New tab, alternative behavior (Firefox only; Chrome keeps this key for itself: choose one in chrome://extensions/shortcuts) |
| (not set)   | Close all windows and keep them                                                                                             |
| (not set)   | Close all windows, keep them and quit                                                                                       |
| (not set)   | Close window and keep it                                                                                                    |
| (not set)   | Close tab and keep it                                                                                                       |
| (not set)   | Close the other tabs of the window and keep them (the selected tabs stay)                                                   |
| (not set)   | Close private windows                                                                                                       |
| (not set)   | Keep private windows in a list                                                                                              |

In Firefox the tab strip's context menu also offers "New tab below".

## 4. Opening and closing

### Opening saved entries

- Opening a saved tab or window (click or double-click, Enter, context menu "Open") reopens it in its place, with its tabs, groups, pinning and window position. Restored windows go back to their screen; new windows from Tab-Bat open on the screen where Tab-Bat is. Full-screen windows come back as full screen on macOS.
- Opening an open entry brings it to the front.
- "Open in a private window" opens a saved window or tab, or a selection, in a new private window. In Firefox this needs "Run in Private Windows" for Tab-Bat (without it the entry is grayed out, with what to allow under it); in Chrome it works without it (but the private window is then not shown in the tree).

### Partly open windows

A window with only some of its tabs open shows "N of M open". Opening it opens the other tabs too (default), so the window matches the tree again; or, with Settings → Clicking and opening → "Only bring it to the front", just focuses it, and "Open all tabs" is in the context menu.

### Opening the tabs open last

When a window closes, each tab records whether it was open. For a saved window, "Open the N tabs open last" in the context menu (or Alt+Enter, Alt+double-click) opens only those, not all.

### Tab by tab

For windows full of tabs to work through, "Tab by tab ›" in a window's context menu offers:

- "Open a random tab" opens one random saved tab that is not pinned.
- "After the last open tab: open the next one" / "… open a random one": while on, closing the window's last open tab (in the browser or in Tab-Bat) opens the next or a random saved tab of the window. A tab opened beside it (by the page or by you, also in a tab group) just closes: the next opens only when no other unpinned tab of the window is open, so one tab stays open at a time. Pinned tabs stay where they are: with only pinned tabs left, the window stays open and the next tab opens in it. Pinned tabs are the window's start tabs and never its next or a random tab. In order, the next tab is the first saved one after the closed tab; when none follows, it is the first saved tab of the window, and "Back to the top of the window" shows briefly. With no saved unpinned tab left, "You have been through all tabs of this window." shows. When the active tab closes while more than one other tab of the window stays open, the window's rule picks the one that comes to the front: the first (leftmost) open tab with "the next one", a random open one with "a random one"; pinned tabs are never picked. A mark at the window shows it is on; choosing the same entry again switches it off. Closing the last open tab closes the browser window with it; Tab-Bat opens the window again with the next tab a moment later (not when the browser is ending), and until then the window's row shows "Opening the next tab …" with a turning ring (standing still with reduced motion), as does the window's sticky head at the top of the list, and the next tab's row shows "Opens in a moment" the same way (in a long window both rows can be far from the part in view). The marks go when the window is open again, or when no next tab opens. Meanwhile, following the active tab brings the next tab into view at once (without selecting it), waits, and then shows the next tab, rather than jumping to the window that became active; with following off, the list stays where it is.
- "Close and delete, without opening the next" (also in the quick list popup) finishes a tab without opening another.
- **Reading mark**: a window worked tab by tab has at most one reading mark, a shared field of a tab (`readingMark`: synced, in backups, exports, imports and copies). On a saved tab it is the tab that opens next; on an open one, the tab being read. The next tab is the marked one while it is saved, in both modes; otherwise in order the first saved tab after the marked tab's place (from the top at the end), at random a random one. Pinned tabs never carry it.
  - It moves to a saved tab Tab-Bat opens while no other unpinned tab of the window is open: the window opening, the next tab after the last one, a saved tab opened by hand. A tab that opens beside an open one, a tab the browser opens itself, and tabs Tab-Bat puts back (undo of a close, a move between private and normal windows) leave it where it is.
  - "Open this tab next" in the context menu of a saved, unpinned tab of such a window sets it there, in both modes and while another tab is open, as one undo step. It is not offered on the tab that opens next anyway, nor in read-only lists. There is no "remove": set another tab, or undo. At random it means "this one first": it opens, carries the mark while it is read, and the next choice is random again. "Open a random tab" ignores the mark.
  - The marked tab done (closed and gone, or closed and kept by a note or a favorite mark): its successor opens and takes the mark. The marked tab gone without a successor opening (deleted, closed beside another open tab, moved to another window or list, pinned): in order the mark jumps to the following saved tab (from the top at the end), at random it goes. This happens in the same undo step, worked out on the tree before the step. A moved tab carries no mark.
  - The window ending while the marked tab is open ("Close and keep", the browser ending, its close button with several tabs open) keeps that tab saved with its mark in the window (also when the window's other open tabs go to the archive), and it opens next time, on every device. The close button with only one open tab counts as done: the next opens.
  - Switched off, the mark stays stored, unseen and without effect. Switched on again while the window is open, it goes to the active tab. Switching between order and random keeps it.
  - Shown in the tree: "Opens next" with a bookmark icon at the saved tab that opens next (name and tooltip "Tab by tab: opens next"; in a narrow side panel the icon only). In order always (without a mark, the first saved tab), at random only on a marked saved tab; never on the open tab being read. "Opens in a moment" takes its place while the window opens again.
  - Two devices: marks set at once on both stay; the first in the window's order counts, and the next move clears the others. A device that deletes the marked tab moves the mark itself; the others take that in and do not move it again. Two devices working through the same window at the same time: the last step counts.
  - Private windows: the mark lives in memory only, like the rest of their entries; the log names no tab of them.

### Many tabs at once

Before more tabs than a limit open at once (default 50; Settings → Clicking and opening → "Ask before opening many tabs at once"; 0 never asks), Tab-Bat asks for confirmation. Very large windows can be set to "Open tabs one by one only" instead.

### At browser start

- **Open at start**: the context menu of a window or a section heading (also of several selected) offers "Open at start" ("Don't open at start" to take it off); a power-button mark shows in the row. The mark is the choice; there is no setting for it. When the browser starts, Tab-Bat opens each marked saved window, and the saved windows of a marked section, in the order of the list. A window the browser brought back itself ("Continue where you left off") is recognized first and not opened again: both browsers bring the last session back before Tab-Bat runs, and Tab-Bat checks that the windows stopped changing (two equal readings a quarter of a second apart, up to 10 seconds), so a window the browser brings back late is recognized too. A marked window that was matched only with a window holding nothing but a new tab counts as not brought back and opens. A window set to "Open tabs one by one only" opens as opening it does: its pinned tabs and, tab by tab, its next tab; with 4 pinned tabs those 4, the rest stays saved; without pinned tabs and without tab by tab it stays closed. Not opened: windows in the archive, the private windows. A marked window, and every window of a marked section, stays in the list when closed, like a named one, so that it opens at the next start too; moved out of the section, it goes to the archive again when closed, like any unnamed window. The mark belongs to this device: it does not go to other devices through sync, an import or a restore from a backup leaves it out, and a copy of a marked window or section is not marked.
- **Close the browser's empty start window** (Settings → The Tab-Bat window, off by default; it travels with that section's settings, like "Open Tab-Bat when the browser starts"): when the browser starts with exactly one window that shows only a new tab (`chrome://newtab/`, Firefox's `about:newtab` or `about:home`), Tab-Bat closes it as soon as its own window or the first window it opened at start is open, without waiting for the other marked windows, so that the browser keeps running; not when that takes more than five seconds after the start, since the new tab may be in use by then (the window then stays open). Nothing closes while another window is open (as when the browser brings back the last session), nor a private window, a window with more than the new tab, or a window opened later. A start page chosen in the browser's settings is not an empty window and stays: Tab-Bat cannot read that setting, and the browser opens the page because the user asked for it. The closed window does not go into the archive. The first time, the tree says so, with a button to the setting.
- Only at a real browser start: re-enabling Tab-Bat, or an update that Tab-Bat takes in while the browser runs, does neither; the windows open then are the user's.
- On a Mac the browser may keep running without windows; when it then opens a window, that is no browser start, and nothing closes.

### Closing everything

- ⋯ → "Close all windows and keep them" closes all windows in the browser; they stay saved.
- ⋯ → "Close all windows, keep them and quit" (at the very end of the menu) then quits the browser too. It may keep running unseen if Chrome may run apps in the background; on a Mac quit with ⌘Q.
- Both are also available as browser shortcuts (not set by default).

### Placeholder page

Some addresses do not open directly; a Tab-Bat page stands in for the tab, which stays saved:

- Addresses that can run code or come from elsewhere (`data:`, `blob:`, `javascript:`, `view-source:`, pages of other extensions): the page says why and offers "Open anyway" and "Copy address".
- The browser's own pages, except the new tab, settings, extensions, history, downloads and bookmarks pages (some act as soon as they open, such as quitting or resetting the browser): the same, with "Open anyway".
- Local files (`file://`) in Chrome without "Allow access to file URLs": the page explains how to allow it and links to Tab-Bat's extension details. Firefox does not let extensions open local files at all; the page offers to copy the address.
- Addresses the browser refuses: "Try again".
- Not in private windows: only web pages (and in Chrome local files) open there. Any other tab of a private window stays saved without opening, and a notice names it.

## 5. Finding things

### Search

- Ctrl+F or / focuses the search. It finds tabs by title, address, note and window name, in your own words (below) or, with that switched off, where every word matches as typed. The number of matches shows, plus how many are in read-only lists.
- Two modes, switched with the button next to the arrows, which remembers the choice: only the matches with their windows (default), or the matches highlighted in the whole tree. Enter / Shift+Enter (or the arrows) go from match to match. What the search holds open stays open meanwhile: its arrow and ← / → do not fold it, and the arrow's tooltip says why. In the whole tree, entries without a match and sections fold as usual. Clearing the search (Esc) keeps the chosen entry in view.
- Read-only lists are searched too.
- "Filter by state" next to the search (a button with a menu): "All entries" (default), "Only open", "Only saved" or "Only favorites". A window in that state shows with everything in it, folded as it is, like a window whose name the search finds, and folds and unfolds as usual (the twisty, ← and →); of the other windows only the tabs in that state show, with the tabs and tab groups they are in, which open to show them. Favorite tab groups and sections show with everything in them; a window shown brings its section's heading. The archive and notes outside windows do not show (except inside a favorite section). Saved means closed and kept: an archived window is neither open nor saved. Read-only lists and other devices' trees hide while a filter is on (a filter shows only what it leaves), and their matches are not counted or gone through.
- With a search too, an entry shows where both show it: the search finds only what the filter leaves, and always shows only its matches (the button for the whole tree is hidden meanwhile); entries then open as in any search. The matches are counted and gone through as in a search, with Enter and Shift+Enter in the search field also while it is empty.
- The button is highlighted while a filter is on (accent color and a bar under the icon; in forced colors, such as Windows' high contrast, the system's colors of a selection, as for "Show active tab" while the tree follows) and its name says which ("Filter by state: Only open"); screen readers hear each change. Its menu opens with the focus on the entry that is on, and stays inside the window when the window is narrow. Esc in the search, or its ✕ ("Clear the search and the filter"), clears the search and the filter at once. Following the active tab never changes the filter or the search: a tab they hide is not shown (nothing moves, the selection stays), also not the next tab of a window worked through tab by tab. A jump asked for while they are on (an entry the quick list or the popup shows in the tree, with Shift+Enter or a right-click; a saved entry opened from there with a plain pick only opens; the jump buttons of a window row, the jumps by keys such as A or Alt+Page Down) clears both to show its entry. "Show active tab" and the buttons for the next and previous open window are hidden while a search or filter is on. The filter is not kept: after a reload or in a new Tab-Bat window all entries show. Private windows are filtered like the others; nothing of the filter is stored.

### Search in your own words

Settings → Search → "Search in your own words" (on by default): filler words like "the tab where I read …" drop out, small typos count, not every word has to match, and the best matches come first. Typos count only in words of five letters or more (one typo; two from nine letters), so a query of one or two letters matches only as typed; exact matches come before those with a typo. Switched off, every word has to match as typed.

### Search the text of pages

Settings → Search → "Also search the text of pages" (off by default): Tab-Bat reads pages as they load (http and https only) and keeps on this device what they say about themselves (description, headings), or else their beginning. Only pages opened since then are found; pages are never fetched. Needs access to all pages and the permission to read them (scripting), asked for together when switched on. If the browser no longer allows it (after the update that made scripting optional, or taken back in the browser), the settings say so with a button to allow it again; nothing new is read meanwhile, and what was read stays. The settings show how many pages and how much space it uses. Switched off, the text is deleted and the access given back. Never for private windows, and never for tabs of private lists (also those that open in normal windows): their pages are found by title, address and note only, and what was kept for them goes when a list becomes private ([0002](decisions/0002-private-data.md)).

### From the address bar

Type `tb`, a space, then the search. The browser suggests matching open and saved tabs and windows; picking one brings it to the front or opens it, Enter without picking opens Tab-Bat with the matches. Private windows and private lists are never suggested. No permission needed.

### Quick list

- A compact list of favorites (windows, tabs, sections), open windows and closed named windows, with a search field ("Find a window", which also matches tabs inside). Opened with Alt+Shift+F anywhere in the browser.
- Settings → The Tab-Bat window → "Show the quick list at the toolbar icon" (on by default): the icon and the shortcut open it as a popup at the toolbar; at its bottom, "Show in Tab-Bat:" "In the Tab-Bat window" and "In the side panel" (Firefox: "In the sidebar"; left out where the browser has none) show the current window there (outside a normal window: "Open Tab-Bat" and "Open in the side panel"). Switched off, the icon opens Tab-Bat, and the shortcut shows the quick list inside it.
- Enter goes to a window (or reopens a closed one); Shift+Enter or a right-click shows it in the tree. A click acts as in the tree: in double-click mode it shows the window, a double-click goes to it.
- Marks, each with a tooltip and a name for screen readers (icons only): one by one only, tab by tab (in order or at random), a private list. A closed one-by-one window opens as it does in the tree (its pinned tabs and, tab by tab, its next tab); its tooltip names what a click opens: "open it with its next tab and its pinned tabs", "… with a random tab …", "open its pinned tabs", or that nothing opens.
- Sort: as in the tree (default), by name, newest favorites first, used last first, most tabs first; reverse order; favorites, open and named apart (default on).
- The popup also shows the current window: name it, mark it as favorite, choose its list, show it in the Tab-Bat window or the side panel, "Close this tab and keep it", "Close this window and keep it", and with tab by tab "Delete this tab, without opening the next".

### Jumping around

- "Show active tab" next to the search shows the active tab of the last used window, expanding whatever hides it.
- ⋯ → "Follow the active tab", or Shift+click (Shift+Enter, Shift+Space) on "Show active tab": the tree keeps up with every tab switch. The button is highlighted while it follows (accent color and a bar under the icon) and its name says so for screen readers ("Show active tab; the tree follows it"), which also hear each switch; the same again switches it off. It is a plain button, not a toggle: a plain click only shows the active tab.
- "Previous / next open window" buttons (Alt+Page Up / Page Down) jump through the open windows and show each one's active tab, even far below saved tabs.
- A, Alt+Home/End and S jump to the active tab, the window row or last tab, and back (see [Keyboard](#keyboard)).

## 6. Lists and devices

### Lists

- Tab-Bat can keep several lists of windows, for example Work and Home (Settings → Lists). Every window belongs to one list. The first list is "My list" until you rename it.
- "New list" creates one; "Take the open windows into it" moves the currently open windows of normal lists there. Private windows and the windows of private lists stay where they are.
- Windows opened from a window of a list stay in that list. New windows the browser opens on its own (at start, from other programs) go to the default list, marked with a dot in the settings.
- Move windows to another list by dragging them onto its head (Ctrl copies), or in the quick list popup.
- Lists, their names and archive sizes travel with the storage location; whether a list is active, collapsed or hidden is per device.

### List status

Per device, each list is:

- **Active**: in the tree under its head. At least one list stays active.
- **Read only**: at the bottom of the tree under "Other lists", below the archive, collapsed at first, and kept up to date. Open a tab or window from there as a new window here, or copy it into your own list ("Copy into my list (as a saved window)"). Entries of a private list read only here open only in a new private window (web pages only) and cannot be copied into another list; set the list to active to work with it.
- **Not loaded**: stored, but out of the way. Nothing of it is in the tree, and a lock of it gives no sync warning. Backups and exports made on a device hold a list's entries only once it has been active there; Settings → Lists says so for a list whose entries the device's backups do not hold, "Delete …" for it offers "Delete on all devices" or "Hide on this device" (also for a private list), and "Leave …" for such a private list takes its copy from what the device read of it (a private list not loaded with its key here is read for removals from older backups); with none of its entries on the device, it offers no copy, since it would be empty.

A list that is new to this device arrives as not loaded: a list made on another device, every list of the others when a device is set up (storage location, setup code, server), a private list joined here. Settings → Lists shows it with its status, where you set it to read only or active; loaded, it shows everything. The storage location settings say so, and again right after a storage location is set up, with a link to Settings → Lists. Lists already on a device keep their status.

Lists that arrive later, after the device's setup (once a sync has read the storage locations), get a quiet note, never a warning on the icon. A notice in the Tab-Bat window says how many lists arrived as "Not loaded", with "Show" for Settings → Lists. Settings → Lists says the same in a line above the lists, with "Hide note", and marks their rows "New here". The note names no list, only how many. Closing the notice, "Hide note", choosing a status for such a list or hiding it on this device ends it for those lists; it comes again only for lists that arrive after that. A link to the Lists section from another page of the settings puts the keyboard focus on its heading.

### More per list

Settings → Lists → "More …": Rename, Move up, archive size, Private …, Hide on this device (or Leave … for a private list), Delete ….

- **Hide on this device**: not loaded and folded away in the settings; "Show again" brings it back.
- **Devices and last change**: with a storage location, each list shows on which devices seen from here it is active, and when and on which device it was changed last.

### Deleting a list safely

- Deleting a list deletes it on all devices. A backup is made first. If the list has open windows, Tab-Bat asks whether to close them (they stay saved in the list) or keep them open and move them to another list.
- If another device may still use the list, Tab-Bat says so and offers to hide it only here.
- A device that still uses a list deleted elsewhere keeps it and asks (notice, and in Settings → Lists): keep it (it comes back on all devices) or delete it there as well.
- If the list deleted elsewhere is the only list on a device, a new, empty list takes its place there (its open windows move into it).
- The last list cannot be deleted.

### Devices

- Each browser profile that uses a storage location counts as a device, shown as "Name · Browser" (Chromium browsers that do not say their name, Vivaldi for one, show as "Chromium"). Name it in Settings → Data and devices → This device ("Name of this device"); several devices may share a name.
- Settings → Data and devices → Other devices lists the devices with their active lists, the storage locations they use and when they were last seen. Devices not seen for a month are grayed out; "Remove …" removes one, also for the other devices (its lists stay; it comes back if used again).
- A copied browser profile is noticed and gets a new device identity.
- A window open on several devices follows along: tabs opened, closed, moved or sent to another address on one device do the same on the other. The row shows "Open on … too (mirrored)". Optionally the active tab follows too ("Also switch to the tab that is active on the other device" under Settings → Data and devices → Other devices, for every storage location; off by default; switch it on on every device that should take part).
- What another device makes this browser do by itself is bounded by the number from which opening asks first (Settings, 50 by default): more new tabs at once stay saved in the window, with a notice. Windows and tabs deleted on another device close here after a backup; more tabs at once stay open (once closed, they are gone here too).

## 7. Private windows and private lists

### Private windows

- If the browser allows Tab-Bat in private windows ("Run in Private Windows" / "Allow in Incognito"), open private windows show under their own head "Private windows", with everything a list can do (nesting, notes, names, groups, dragging, undo), but kept in memory only and never saved.
- Right-click the head: "New private window", "Keep all" (take them all into a list as saved windows), "Close all". Ctrl+drag copies one into a list. Browser shortcuts "Close private windows" and "Keep private windows in a list" can be set.
- A single link or page from a private window can also go into a list (a normal one, or a private one, where it is sealed with that list's key) with "Tab-Bat: Add link to ›" or "Tab-Bat › Add this page to ›", only after a yes to Tab-Bat's question (in the Tab-Bat window when open, else in a small Tab-Bat window). Only its address and title go along, as a tab in the chosen window or group; nothing else of the private window ([Add link to and Add this page to](#add-link-to-and-add-this-page-to-the-browsers-right-click-menu)).
- Settings → Private windows → "Offer to keep a private window when it closes" (off by default): a notice offers to keep its addresses as a saved window. Otherwise closed private windows are simply gone.
- A saved window opened privately: when that private window closes, a notice offers to update the saved entry from it.
- Neither is offered for a window of a private list that opens privately: it stays saved in that list when it closes.

### Private lists

- A list can be made private (Settings → Lists → "More …" → "Private …" → "Make private"). It gets its own key: only devices with that key see it, others not even its name. Backups keep it encrypted with this key. Older backups keep it as it was until they are replaced; the question offers "Make private and remove from older backups" too, which also takes the list (its entries and name) out of this device's automatic backups (pinned ones too) at once and out of this device's daily backups in the storage locations, the rest of each backup unchanged. Each storage location is cleaned on its own as soon as its part of a sync worked, and tried again with every round, also after a restart, until it is done (one that is away holds back no other; one switched off waits until it is on again, one removed drops out; a list deleted or left here is still taken out of the backups that waited, said below the lists); until then the list shows "Removing from older backups: waiting for …" in Settings → Lists. The request goes with the list's events, sealed with its key, to the other devices that have the list; each of them (with this version or newer) does the same once with its own automatic and daily backups when it next syncs, also where the list is private with its key and not loaded. A removal asked for while the list is not loaded here goes out all the same. It cannot be undone; backups of devices with an older Tab-Bat, files in the download folder and the Tab-Bat server's own backups of its database are not touched, and a message says how many backups changed and what still waits. "Show key", "New key" and "Make public again" are there too. "Make private", "New key" and "Make public again" are offered only while the list is loaded here ("Active" or "Read only"), and only after a sync read it: a key change replaces the list in the storage locations with what this device has read of it. None of the three is offered while the list is locked here; entering its current key under "Join a private list" unlocks it. A key change this device cannot send yet (the list not read here) changes nothing in the storage locations: Settings → Lists says so next to the list, and "Cancel key change" drops it, so that the list becomes what the storage locations hold: public again after "Make private", private again after "Make public again", and locked after "New key" until the key it had before is entered. A new key replaces the old one on this device, so older backups then open only with the old key written down. When a list that opens privately stops doing so (made public again, or "open in private windows" switched off, also on another device), its open private windows close, saved in it, and a notice says so.
- Another device joins with an invitation code (TBL-…), confirmed on both devices after both show the same comparison code, or directly with the list's key (TBK-…), under "Join a private list". Joining needs a storage location. The list appears after the next sync, not loaded at first.
- If the key of a private list is changed on another device, the list is locked here: its entries stay but nothing syncs until the new key is entered, or the list is left. Backups and exports made here keep it sealed with the key it had before; the settings say so next to the list.
- If a list is made private on another device and this device has no key for it, the list is locked here too: its entries stay but nothing syncs until its key is entered under "Join a private list". It was public here, so the backups and exports made here hold it readable without its key, as it is here; once its key is entered, a removal from older backups asked for on another device ("Make private and remove from older backups") also takes it out of this device's backups. The settings say so next to the list.
- A lock stays until the list's key is entered or a newer description of the list that this device can open arrives (the list made public again), also through syncs that do not reach the storage location holding the private list. The key is found only in a storage location that holds the private list, so that one must be set up on this device too; without the key, a list active here can have its windows copied into another active list (without its archive); a read-only one stays shown as it was last synced here, also after the browser or Tab-Bat restarts (from the first sync after the start, also one that reaches no storage location; one set to read only after it was locked while active shows its entries as they are here), and one made private on another device (public here) can have its windows copied into your lists from there (“Copy into my list”). A locked list deleted here is deleted only here: that deletion never goes out. Once the list can be opened here (its key entered, or made public again), it arrives here again like a list from another device.
- A locked list shows where sync problems show: the sync icon in the Tab-Bat window and the toolbar icon show "!", and their tooltips say "Lists: A list is locked on this device …" (never the list's name), with any other problem of the lists (packs that wait, a list that failed) on a line of its own, until its key is entered or the list is set to "Not loaded" on this device (also by hiding it): a list not needed here stays as it is, without the warning.
- After "Make private" or "New key", the new key and its warning come into view with the focus on them, and the result of "remove from older backups" shows right below the key, as well as at the end of the section.
- A private list whose key is not on this device is left out of backups and exports made here (never in the clear); the settings say so next to the list, and the export's notice counts such lists.
- "Leave …" removes the list and its key from this device only; other devices keep it. Before that it offers to take a copy along as a file: sealed with a passphrase (recommended; importing it needs only the passphrase), not encrypted (with a warning), or none. The passphrase needs at least 8 characters; the file gets a neutral name (`tab-bat-private-list-…json`). With a copy, the list goes only once you confirm that the file is saved. Imported again, the copy becomes a new private list with a key of its own. The dialog also shows the list's key, which the automatic backups need.
- "Open in the browser privately": its windows open as private windows (no browser history; logins and cookies end with the window), while the list itself is saved, encrypted, and goes to your devices that have its key. "New private windows go into" chooses whether new private windows go to "Private windows" (never saved) or to such a list.
- Encryption does not protect against someone at your unlocked device.

### Moving between private and normal

The browser cannot move tabs between private and normal windows. Moving an entry between a private and a normal list closes open tabs and opens them again as the other kind, so they reload; out of a private window, the private session (logins, cookies) does not come along. Tab-Bat asks first. In a selection of both kinds only the entries that change between private and normal windows close and open again; the others move as with any drop (open windows stay open), and those already in the list stay as they are. The whole move is one undo step: undo puts every entry back, and those that opened again as the other kind close (saved first) and open again as they were. It also asks, without a reload, before entries leave a saved list that opens privately for the private windows, which are never saved. Neither question comes once "Understood, do not ask again" was chosen (Settings → Private windows → "Ask before a window goes between private and normal").

Moving or copying entries out of a private list (or out of the private windows) into another list asks too, by dragging, "Merge with", the list in the quick list or a list's head, and so do pasting there what Ctrl+C (or "Copy with structure", "Copy addresses") copied out of a private list in the tree, and an undo or redo that would take entries out of a private list (such as undoing a move into one): from then on they are stored and synced with the list they go to, without the key of the private list they left. Into the private windows nothing is stored, so that has only the question above. A move with several reasons asks once. "Understood, do not ask again" switches it off; Settings → Private windows → "Ask before entries leave a private list" switches it on again.

## 8. Storage locations and sync

### Storage locations

A storage location keeps your lists outside the browser: needed for several devices, and they survive a reinstall. Settings → Data and devices → Storage location. Several can be used side by side, each with its own switch, status, last sync and last backup time:

- **Local folder** (Chrome and other Chromium browsers only): Tab-Bat writes into a folder on this device, and the sync program of your cloud (OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing …) carries it to your other devices. Choose the same synced folder on each. When the browser asks, pick "Allow on every visit"; otherwise access ends when the settings close or after a restart, and the settings offer "Allow the folder again".
- **WebDAV** (Nextcloud, ownCloud, most NAS): address, user name and password (an app password is recommended); Tab-Bat uses a folder "Tab-Bat" there.
- **Tab-Bat server** (self-hosted): address and access token. The quickest: it tells the other devices about changes at once (about a second). Other storage locations sync every two minutes. When the live connection to the server is refused several times in a row (a proxy that does not pass WebSocket connections, a server older than 0.43), the server's section says that live updates do not work right now; the regular rounds go on, and the hint goes away when a live connection holds again. The server backs up its own database by itself, once a day by default, and keeps the newest seven (server 1.2.0 or newer; its README says how to set it). Each holds everything as it was then, also lists deleted or made private since, until it is replaced.
- Unencrypted `http://` addresses ask first, since passwords or tokens would travel in plain text.
- "Sync now" starts a round at once, and so does changing a storage location's settings (address, token, key, its switch). A round asked for while another runs follows it once, however often it was asked for.
- "Forget this storage location …" (red, last in its section) makes this device forget it for good, after a question that names it: switched off, its address, login or token and folder gone, its status, last sync and last backup times and its line in "Where your backups are" too, and the access the browser gave for its address given back (in Firefox also the "browsing activity" consent once no WebDAV or Tab-Bat server is left; never the access to all pages the page search needs). Nothing is deleted in the storage location itself: the lists, backups and other devices' files stay there. The lists on this device stay as they are; lists of other devices shown from it leave the tree only. A round running at that moment does not bring it back. Connecting again later works as on a new device: first the address (or the folder), then the key. "Forget all storage locations …" at the end of Settings → Data and devices does it for every one at once. The key stays on this device; "Forget all" offers to remove it too (unticked), and ticking that first shows the key (or says where to find it on another device, or that a passphrase is needed again), with a warning that without it the lists in the storage locations can no longer be read from here. With every storage location already forgotten one by one, the same box offers "Remove the key from this device …" there. Not part of "Reset settings".

### The key

- The lists in a storage location are compressed and encrypted on the device with a key only your devices have (what stays readable: [PRIVACY.md](PRIVACY.md#what-a-storage-location-still-sees)). Choices: a generated key (TBK-…, recommended), a passphrase (at least 8 characters; only as strong as the passphrase), or none (the storage location can read every address). None is asked about first while a key is on this device (it is removed then), and is never used where the storage location is encrypted: such a storage location asks for its key, and gets nothing from a device set to none until it has it. One that holds only this device's own files takes no encryption; those files and its key check are set aside. A storage location whose key check no device has the key for any more (switched to none with Tab-Bat 1.0.0, which removed the key and left the check) shows "Use this storage location unencrypted again …" on a device set to none without a key: after a red question it sets only that file aside, for all devices, and syncs without encryption; devices that still encrypt there have to be set to none too (on a Tab-Bat server they would write the check back). A Tab-Bat server needs version 1.1.0 or newer for it.
- Connecting a storage location looks at its key check first, for a folder, WebDAV and the Tab-Bat server alike. Empty (no key check yet): this device makes the key and shows it right there, with where to find it later; with a passphrase, the passphrase becomes the key. Already in use by other devices: the key of the storage location is asked for in the same place (its passphrase, if it uses one; the Tab-Bat server's section too, also on a device with no other storage location), with where to find it on one of those devices; until it is entered, nothing is written there. In use with another key than this device's: the same, and this device then uses that key for all its storage locations: one holding only this device's own files takes it (those files are set aside, not deleted); one with other devices' files or lists keeps its key, and the settings say so. A key that does not fit is refused, with where the right one is. So on a second device the order is: address and token (or the folder), then the key.
- Write the key down (a password manager is best). Without it nothing in the storage location can be read again, by anyone. A device that has a generated key shows it again: Settings → Data and devices → Storage location → Key that encrypts the storage location → "Show key" (not a key set up with a Tab-Bat older than 0.29 until it is entered once more, and not a passphrase). One key is meant for every storage location; one that already holds lists written with another key keeps that key (see below).
- Another device gets the key by entering it, or by joining (a folder or WebDAV, offered next to the key field): it asks, a device with the key shows the request in its settings, both show the same comparison code, and you confirm on both devices; the new device keeps the key only after that. Both devices need Tab-Bat 0.48.12 or later; with an older one, joining stops with a message to update it.
- "Create a new key for all devices …": for example after removing a device that should no longer read along. Other devices then need the new key or a confirmation. It covers every storage location, the Tab-Bat server too.
- When the key on a device changes, a storage location or Tab-Bat server that holds only this device's files takes it too; its old files are set aside (`_removed/`, kept 30 days). One that holds lists or other devices' files keeps its key, and the settings say so.

### Status

A sync badge in the Tab-Bat toolbar shows when it last synced ("Last synced 10:45"; with the date on another day), a ring while a round runs, or a "!" with what went wrong; a click opens the storage location settings. Each storage location's status in the settings says the same: "last synced 10:45", "syncing …", or a problem with its time ("Last attempt failed at 10:42: … Tab-Bat tries again on its own."; "Trying again …" while it does). A problem only you can solve (no access, no key, another key) names its next step instead of promising to try again. The problem goes once a round gets through. A problem that comes or goes is said to screen readers; a round that only ran is not, and after "Sync now" its start and its end are said too. Errors are worded with a next step.

The toolbar icon shows a "!" too while the sync needs attention, so that a failing storage location is seen with the Tab-Bat window closed (Settings → The Tab-Bat window → "Show “!” on the toolbar icon when the sync needs attention", on by default). "Show the number of open tabs on the toolbar icon" (off by default) puts the count of open tabs there instead ("1k" from a thousand); tabs of private windows count only when Tab-Bat shows them, and nothing about them is stored. A "!" always comes first: the badge holds one text. While the "!" shows, the icon's tooltip says what needs attention: a failed save, and the same lines as the sync icon in the Tab-Bat window, one for each storage location with a problem by its kind (the lists when their problem is in all of them), with what failed, since when and whether Tab-Bat tries again ("WebDAV: Last attempt failed at 10:42: …"), never an address; otherwise it keeps its usual text. A click does what it always does.

### What syncs and what not

- Syncs: all lists (windows, tabs, notes, sections, groups, archive, list names and archive sizes), device notes (name, browser, version, last seen, open windows, active lists), and each storage location gets one backup per device per day (`backups/<device id>/<time>.json` in its folder, the newest ones kept). ⋯ → "Backup from a storage location …" lists them for every storage location this device syncs with (folder, WebDAV and Tab-Bat server alike), per device (named as its note says; this device first) and day, the newest first; a storage location that cannot be read says why, and the others are still listed. "Add" opens one with the key of the storage location on this device, or asks for the key, or the passphrase of a storage location that uses one (used for that backup only, not kept), and brings its windows back as saved windows, each into the list it was in, like "Add" in the automatic backups: nothing is overwritten, windows that exist already are not added twice, and private lists inside stay sealed with their own keys and only go back into themselves. The list reads only the names of the files; a backup is fetched when it is added, and kept nowhere. The file of a folder or WebDAV storage location can also be picked in ⋯ → "Import …", which then lets you choose its windows (also from a storage location this device no longer uses). A backup too large for one file of its storage location (a Tab-Bat server takes 4 MiB per file by default, a WebDAV server may refuse large files) is stored in parts beside it (`<time>.part1-<digest>.json`, `.part2-<digest>.json` …): the list reads them along, and the import takes the backup when its parts are picked with it. Snapshots of very large lists are split the same way; what fits one file stays one file, so devices on older versions keep reading it.
- Optionally the settings (see [Settings file and setup code](#settings-file-and-setup-code)).
- Never: private windows, and private lists for devices without their key; per-device choices (which lists are active, collapsed or hidden), window positions (except inside each device's own daily backup), and the page text for the search.

## 9. Backups, import and export

### Automatic backups

- Tab-Bat backs up all lists in this browser at every browser start and at an interval (every 15 minutes, hourly (default), every 6 hours or daily; Settings → Data and devices → Backup), and always before anything destructive (delete everything, replace on import, delete or leave a list, shrink an archive, clean up). Private lists are kept sealed with their own key.
- Before an update of Tab-Bat (from the store, or a new local build), the version being updated makes one more, shown in the list as "before the update to …", and only then lets the update in; if it fails or takes longer than 30 seconds, the update comes all the same. When an update changes how the browser's database stores the lists, the old data is also copied before it is changed and becomes such a backup at the next start, so a broken update can be undone with "Add".
- It keeps the newest ones (default 20, up to 200), plus one a day for the last 14 days and one a week for the last 8 weeks; backups made before deleting or before an update stay a month. A clock that is wrong for a while (a flat battery, a date set by hand) does not empty this history.
- A private list whose key is not on this device cannot go into a backup or an export. Tab-Bat says so, and until its key is entered (or the list is left) it deletes nothing that needs a backup first.
- ⋯ → "Automatic backups …" lists them: "Add" brings a backup's windows back as saved windows, each into the list it was in (nothing is overwritten; private lists only go back into themselves); "Download" saves one as a file. ⋯ → "Back up now" makes one at once.
- These backups go when Tab-Bat is removed. At the top of Settings → Data and devices, "Where your backups are" lists one line per place with its last backup: in this browser (with how many are kept), the download folder (when on), and each storage location by its kind and name (WebDAV, local folder, Tab-Bat server), or "failed last time" / "no backup yet".

### Backup into the download folder

Settings → Data and devices → Backup → "Also into the download folder": never (default), daily or weekly, a file under Downloads/Tab-Bat without the browser asking; 10 files kept by default (1–100), counted in the folder the newest went to (files in a former download folder stay). It survives removing Tab-Bat; handy without a storage location, above all in Firefox. Asks for the downloads permission when switched on. The settings show the last one, or why it failed.

### Export and import

- ⋯ → "Export" (or Settings → Data and devices → "Export lists" → "Export as a file …") saves all lists as a JSON file. Private lists stay encrypted with their own key; a private list whose key is not on this device is left out, and the export says so.
- ⋯ → "Import …" reads Tab-Bat exports and backups (made by Tab-Bat 0.48.12 or later; an older one is refused with a message to make a new backup with the current version), Tabs Outliner exports (made there with "Export to file"), bookmark files, OneTab's list and its HTML export, and Session Buddy's JSON export. A file it cannot read is refused with a message that lists these formats. A dialog lists the windows with a filter and select all/none. A file with lists (a Tab-Bat export or backup) shows the windows under the list they come from, by its name, each list with a checkbox that chooses or leaves all its windows shown (mixed when only some are chosen); an encrypted private list shows as "Private list", with nothing from inside, until its key opens it, then by its name with its windows not chosen yet, like everything in the dialog at the start (the focus goes to its checkbox). Files without lists (Tabs Outliner, bookmarks, OneTab, Session Buddy) list their windows without groups. Choose the list to import into, or "Each into its list (made if missing)". On a fresh install, the first list makes way for the lists made this way when nothing of yours is in it yet (moving to the store version, see the README). For encrypted private lists in the file, enter their keys (or leave empty to use the keys on this device); "Open" opens them to choose their windows, and a list the keys do not open stays in the dialog to try another key.
- Imports only add saved windows; nothing is overwritten. Archived windows in the file stay archived as far as the archive of their list keeps them; the older rest come in as saved windows, and the import says so. A list made from the file takes its archive size along. Windows that already exist (same tabs) in the list they go into are not added twice but get what they lack (notes, favorite marks, position); a twin in another list does not count. The summary says how many of them have another name or arrangement in the file (kept as they are here), and how many entries of a damaged file were repaired or left out. Sections come along even when they are empty in the file. Windows open right now are linked to the imported ones, never across a private list.
- From Tabs Outliner, groups become sections, and notes, separators and nesting come along.
- From OneTab: its list ("Import / Export URLs" there, one `address | title` per line, an empty line between groups) is read as a text file, and also when pasted into the tree with Ctrl+V. Each group becomes a saved window, each line a tab with its title. A group copied from OneTab starts with its title and maybe its note (lines without an address): the title becomes the window's name, the note a note at the top of the window. A text file with only addresses comes in the same way, a window per block of lines, under the title "Import addresses" instead of "Import from OneTab"; pasted, such a list stays an ordinary paste. A CSV file (a header line such as `url,title`, then `address,title` lines) is not read. Other lines without an address (an address with a space in it, a line between the tabs) and addresses that run code (`javascript:` and the like) are skipped and counted, in the import dialog and, pasted, in the notice of the paste; a text is taken for OneTab's list when more than half of its lines (not counting a group's title and note) are addresses.
- OneTab's HTML export (a web page with all groups) is read as a file too: each group becomes a saved window named like the group (a group without a name, which OneTab shows by its tab count, stays unnamed), with its tabs and their titles; a tab's note becomes its note, headings and notes inside a group become notes in the window, and a tab indented below another goes below it.
- From OneTab and Session Buddy, Tab-Bat's own tree window (its page `tree.html`, saved by them like any other tab) stays out and is counted as skipped.
- From Session Buddy: its JSON export (`collections` with `folders` and `links`, or the older `sessions`, `windows` and `tabs`). Collections become sections named by their titles (the windows of collections without a title come first, outside any section), their windows saved windows with their names, tabs keep title, pinning and which one was active; tabs next to each other in one tab group become a gray group (the export has no group names or colors). Windows that were private (`incognito`), and tabs marked so, stay out, as do addresses that run code; the dialog counts them. Session Buddy's text and CSV exports are not read: the JSON holds the same and more.
- "Delete everything in Tab-Bat first" replaces everything with the import, after a confirmation and a backup, and only once the file has been read and checked; undo brings everything back. If the import fails after the deleting, everything is put back as it was at once.

### Bookmarks

⋯ → "Export as bookmarks" writes an HTML bookmark file that browsers, OneTab and Session Buddy can import: windows, groups and sections as folders, tabs as bookmarks, with the archive in its own folder. Private lists are not exported, nor tabs whose address would run code (`javascript:` and the like), and neither are notes outside tabs, nesting of tabs, group colors, favorite marks or window positions: it is for moving to another program, Export makes a complete copy. Importing such a file turns each folder with bookmarks into a saved window; bookmarklets and special addresses are skipped.

### Settings file and setup code

Settings → Data and devices:

- **Also sync these settings**: through Tab-Bat's storage locations (also between Chrome and Firefox), encrypted with Tab-Bat's key, per section of the settings page: the sync icon at the heading of each section that can sync switches it (only shown with a storage location), and the ticks under "Also sync these settings" show and change the same choice. Per setting, the one changed last wins. A change that a settings file would be shown with a mark for (it drops a question, deletes sooner or more, or keeps the text of pages) is not taken over by itself: it waits for you. The tree shows a notice, and the settings show it under "Settings from another device wait for you" with the same preview and marks as a settings file, the device and the time; "Take over" or "Keep mine", per change or for all. Kept, the same change is not offered again; a later one is. Passwords and keys never go along. Tab-Bat does not use the browser's own sync (Chrome to Chrome, Firefox to Firefox): two automatic routes for one setting would write over each other.
- **Take along as a file** (TBS-… setup code too): all settings, optionally with the access to the storage locations (WebDAV address and login, the Tab-Bat server's address and token, the key) encrypted with a password of at least 8 characters. A local folder is chosen again on the other device.
- **Take over from another device**: from a file or a setup code, with a preview of what changes; changes that delete something, drop a question, suggest deleting sooner or keep the text of pages are marked, and taking over the access names its storage locations (WebDAV, the Tab-Bat server) and says which storage location, server and key of this device it replaces. The browser asks for access to the addresses in one prompt. The same server stays as it is, except that one switched off here is switched on when the file has it on (a file never switches it off); a file without a server leaves the one of this device. A file with only a Tab-Bat server leaves the WebDAV location and the folder of this device as they are; it brings the server and the key. When the key from the file differs from the one here, the preview names the storage locations that stay and what the new key means for them.
- A setting that needs access the browser grants only when asked (today "Also search the text of pages": access to all pages) gets it as its switch does: the preview says that the browser will ask, and the click on "Take over" asks for it in the same prompt as the addresses. Refused, that setting stays as it is on this device and is named, with where to switch it on later; everything else is taken over. If the prompt also asked for the addresses, nothing is taken over, and the next "Take over" asks for the addresses only. The same holds for "Take over" of a setting from another device that waits.
- Nothing about this device goes along (window positions, device name).
- Each section with settings that travel (clicking, new tabs, the Tab-Bat window, appearance, search, clean-up, private windows, backups) ends, beside "More about it in the help", with "Reset to the defaults …" while one of its settings differs from its default. The question lists each setting that goes back with its value now and its default ("Animations: Off → As the system says"). The section's device-only settings go back with it (the backup into the download folder); the Firefox containers, whose switch is the browser's permission, stay. A synced section's reset goes to the other devices like any change.
- Settings → Advanced → "Reset settings" sets chosen sections back to the defaults in one go, the same way; lists, storage locations and their key, the device name and window positions stay.
- A setting that needs access the browser grants only when asked gives it back when a reset switches it off, as its switch does: "Also search the text of pages" gives back the access to all pages (the storage locations keep theirs), the backup into the download folder the right to downloads.

### Start over

Settings → Advanced → Start over → "Delete all windows and tabs …" removes all windows, tabs, notes and sections (for example to import again from Tabs Outliner). Settings and automatic backups stay, a backup is made first, open windows stay open and appear as new entries, and Undo brings everything back.

### Moving to the store version (Chrome)

A development build has another extension identity than the store version, which therefore starts empty; Firefox keeps the same identity in every build. The steps to move lists, private list keys, settings and backups over are in the [README](../README.md#moving-from-this-build-to-the-store-version), the one place they are kept.

## 10. Clean-up

### Old tabs

- ⋯ → "Clean up …" → "Old tabs" lists saved tabs not used for a chosen time (3 months to 3 years; default from Settings → Clean up old tabs "Tabs count as old after", 1 year), grouped by window, with the last-used date. Tabs in named windows are not selected at first; tabs without a known date (for example after an import) are listed apart, not selected. Open tabs, and tabs with a note or a favorite mark, are never suggested; a favorite window never goes as a whole.
- "Delete" removes the selected tabs; "Keep" leaves them and starts counting again from today.
- Tab-Bat also suggests a clean-up now and then (Settings → Clean up old tabs → "Suggest": never, every week, every month (default), every three months, every year). Nothing is deleted without you.

### Duplicate tabs

- ⋯ → "Clean up …" → "Duplicate tabs" finds the same address more than once within a list; each list is compared on its own, and the private windows (saved nowhere) not at all. The part after # never counts; the part after ? counts only with "Addresses that differ after ? are different".
- Per address, pick the one to keep ("Keep this one"), or "Keep none" to remove all. The default keeps an entry in a window that stays (saved, named or favorite) before one in an open unnamed window, then open before saved, with a note or favorite before without. Entries with a note or a favorite mark always stay. Open duplicates are closed.
- Both clean-ups make a backup first and are one undo step; if that backup fails, nothing is deleted.
- Every entry in both clean-ups (a window, a tab, each copy of a duplicate) has a "Show in the tree" button: it selects the entry in the tree and scrolls to it, unfolding its window, section, list or the archive if needed. The browser's own window or tab is not brought to the front. Meanwhile the clean-up waits at the bottom of the tree: "Back to clean-up" brings it back with your choice, "End clean-up" (×) closes it.

## 11. Appearance and windows

### Themes and colors

Settings → Appearance → Colors: like the system (default; light or dark), then Light and High contrast light side by side, Dark and High contrast dark below them; folded under "More colors": Muted, Slate, Night. Each can be customized there (background, text, saved entries, green marks, selection and highlight, named windows, notes, notices) and reset. "More colors" is open from the start when one of its themes is chosen or colors were changed.

### Language and animations

- Language: like the browser (default), English or German. The extension's name in the browser's own menus follows the browser's language.
- Animations: as the system says (default; none with "reduce motion"), normal, short or off.

### The tree window

- Tab-Bat opens in a window of its own with Alt+Shift+Q, from the quick list at the toolbar icon ("In the Tab-Bat window"), or with the toolbar icon itself when the quick list there is switched off; a second click brings it to the front. Its position is remembered (used only if enough of it is on a screen).
- Settings → The Tab-Bat window → "Open Tab-Bat when the browser starts" (on by default).
- The setup ("Set up Tab-Bat") runs after installing and again from Settings → "Setup …", in five steps: how Tab-Bat works (closed windows are kept: named ones for good, the others in the archive for a while; the three states) with the language; where Tab-Bat lives (its own window opened at browser start, with docking in Chrome, or the side panel, which only switches the start off: the panel opens from the quick list, with the shortcut or from the browser's own menu, never by itself in Chrome); how it behaves (click or double-click, a window with only some of its tabs open); the tab strip (where Ctrl+T puts a new tab, whether child tabs come along when a tab is dragged); and hints to finish: the Tabs Outliner import, private windows (how to allow Tab-Bat there, if not yet), the storage location (without "folder" where the browser has no local folders), and in Firefox with tabs in containers the container setting. Each choice marks its default.
- Large trees open at once: only the rows near the view are in the page (a virtual list), in the list, the archive and the other devices' trees (about 0.3 s instead of 6 to 9 s with 11,700 rows). While scrolling fast, rows may show a moment later; after a jump the rows in view come first. The keyboard, the search, the sticky window head, jumps and drag and drop (with the list scrolling at the edge) work on all rows; a dragged entry dims with everything inside it. After the window got wider or narrower, rows not drawn count with the height of their kind again until they are drawn. While the scrollbar is dragged, the list keeps its height, so that the thumb stays under the pointer.

### Side panel

Alt+Shift+S, "In the side panel" at the bottom of the quick list, or the browser's side panel menu shows Tab-Bat in the browser's side panel (Chrome) or sidebar (Firefox), anywhere in the browser: the whole tree, as in the tree window, with the archive and the other devices' trees. It opens at the current window (its active tab, or its row where the tab is folded away), without unfolding or selecting anything; in Chrome, moving to another window from there takes the panel along (Firefox cannot open the sidebar in another window). The setup shows only in the tree window. The shortcut closes the panel again when it shows in the current window: Chrome 141 and newer close it with `sidePanel.close`; in an older Chrome the background asks the page in the panel to close itself (`window.close()`). The background knows which windows show a panel from the panel's own connection, so a panel that is open but not yet connected (right after it opened, or just after the background restarted) is opened again, not closed. In a browser without a side panel for extensions (some Chromium browsers), the shortcut opens the tree window instead and says so.

### Docking (Chrome only)

Settings → The Tab-Bat window → Docking: off (default), "Tab-Bat only" (the tree window sits at the left edge of its screen, at full height, when it opens, after you moved or resized it, and when screens change), or "Tab-Bat and browser windows" (browser windows on that screen fill the rest next to it when they open or come to the front). The width is kept per screen size. Not under Wayland on Linux.

### The settings page

Five pages, with a navigation on the left (above the content on a narrow window): "Settings" (clicking and opening, new and moved tabs, the Tab-Bat window, appearance, search, lists, clean-up, private windows), "Data and devices" (where the backups are, this device, storage location, other devices, which settings sync, backups, taking along as a file, export), "Advanced" (Labs while there are experiments, reset settings, start over) and, after a line, "Keyboard shortcuts" (nothing to set: the keys of the tree and the browser shortcuts as they are bound) and "What is new" (the news of every version, see below). A link to a section (from the tree, the help or the setup) opens its page; the browser's "Options" opens the first one. A red dot at "Data and devices" says a storage location reports a problem.

- Every option shows its default ("· Default" at a choice, "Default: …" under a number, a list or a switch), read from the setting itself.
- With a storage location set up: a sync icon at the heading of each section that can sync is that section's switch for "Also sync these settings" (accent color: synced; gray, struck through: not); a device icon marks the sections and single settings that stay on this device. Without a storage location, neither shows.
- The questions about private windows ("ask before a window goes between private and normal", "ask before entries leave a private list") and "Open tabs moved into a closed window" travel with the other settings; a change from another device that drops one of the questions waits for you like the others.
- Hints that name a browser shortcut show the key as it is bound in this browser and link to the shortcuts page.

### Help

The ? button (or ?) opens the help: states, controls, search, quick list, private windows, tab by tab, groups, notes and sections, lists and devices, copy and paste, safety net (with the Tabs Outliner import), bug reports and all keyboard shortcuts, with links to each part at the top. It follows the click mode, and the settings sections that need it link to their part of the help.

A search field at the top of the help searches it (Ctrl+F in the open help goes there, in the Tab-Bat window and in the side panel or sidebar): only the parts with a line that holds every word stay, with the words marked and the number of matches shown and announced; Enter / Shift+Enter go from match to match, Esc clears the field and, when it is empty, closes the help. While the help or any other dialog is open, no key acts on the tree behind it.

### What is new

After an update to a new milestone (1.1, 1.2 …), a slim line at the top of the tree says once what is new ("New in 1.1: …", the titles of its news); it stays in view under the search while the list scrolls. "More" opens the list, each with a sentence and a link to its part of the help (a long list scrolls by itself), and × hides the line. Someone who skipped milestones sees all their news together ("New in 1.1 to 1.3"), newest first. Patch versions show nothing, nor does a fresh install (the setup guides there). It comes once on each device: once the line was shown, it does not come again there, also if it was not closed. Shown in the Tab-Bat window and in the side panel, in the language of the interface; news of a feature only one browser has show only in that browser. The news of every version, newest first and grouped by version, are also listed at any time on the settings page "What is new" and under "Show what is new" in the help, with the same links into the help (from the settings, the help opens in the Tab-Bat window); neither brings the line back or counts as having seen it.

The help lists the news of every milestone at any time: "Show what is new" at the line about what is new (part "Controls") opens them, grouped by version, newest first, with the same links into the help. It changes nothing about the line after an update.

### Labs

Settings → Advanced → Labs ("Reset settings" and "Start over" stay together at the end of the page) has experiments, each switched on or off on this device only; they may change or go away in a later version, and they do not travel with the settings. "Reset settings" can set them back. While there is no experiment, the section, its part of the help and its part of "Reset settings" are not shown.

At the moment there is none. "Virtual tree" proved itself and is now how the tree is always drawn (see "The tree window" and "Side panel"); "Skip drawing windows out of view" had no effect beside it and was dropped. Choices stored for them are ignored.

### Developer menu (for contributors)

A hidden page of the settings for testing Tab-Bat; the help does not mention it. Seven clicks in a row on the version number at the top of the settings (Enter on it counts as a click; a pause of more than two seconds starts anew) open it; from four clicks before, a short note counts down, and screen readers hear it. In a test build ("1.1.0-dev …") it is always there. Once opened it stays on this device, as "Developer" after "Keyboard shortcuts" and "What is new" in the navigation, until "Hide the developer menu" at its end; it is not synced and not in settings files.

- What is new: pick "Updated from" and "To" (for example 1.0 to 1.1) and "Show as after this update": the line comes at the top of the tree as after a real update, with the news of those milestones that this browser has, also of a milestone past the version running (to see news before their release; a real update shows news only up to the version running). "Forget that it was seen" shows this version's news again in the next view, "Clear what waits" takes back what is set. A real update to a new milestone replaces what was set here. "Include sample news" adds two made-up versions, 0.98 and 0.99, each with a few pieces of news titled "Sample: …", to the line, the help's list and the settings page "What is new" on this device, to see several versions together (for example 0.98 to 1.1); "Hide the developer menu" switches them off.
- Setup and hints: the setup again (as the button at the top of the settings), and the hints and offers that come once (the container offer in Firefox, the hint when locking a window) once more.
- Sync: a round now; each storage location's state as stored here (last synced, last backup, last problem and its message); "Make it fail once" lets the next round take that storage location as unreachable before anything is read or written there, so that the status shows its message as for a real problem. Logged as such in the diagnostic log.
- Backups: the automatic backup now, and the backup before an update (named after this version and pinned) without an update.
- Look inside: windows, tabs and entries per list (the private windows left out), the records and approximate size of each part of the database, the number of entries in the diagnostic log, and the diagnostic log saved as the help saves it.
- Big trees: after asking, a new list "Test: many tabs" with 50 windows and 500 tabs, 450 windows and 6,300 tabs, or 1,000 windows and 20,000 tabs, all saved, with addresses of example.com, to try the tree with real sizes; "Remove the test list" deletes it as any list is deleted (after a backup). The test list syncs like any list.
- Labs: the experiments' switches, or that there are none right now.

Hidden is not protection: the menu shows nothing the settings do not already show (no keys, nothing from private windows), and what changes data asks first and works on the test list.

## 12. Privacy and permissions

### What is stored where

- The tree, settings and backups live in the browser profile on this device. Tab-Bat sends your data nowhere except to the storage locations you set up, end-to-end encrypted unless you chose no encryption; like the browser, it may load a tab's icon from the tab's site (see [PRIVACY.md](PRIVACY.md)).
- Every change is saved at once. If saving fails (a full disk, say), Tab-Bat says so, keeps the changes, tries again by itself and shows "!" on its toolbar button until it works (whatever the badge settings say; the button's tooltip says that saving failed); a tree window opened meanwhile says it too. If Tab-Bat was stopped before saving worked again, the next start says that the latest changes may be missing.
- Private windows never reach the database, storage locations, backups, exports, the diagnostic log, the page search, the address bar suggestions or caches (their favicons are never fetched over the network). Only an explicit action changes that: "Keep" into a list, or a private list that opens privately.
- Everything coming from outside (files, storage locations, the server, other devices, the clipboard, dropped links) is checked before use; unsafe addresses open only through the [placeholder page](#placeholder-page). Following another device's active tab only goes to http(s) addresses.
- Copy with structure, Markdown copies and bookmark exports are not encrypted.
- Tab-Bat has no account and no analytics. In Firefox it declares that it needs no data, and that tabs' addresses and titles go to a storage location only when you connect one, and asks for your consent in that click. The whole statement is in [PRIVACY.md](PRIVACY.md).

### Diagnostic log

⋯ → "Save diagnostic log …" saves the latest 500 events (browser events, actions, sync rounds, matching at startup) for a bug report. It contains identifiers, positions, counts and flags only: no page titles, addresses (not even in a hashed form; tabs showing the same page share a number in the file), notes or names, and nothing from private windows; of private lists the same random identifiers, positions and counts as of other lists (of the list, its entries, its devices and its open windows and tabs), never their content (no titles, addresses, notes or names).

Bugs and wishes go to the [issues on GitHub](https://github.com/tab-bat/tab-bat/issues); the help's part "Reporting bugs" links there.

### Permissions

Always (needed to work, mostly without an install warning): tabs, tab groups, `storage` and `unlimitedStorage` (the browser does not clear the lists and backups when disk space runs low), alarms (a sync round every few minutes); in Chrome also display information (window positions on screens), favicons, side panel, context menus ("Tab-Bat: Add link to" in the menu on links, "Tab-Bat: Add this page to" on pages), and `activeTab` with `scripting` (that menu reads the link's label in its tab; no install warning); in Firefox menus (the tab strip's "New tab below", "Tab-Bat: Add link to" and "Tab-Bat: Add this page to").

Asked for at the moment of use (also in the click that takes over settings that need them from a settings file, a setup code or another device), and given back when no longer needed:

- Access to a WebDAV or Tab-Bat server address: in the click that connects; for its server name with the same scheme, on any port (Firefox lets no request through with access limited to one port). Firefox: where access is held only with the port, as versions up to 1.1 asked for it, the storage location's line says so and asks to connect again; nothing is deleted. In Chrome that access keeps working.
- Firefox: the consent Firefox calls "browsing activity" ("Surf-Aktivität" in German): the tabs' addresses and titles that go to the storage location, in the same click and the same prompt as the address. Declined, the storage location is not connected; taken back later (about:addons → Tab-Bat → Permissions), the sync to it pauses with a message and nothing is deleted. Given back when no WebDAV or server location is in use any more.
- Access to all pages and scripting (to read them; Chrome holds scripting already), in one prompt: when "Also search the text of pages" is switched on.
- Downloads: when the backup into the download folder is switched on.
- Firefox: cookies, when "Open saved tabs in their Firefox container" is switched on, in the settings or with the notice that offers it once when Tab-Bat sees tabs in containers. Firefox needs it to open a tab in a container and grants it without asking; Tab-Bat reads no cookies.
- A local folder: the browser's own folder permission, when you choose it.
- Private windows: allowed by you in the browser's extension details, not requested by Tab-Bat.

The address bar keyword `tb` needs no permission. The justification of each permission, as given to the stores, is in [PRIVACY.md](PRIVACY.md#permissions).

## 13. Browser differences

Supported are Chrome and Firefox. Edge, Brave, Vivaldi, Opera and other Chromium browsers run the Chrome version and should work, but are not tested; where one lacks a feature (the side panel, split view), Tab-Bat leaves it out or says so. The [README](../README.md#browsers-and-systems) lists what is tested on which system.

|                                          | Chrome 116 or newer (and Chromium browsers)                              | Firefox (140 or newer)                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Side panel                               | Side panel (a browser without one says so on the shortcut)               | Sidebar                                                                                                                      |
| Local folder as storage location         | Yes                                                                      | No; use WebDAV, the server or the download backup                                                                            |
| Docking                                  | Yes                                                                      | No                                                                                                                           |
| Side by side (split view)                | Yes, where the browser has split view                                    | No                                                                                                                           |
| Favicons                                 | From the browser's icon cache, then the page                             | From the page only; saved tabs of private lists a neutral icon                                                               |
| Window positions checked against screens | Yes                                                                      | No (positions are read when leaving a window)                                                                                |
| Opening `file://` addresses              | With "Allow access to file URLs"                                         | Not possible for extensions                                                                                                  |
| Opening saved entries privately          | Works without the private window permission (not shown in the tree then) | Needs "Run in Private Windows"                                                                                               |
| "New tab below" in the tab strip menu    | No (Chrome does not allow it)                                            | Yes                                                                                                                          |
| Containers                               | None                                                                     | A box marks a tab in a container; the container is kept, and saved tabs open in it again when switched on (this device only) |
| Extension identity                       | Store version differs from development builds                            | Same in every build                                                                                                          |

On Linux with Wayland, the window manager decides where windows appear: restored windows, the tree window and the quick list may open in the middle or on the active screen, and docking does not work. Starting the browser through XWayland (`--ozone-platform=x11`) brings the positions back.
