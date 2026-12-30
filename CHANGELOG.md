# Changelog

What changed for users in each version. Versions before 1.0.0 were development versions, not published in the stores.

Patch versions that only polished the preceding release are grouped under one heading (for example "0.37.1 to 0.37.15").

## Unreleased

- "Ask before opening many tabs at once" now also asks before a window of another device or of a read-only list opens with more tabs than the limit, and before you move an open tab into a closed window that opens with all its tabs then. For a move, the question says that nothing moves until you answer. Before, these opened without a question.
- Tab by tab: when you delete several tabs at once, with the last open one among them, the next tab that stays now opens. Before, a tab could load that was deleted right after, or the window closed without a next tab. In the browser, closing the next tab right after it opened now brings the one after it too, however quick you are. Only after five in a row that close at once no other opens, so that downloads do not use up the window.
- Fixed: when you undo deleting the last open tab of a window worked tab by tab, the next tab, which opened for it, stays open and is in the tree once. Before, it was there twice: saved at its place, and open at the end of the window.
- The tooltips and the help for "Close all windows and keep them" and "Close all windows, keep them and quit" now say that windows under "Private windows" close too and are not kept. What the two do has not changed.
- Keyboard: Enter on a button of the quick list (the sort button and its menu, "Close") or on a button among the tabs of other devices and read-only lists now presses that button. Before, it opened the marked or selected window instead, or moved entries into it.
- The quick list at the toolbar icon now acts on the tab you are on. "This tab ›" has "Move to ›", "Add a copy to ›", "Close and keep" and, in a window worked tab by tab, "Delete without opening the next". Moving and copying show the same targets as "Move ›" in the tree, with a search.
- After "Move to ›" in the quick list you go along: the tab is active in its new window, which comes to the front. Undo brings it back and makes it active again. "Move ›" in the tree leaves the window you are in at the front, as before.
- In a window worked tab by tab, the quick list at the toolbar icon names the tab that opens next and has two new buttons. "Close and keep, open the next" keeps the current tab as a saved one, and "Open the next, leave this one open" opens the next beside it. Undo takes each back in one step; after the first button it opens the kept tab again and leaves the next one open.
- Tab-Bat says when a tab you move, copy or add is already in the target window. In the Tab-Bat window it does what you asked, and a notice offers "Keep only the older one": the older tab stays at its place and gets the note and the favorite mark of the other. The quick list at the toolbar icon and "Add link to" ask first. Settings → New and moved tabs → "Say when a tab is already in the target window" switches it off.
- The button that closes the current window and keeps it is now at the top right of the quick list, an X in a window symbol.
- "Show in Tab-Bat" in the quick list shows the tab you are on, not only its window, also when the window is collapsed in the tree.
- The right-click menu of web pages has only "Tab-Bat: Add link to ›" on links. "Add this page to" and "Move this tab to" are gone; both are in the quick list now. One setting under Settings → New and moved tabs, "Add entries to the right-click menu of web pages", switches the entry off; if you had switched "Add link to" off, it stays off.
- Duplicate tabs within one window: right-click a window in the tree and choose "Find duplicate tabs …", or select several windows to compare them together. The dialog also says which tab of the window each copy is, and with "Also compare with other windows" it shows the copies elsewhere in the list. "Duplicate tabs …" is now also in the ⋯ menu, and "Windows" at the top of the dialog picks one window or all.
- "Sort windows ›" has a switch "Favorites first, then named". While it is on, every order brings the favorites to the top, the windows with a name below them and the others last, and sorts within these three groups. "Group only, keep the order", which needs the switch, brings just the groups to the top. The switch is off at first, and Tab-Bat remembers it on this device.
- Duplicate tabs: Tab-Bat looks again right before it deletes. A tab that is on another page by then, or has a note, stays, and nothing goes if the copy to keep is gone. In a window worked tab by tab, the copy you are reading or have in the queue is suggested to keep.
- Fixed: when you close, delete or archive a window in Tab-Bat and one of its pages asks whether you really want to leave, and you stay, the window is back in the tree a few seconds later as it was, with a notice. Before, Tab-Bat no longer followed that window, and in Firefox Tab-Bat could stop responding altogether. If you choose "Leave" within a minute, the window is kept or goes to the archive, as you chose; one you wanted to delete then closes like any other window.
- Fixed: with Tab-Bat's page open as a tab in a normal window (from a bookmark or restored with the session, for example), the whole window disappeared from the tree as soon as you opened the Tab-Bat window, and Tab-Bat no longer followed its tabs. Now that window stays in the tree, and the Tab-Bat window opens on its own. When the browser starts and a tab already shows Tab-Bat's page, no Tab-Bat window opens in addition; and with "Open Tab-Bat when the browser starts" off, Tab-Bat no longer closes such a tab.
- Fixed: "Link open windows to saved ones", and importing a file whose windows are open, no longer separate a tab from its entry when its address has just changed. Before, the entry stayed behind as a saved tab with its note and the entries below it, and the open tab got a new one.
- Fixed: when you turn two entries around (the lower one goes above, with the other below it), another device no longer puts them back at the next sync. Update Tab-Bat on all your devices: one on an older version can still put them back.
- Fixed: a list deleted on one device and kept on another is no longer deleted again when the first device cannot reach one of its storage locations. The list comes back there, not loaded. Before, the question came again and again, or the list was deleted after a backup. The device that deleted the list needs this version.
- Fixed: when settings sync and the clock of one device is ahead, a setting changed on that device no longer undoes later changes of the same setting on your other devices. Update Tab-Bat on all your devices.
- Fixed: adding a backup, or importing a file with "Each into its list", no longer copies windows of a list that is read only or not loaded on this device into your default list. They are left out, and the message names the list. To get them back, set the list to "Active" and add the backup again. The list is then loaded at once. While that is still going on, Tab-Bat says so and asks you to add the backup again in a moment, so that no window is there twice.
- Entries can only be dragged within one Tab-Bat view. Before, an entry dragged from the Tab-Bat window over the side panel, or the other way round, was added there a second time as if it were a link from a web page. Now the other view refuses it, and the label at the pointer says why. Links from web pages and other programs can be dragged in as before.
- "Backup from a storage location …": when a backup is not encrypted although its storage location is, Tab-Bat now says so and asks before it adds it. This is normal for a backup from before the storage location got its key. Otherwise, someone without the key may have put it there. "Make private and remove from older backups" no longer encrypts such a backup when it takes the list out of it.
- The privacy policy and the help now say it exactly: when you switch on "Also search the text of pages", Tab-Bat reads the pages that are open at that moment, and then each page as it loads. Before, they named only the pages loaded later. What Tab-Bat does has not changed.
- WebDAV: a folder listing that the server sends broken no longer keeps Tab-Bat busy for minutes. If one folder there holds more files than Tab-Bat can read (at least 70,000), it now says so and what helps, instead of calling the data damaged.
- WebDAV: Tab-Bat now uses a folder listing only when it is complete. Any other answer, such as a login page or a listing cut off, counts as not read, and Tab-Bat tries again later.
- Firefox: an update of Tab-Bat no longer closes Firefox when the Tab-Bat window is the only one open. The update now waits until you open another window and its tabs have loaded. If you close Firefox before that, Firefox installs the update the next time it starts.
- Fixed: a storage location with encrypted files whose key file (`keycheck.json`) is missing no longer counts as empty, for example while a cloud program is still copying the folder. Tab-Bat says so, writes nothing there and offers to try again. It makes a new key there only when you choose it.
- "Create a new key for all devices …" first checks that every storage location can be reached and written. If one cannot, nothing changes, and the settings say which one. If one fails later, the new key stays on this device and is shown, and that storage location gets it with the next sync that reaches it.
- Before another key replaces the one a device has, Tab-Bat now asks and names the storage locations that use it. Before, entering the key of a further storage location replaced it without a question. It also asks before another server address replaces the one you have, if the files on that server need the key.
- When you take over settings from a file, the preview now names every storage location that is replaced, and says when files there still need the key this device has now.
- Fixed: a device's only copy of its key could be lost. This happened when the settings asked for a key and you connected an empty storage location without entering one: a new key was made in its place.
- Fixed: a device set to "None" no longer writes unencrypted files into a storage location that holds encrypted files whose key file is missing. And when connecting another folder fails, the folder before stays in use.
- Fixed: closing the settings while a key is being made no longer leaves you with a key you never saw. The settings show it the next time you open them.
- Fixed: a device that gets the key from another device with a comparison code now uses it for its other storage locations too, as when you enter the key, and switches the new storage location on. In both cases the settings now say which storage locations keep another key.
- "Start over" and "Replace everything with the import" now say before that everything also goes on your other devices when a storage location is set up, and name the lists.
- Fixed: "Start over" said "Deleted." even when the backup before it had failed and nothing was deleted. Now the settings give the reason.
- Fixed: if reading the browser’s windows fails during "Start over" or an import that replaces everything, your windows and tabs stay as they were. Before, the tree could stay empty with nothing to undo.
- The privacy policy and the settings now say how long automatic backups stay after "Start over".
- If your browser opens every window as a private window (Chrome with Incognito forced, for example by an organization), a saved window opens as one of the private windows. Its entry stays saved, and what you do in the private window is not saved. Opening the entry again brings that window to the front.
- When a private list no longer opens in private windows, its private windows close only after they are saved in the list. A window with a page that is not saved there stays open under "Private windows", and Tab-Bat says so.
- Private windows have their own undo history, with 30 steps each way. With an entry of a private window selected, Undo and Redo take back only what you did there, and both buttons show a small hat and glasses; else they leave private windows alone. Right after a change, Undo always takes back that change. While there are private steps, the history has two tabs, "Normal" and "Private", and "Clear this history" clears the one shown.
- Reordering and moving tabs within private windows, and merging one into another, can now be undone.
- Undo of a move between a private and a normal window brings the tab back as it was before the move, without pages you opened in it since.
- Fixed: redoing a deletion in a private window left the deleted tabs there as saved entries.

## 1.6.1 – 2026-12-30

- Settings → Data and devices → "Also sync these settings": the first checkbox, "Through Tab-Bat’s sync", is now saved when you click it. Before, it looked changed until the page was loaded again, but nothing was stored. Tab-Bat does not switch anything on or off for you, so please look at the checkbox once: it shows what really applies, also if you had switched the sync of the settings off here.
- "Update the entry", offered when the private window of a saved window closes, removes only tabs that opened in that private window and were closed there. Tabs that did not open there stay with their notes and favorite marks: the waiting tabs of a window that opens tabs one by one, and pages that cannot open privately. Tabs with a note, a favorite mark or "Open with the window" stay also when you closed them there, and so do tabs you dragged into another private window. A tab that went on to another page keeps its entry.
- Firefox: a tab you take out into a new window, by dragging it out of the tab strip or with "Move to New Window", now moves to its new window in the tree at once, also in private windows and with several tabs together. Before, it often stayed under its old window, and the new window was missing until you went to another window.
- Fixed: the first list of a device, made private before a storage location was set up, stays private when syncing starts, with its key and its other settings. In earlier versions it could become a normal list at the first sync. If you made your first list private before setting up syncing, check it in Settings → Lists. If it is no longer private, make it private again: Tab-Bat then removes it from the storage locations and sends it again with its own key.
- Fixed: when you make a list private or give it a new key while another device is syncing, that device no longer writes the list back into the storage location with the old key. Tab-Bat now checks again right before it writes. If a storage location was emptied, a device sends its lists there again one sync later than before. Update Tab-Bat on all your devices. If you made a list private in an earlier version while other devices were in use, a new key for it (Settings → Lists) removes anything left over from the storage locations.
- Fixed: a new key for a private list stays in use, also if you entered the list’s old key a second time on that device in the week before. In earlier versions the old key could come back without a message, and the key you had just written down did not open the list. If that can have happened to you, give the list a new key again in Settings → Lists.
- Fixed: a list made private on one device stays private when you enter its key on a device where it was still public and had been renamed, also if you use several storage locations. In earlier versions the list could become public again on all devices. Check in Settings → Lists whether your private lists are still private. If one is not, make it private again: Tab-Bat then removes it from the storage locations and sends it again with its own key.
- Fixed: if a storage location fails at the moment a private list gets a new key, the list stays open on that device, and the entries under the old key are removed at the next sync that reaches the storage location. One case remains: if another device renamed the list or changed its archive size in the meantime, still with the old key, the list locks on your device. If two devices give a list a new key at the same time, a third one can open it again: the key of the device that synced last counts.
- Changed: deleting or leaving a private list now closes its open windows, and the question says so first. If no other normal window is open, an empty one opens, so that the browser stays open. An empty window now also opens when you set a private list to “Read only” or “Not loaded”, which closes its windows as before. In earlier versions, the windows of a deleted or left private list stayed open under "Private windows" and could end up in a normal list after an update of Tab-Bat or a browser start. Private windows of a list set to open privately still stay open. If you deleted or left a private list while its windows were open, check your lists for them.
- The Tab-Bat server 1.3.3: an update of the library for live connections (ws 8.23.4), which fixes a flaw where messages sent in very small pieces could slow the server down, also without a valid token. Update your server to this version.
- Your own build for everyday use now goes into `local/out/chrome/dev` and `local/out/firefox/dev`, and `npm run install:chrome-stable` builds into `local/out/chrome/stable`, for the released state. In Chrome, load the new folder once with "Load unpacked" and keep the old entry; removing it deletes its data.

## 1.6.0 – 2026-12-23

New:

- A window worked tab by tab has a queue. "Queue ›" in the context menu of saved tabs opens them next or adds them at the end, and the queue opens before the window's order or chance goes on. The first tab shows "Opens next", the others their place as a number. Drag tabs onto a number, or right-click it, to change the order. "Clear queue" is in the context menu of the window. "Open this tab next" is now in "Queue ›". While a tab of the window is open, that tab stays the one you are reading, and the chosen one opens after it. The queue syncs, and a device on 1.5 opens its first tab and then goes on as before.
- "Open with the window" in the context menu of a tab, in windows set to "Open tabs one by one only" or worked tab by tab: the tab opens with the window like a pinned one, at its own place, without being pinned. It is never the next or a random tab, stays saved when you close it, and "Clean up" never deletes it. An icon in its row shows the mark, and a pinned tab can have it too, and then still opens with the window once you unpin it. Such tabs load with their window even with "Load only the active tab", unless you switch off "Also load tabs marked “Open with the window”".
- "Move to the archive" in the context menu of windows, open or saved, or dragging them onto the archive, puts them at its top as one undo step. With the keyboard, Ctrl+X on a window, then Enter, Ctrl+V or a click in the archive does the same. An open window closes with all its tabs saved. Name, favorite mark and everything in it stay, and the archive never deletes a window that has them. When it is full, its oldest window goes, and Tab-Bat says so; windows it has no room for stay in the list. "Move back to the list", an icon on each window in the archive, or dragging it out takes it back without opening it. It then stays in the list on all your devices.
- "Keep in the list" in the context menu of any unnamed window, open or saved, also for several selected ones: closed, it stays in the list with all its tabs on all your devices, like a named window, with a small mark in its row. The quick list shows it under its new heading "Kept, closed". An empty kept window goes when it closes; an empty named one stays. "Don’t keep in the list" switches it off, and "Move to the archive" takes it away. Every device needs this version, as a kept window closed on 1.5 goes to the archive.
- "Get missing titles" in the context menu of a window, a tab group or a selection gets the titles of saved tabs that show only their address. "Get title again" does it for a saved tab, "Get titles again" for the saved tabs of a selection. Tab-Bat goes through the pages in one muted tab in the background, so the websites are visited, the pages are in the browser's history, and its recently closed tabs get one entry. A page that leads to another address or shows only an error, a warning or "Just a moment..." keeps its title, with a notice. You can stop it, and one undo takes back all titles. It is not offered for private windows and private lists.
- Two experiments in Labs for getting titles. "Get titles: several pages at once" opens up to three pages at a time and asks first from 25 pages on. "Get titles: in a private window" opens the pages in a minimized private window, which leaves nothing in the history or the recently closed tabs, and needs Tab-Bat to be allowed in private windows. Pages behind a login usually give no title there. All private windows share one session, so it does not run while you have a private window of your own open.
- With the experiment "Tab by tab: the reading mark follows the active tab" in Labs, the tab you bring to the front of a window worked tab by tab takes the reading mark after a moment. When you close the window, its open tabs stay saved, and that tab opens first next time, then the queue. Pinned tabs, tabs that open with the window, empty new tabs and tabs opened in the background do not take it. With only one tab open, closing the window still counts as done.
- Dragging in the tree is easier: a label at the pointer says where the entries land, the spot between two rows is one place, the pointer further left picks the level at the end of a block, spots that take nothing are grayed out, collapsed entries open when you rest on them, and the list scrolls evenly at the edge. Settings → Appearance can show a preview or a placeholder where they land, and the window or entry they land in.
- The settings have a search at the top left. It finds settings on all pages by name, option or hint, also by a few other words ("dark" finds the colors). Enter or a click opens the setting on its page, the arrow keys move through the matches, and Esc clears the field.
- Larger icons, so Windows shows a sharper icon in the taskbar and other places at high display scaling.
- "Clear history" at the bottom of the undo history forgets all steps to undo and to redo, after a question.

Changed:

- A named window opened from the archive goes back there when you close it. "Keep in the list" now keeps it in the list for good and on all your devices. Named windows worked tab by tab and windows marked "Open at start" always stay in the list.
- Taking the name or the last mark from a window in the archive makes it the newest there, so it is not the next to go. "Clear archive" says how many of its windows have a name, a mark or a note before it deletes them.
- Undo steps without a name of their own say what was done, such as “Moved” instead of “Move”.
- Steps of private windows no longer count toward the 30 undo steps. They have 30 of their own.

Fixed:

- The archive no longer deletes a window that is open. This could happen after you took a window out of the archive (by naming it, for example), opened it, and then undid taking it out.
- Reordering open tabs in their window and merging open windows are undo steps now. Undo and redo move the tabs back open, without loading them again. Before, undo took back the step before instead.
- When a private window closes, its undo and redo steps go too, also from the history. A tab you moved between a private and a normal window can still be moved back.
- A tab group keeps its name and color when it moves to another open window, and undo pins a tab again that lost its pin by such a move.
- After a system crash or a power cut, nothing missing is deleted on your other devices any more. What had been synced comes back with a notice, also something you deleted shortly before. A device that uses a storage location keeps its identity; an old entry for it left in the list of other devices can be removed there. Changes that reached only one of several storage locations get to your other devices. A list whose name is lost is kept as the private list "Recovered list", which is not synced and in no backup, until a storage location brings the name back.
- A deleted entry no longer comes back when another device deletes or moves its neighbor at the same time. A device still on 1.5 can still bring such an entry back, and may show the entries after it at the end of their window or list. A window taken out of the archive, or marked there, stays whole when another device deletes it from its archive meanwhile; the device that deletes it needs this version too.
- A list you restore from a backup or import after deleting it stays, also on your other devices. Two devices that restore the same backup before they sync still get its entries twice, and a device still on 1.5 loses a list it restores. A window moved to another list, and a list set to "Keep all windows", reach your other devices with the next sync.
- Reopening a window with Ctrl+Shift+T brings it back as the saved window, also one closed with only one tab open (within 10 minutes, at its old place) and one of a private list with at least two pages. A window you open yourself with the same page stays a new one, and undo separates the two. Undoing "Window closed" after such a reopen keeps the window open in its list. In Firefox, a window that comes back at the start with only its pinned tabs is taken as its saved window, when exactly one saved window has those pinned tabs.
- At a browser start, a window is taken as a closed window of a private list only when it shows exactly the pages that were open there, at least two (one after “Close all windows, keep them and quit”). Tab-Bat says which window it recognized.
- Moves between private and normal windows: the old tabs no longer close first, so the browser no longer quits in the middle and loses a page. Tabs that do not open in the private window stay open where they were, and undo and redo work in both directions, with the saved tabs, notes and groups below what you moved. A whole window merged across opens its tabs there or, into a closed window, as "Open tabs moved into a closed window" says.
- When Tab-Bat's background does not answer for 10 seconds, Tab-Bat says so and connects again once it is back. Text you type in the tree meanwhile is kept. Anything else you did meanwhile is not done, with a notice. If the background stops while it works on a change, Tab-Bat asks you to check whether that change is there. When it cannot read its tree at the start, its windows say why. After an update, the Tab-Bat window comes back if it was open before, also with "Open Tab-Bat when the browser starts" off, without an empty window left behind.
- "Move to new window" works for a tab of a private window in Chrome: the tab moves into a new private window. Before, the browser refused it. The same goes for open tabs moved into a saved window that opens privately.
- Keyboard and screen readers: the focus stays in the tree after a context menu entry that moves or deletes, and "Move ›" says where the tab went. In forced colors you can see switches that are on, selected rows and where a dragged tab lands.
- Smaller fixes: a window with a tab group goes to the archive whole. Opening a pinned tab no longer reorders the others. A tab with a note or a favorite mark stays saved in a window worked tab by tab. "Open at start" set on a window opened from the archive works at the next start. A tab that goes to a blank page while Tab-Bat's background sleeps is saved as blank, no longer as its old page. The small window of "Find a target …" closes as soon as you pick a target. "Move to new window" leaves the tree as it was when the browser does not open the window. "This profile" keeps wide letters inside the colored square.
- Closing the settings right after connecting an empty storage location no longer leaves it half set up.
- The Tab-Bat server 1.3.2: built on Node.js 26.15.1, which fixes a critical security flaw where JSON sent to the server could crash it. Update your server to this version.

## 1.5.0 – 2026-12-14

- A window worked tab by tab has a reading mark. The saved tab that opens next shows "Opens next" in the tree (in a narrow side panel only its icon), and the mark moves on with each tab you finish. "Open this tab next" in the context menu of a saved tab chooses it yourself, as one undo step. When the window ends while you are reading a tab ("Close and keep", or the browser closing), that tab opens next time, also on your other devices.
- Deleting the tab you are reading in Tab-Bat puts the reading mark on the tab that opens in its place, as closing it in the browser does.
- Settings → The Tab-Bat window → This profile gives this browser profile a name and a color, for when you use Tab-Bat in more than one profile. Switched on, the name goes into the title of the Tab-Bat window, a strip in the color with the name sits at the top of the Tab-Bat window and the side panel, and the first letter in the color marks the toolbar icon and the icon of the Tab-Bat page. It is off by default, is not synced, and keeps name and color when you switch it off.
- The numbers at the top of Tab-Bat show the open tabs too: "4/25" beside a window icon means 4 of 25 windows are open, "23/4,233" beside a tab icon 23 of 4,233 tabs, with the open number in bold. Large numbers are grouped as your language writes them (4,233 or 4.233). Pointing at them, or a screen reader, says it in words, and the help explains it. They take less room in a narrow window or side panel than the old "2 open · 4 windows · 9 tabs".
- "Tab-Bat › Move this tab to ›" in the browser's right-click menu on a page moves its tab to a window or tab group, with the targets of "Add link to", as dropping it there in the tree does. The tabs below it in the tree come along, a closed window opens with it or keeps it saved as "Open tabs moved into a closed window" says, and undo brings it back. From a private window or a private list Tab-Bat asks first. Settings → New and moved tabs has its own switch, on by default.
- "Move ›" in the context menu of tabs and tab groups lists the same targets below its own entries: the targets used last, the favorites, the windows set to "Open tabs one by one only", "Open windows ›" and "Find a target …". A click moves them to the end of that window or group as one undo step. The targets used last are one list for "Move ›" and the browser's menus.
- With both "Add this page to" and "Move this tab to" on, the browser's menu on a page shows one "Tab-Bat ›" entry with both below it, instead of two entries each named "Tab-Bat: …".
- "Sort windows ›" also sorts the other way round: "By name (Z to A)", "By tab count (fewest first)" and "By last used (oldest first)". Windows without a name, and windows never in front on this device, come last in both directions.
- "Sort windows ›" says what it did in a short notice, which screen readers hear too, and says when the windows were already in that order.
- "Add link to", "Add this page to" and "Move this tab to" used in a private window ask their question in the Tab-Bat window when it is open and you picked a target in the menu, and bring it to the front. Closing the Tab-Bat window while it asks counts as no: nothing is added or moved.
- A small Tab-Bat window asks instead, as before, when the Tab-Bat window is not open, with "Find a target …", and when the target is gone by the time of the click. That holds also when only the side panel is open, because the browser does not move the keyboard there, so you might not notice the question.
- The undo history names the entries of each step, after what the step did: "Moved: “Work” and 3 more", "Renamed: “Holidays”", "Deleted: …", "Pasted: …", and the entries of a mark or setting such as "Mark as favorite: “Recipes”". "Sort windows" says the order. A long name is cut with "…" in a narrow history, so what the step did stays in view; the tooltip shows all of it. A step that names an entry of a private window or private list is kept in memory only, as steps that change such entries already were.
- Undo takes back a move of open tabs into another open window, by dragging too: the tabs go back where they were as they are, open, with their history and what you typed in them. A window emptied by the move closes without a step of its own, so the first undo brings it back with its tab. Undo also takes back a move into a closed window that keeps the tabs saved: they open again where they were. Before, such moves made no undo step.

- A window that shows only new tabs or blank pages no longer goes to the archive when you close it in the browser. It goes away, and undo brings it back. Windows of new tabs already in the archive stay there.
- A window you named or marked, one with a note, a saved or marked tab, or a tab group, stays as before. When its other open tabs are only new tabs, they go too, instead of to the archive as a window of their own.
- A saved window opens with the tab that comes to the front right away, and the other tabs open beside it. Before, it opened with an empty "New Tab" that closed again once the saved tabs were open, which on a slow computer looked as if a tab had been closed by mistake.
- A window reopened from the browser's history with half or more of its tabs open no longer lets a tab you open in it take a saved tab's entry. Before, closing that tab deleted the entry.
- In Chrome, a pinned tab stays pinned in your tree when you close it or its window. Before, the saved tab lost its pin, so the window opened again without it pinned. This was so since 1.0.0.
- In a window worked tab by tab, closing a pinned tab while only other pinned tabs stay open no longer opens the next tab in Chrome, as in Firefox.
- A window set to "Open tabs one by one only" opened from a read-only list or with "Open in a private window" pins its pinned tabs and brings its next tab to the front, as it does when you open it in your tree. Before, all its tabs opened unpinned, with the first in front.
- A window set to "Open tabs one by one only" and "Open at start" that has been through all its tabs no longer shows "You have been through all tabs of this window." at every browser start.
- A window set to "Open tabs one by one only" that you close and then bring back with undo opens with the tabs that were open, and so does one moved between private and normal windows after you agreed. Before, it opened with its pinned tabs and its next tab, so it showed other pages than before, or it stayed closed.
- "Ctrl+T puts the new tab: Below the current tab" works in private windows that were open before Tab-Bat's background woke or started, without choosing a tab there first. Before, the new tab went where the browser puts it.
- A tab that showed the Tab-Bat window's page and goes to another page is in the tree again at once. Before, it stayed out of the tree for 15 seconds, and a window closed meanwhile was saved without it.
- A tab or tab group you move from a private window into a closed window of a normal list, after you agreed, follows "Open tabs moved into a closed window" as other moves do: the window opens with the tab, or with all its tabs, or keeps it saved. Before, the tab always stayed saved there, and the same went for a move from a normal window into a closed window of a list that opens privately. A whole private window merged into a normal window does not follow the setting yet: its tabs stay saved there.
- A move out of a private window whose target is gone by the time you answer (deleted here or on another device), or that cannot go there any more, now changes nothing and says so: the tab or window stays open where it was. Before, the tab closed anyway, and if it was the last one in its private window, it was gone.
- "Make private and remove from older backups": a device where the list is private with its key and not loaded now cleans its own backups too, and a removal asked for on a device where the list is not loaded goes out to the others. Before, both waited until the list was loaded there, without a word.
- Settings → Lists says when this device's backups and exports hold none of a list's entries, because the list has not been active here. "Delete …" for such a list asks whether to delete it on all devices or hide it here, also for a private list, and no longer says that the backup made first keeps it.
- "Leave …" takes a private list's copy from what this device read of it while it was not active here, or from its entries kept here when those are newer. When this device holds none of its entries, it offers no copy, which would be empty, and says so.
- Following the active tab no longer switches off "Filter by state" or the search at the next tab switch. A tab they hide is not shown until you clear them (Esc or ✕).
- "Filter by state": its menu stays inside a narrow window or side panel; before, it was cut off on the left. It opens with the focus on the entry that is on, so Enter keeps the filter. Enter and Shift+Enter in the empty search field go through what the filter shows. In forced colors (Windows' high contrast) the button shows when a filter is on, and "Show active tab" when the tree follows.
- Settings at 320 px: "Where your backups are" and the "Setup …" button at the top wrap instead of making the page scroll sideways.

- In Firefox, a page Tab-Bat opens for a saved tab keeps its address and title while it starts loading, also in a saved window you close right after opening it. This holds also when its pages take long to load and you switch to another window or open a tab in it meanwhile. Before, it could show as a blank page for a moment, and if you closed it right then, the saved tab kept the blank page, or the window went away.
- In Firefox, closing a saved window while it is still opening no longer stops Tab-Bat. Before, Tab-Bat could stop saving and answering until you restarted the browser. If the browser has not opened a window after 15 seconds, Tab-Bat says that it is taking a long time and keeps the window saved. If the window opens later after all, the saved window takes it over, so no tab is there twice.
- In Firefox, the browser's right-click menu on a page or link shows all of Tab-Bat's targets when you open it just as Tab-Bat updates the menu. Before, it could show only some of them, or miss "Move this tab to", until you opened it again.
- In Firefox, Tab-Bat's small window of the browser's menus no longer shows up as a window in your tree, and undo right after answering there takes back what you did. Before, closing the small window became the newest undo step, and undo opened an empty window instead.

- The Tab-Bat server 1.3.1: when the server's backup folder cannot be read after a backup, the log no longer says a backup was written if none was made in that run because one of the same minute was already there.

## 1.4.0 – 2026-12-11

- "Sort windows ›" in the context menu of a list's head or a section heading puts the windows in order once, by name, by tab count or by last used. Each section is sorted on its own, notes move with the window above them, and the archive stays as it is. Undo takes it back. Windows that came since (a new browser window, one from another device) and the order of other lists keep their place. With the keys, Enter on “Sort windows ›” puts the focus on the first order.
- Undo of a window moved on the top level takes back only that move: windows that came since and order changes in other lists made since, here or on another device, keep their place. Before, undo put the whole top level back as it was, so a new window could land in the last section.
- Context menu with the keys: Enter or → on an entry that opens a list of choices (“Tab by tab ›”, “Move ›”, “Move all windows to ›” and the like) puts the focus on its first choice, and a screen reader hears the list's heading. “‹ Back”, ← or Esc puts the focus back on that entry; Esc closes the menu only from its entries. Before, the focus was lost, or in “Move ›” landed on a list to move into.
- Tree: "Filter by state" next to the search shows only open entries, only saved ones or only favorites. A window in that state shows whole, folded as it is, and folds and unfolds as usual, by mouse and with ← and →; of other windows only the tabs in that state show, with what they are in. Read-only lists and other devices' trees hide meanwhile. It works together with a search, which then finds only what the filter leaves. Esc in the search, or its ✕, clears both at once. The filter is not kept after a reload.
- "Tab-Bat: Add this page to ›" in the browser's right-click menu on a page: it adds a copy of the page to a window or tab group, with the targets, marks and questions of "Add link to", and the page stays open where it is. A page from a private window goes into a normal list only after Tab-Bat asks. Settings → New and moved tabs has its own switch, on by default.
- Lists new to a device arrive there as "Not loaded" instead of read only, also when you set up a new device: nothing of them is in the tree, and a locked private list among them gives no sync warning. Under Settings → Lists you choose which ones to load; loaded, a list shows everything. The storage location settings say so, and again right after a storage location, the server or a setup code is set up, with a link to Settings → Lists. Lists already on a device keep their status.
- Settings → Lists: "Make private", "New key" and "Make public again" are offered only for a list loaded on this device ("Active" or "Read only"), and work only once a sync has read it. A key change replaces the list in the storage locations with what this device has read of it. Before, using them on a list that was not loaded here emptied the list in every storage location. A key change that this device cannot send yet changes nothing in the storage locations; Settings → Lists says so next to the list and offers "Cancel key change", which makes the list here what the storage locations hold.
- A locked list stays locked until its current key is entered here, also through changes made to it on this device. While it is locked, "Make private", "New key" and "Make public again" are not offered.
- Lists that arrive later, after the device was set up, are said quietly: a notice in the Tab-Bat window says how many arrived as "Not loaded", with "Show" for Settings → Lists, and Settings → Lists says the same above the lists and marks their rows "New here". The note never names a list. Closing the notice, "Hide note", or choosing how such a list is loaded ends it for those lists. The link from the storage location settings to Settings → Lists now puts the keyboard focus on the Lists heading.
- The side panel shortcut (Alt+Shift+S) closes the panel again when it is open in the current window, as it already did for Firefox's sidebar. Its description in the browser's keyboard shortcuts says so too.
- The settings' texts on private windows name every case in which something of them is stored, as the privacy statement does: a window you keep in a list, the windows of a private list that opens them privately, and a link or page you add from one after Tab-Bat asks.
- Quick list (in the Tab-Bat window and the toolbar popup): the one-by-one mark and the private mark have names for screen readers, windows that work tab by tab show the tab-by-tab mark, and the tooltip of a closed one-by-one window says what a click opens (its next tab, a random tab, its pinned tabs, or nothing).
- "Open at start" can mark a window set to "Open tabs one by one only": at browser start it opens with its pinned tabs and, tab by tab, its next tab, as opening it by hand does; its other tabs stay saved. Without pinned tabs and without tab by tab it stays closed. A window the browser brought back itself is not opened again.
- A window set to "Open tabs one by one only" opens with its pinned tabs (its start tabs) and, if it works tab by tab, with its next tab, wherever you open it: a click, Enter, the context menu ("Open with the next tab", "Open with a random tab" or "Open pinned tabs"), the quick list, the address bar, "Open in a private window" and a read-only list. Before, it did not open at all. Without pinned tabs and without tab by tab it still does not open, and the notice says to pin tabs to open them with the window. Tab by tab never picks a pinned tab as the next or a random one, and in order, after the last saved tab, it goes on from the top with the note "Back to the top of the window" (before, it went backwards).
- Tab by tab: when the tab in front closes beside several open tabs, the window's rule brings its tab to the front also when the close woke Tab-Bat's background after a quiet while (before, the browser's choice then stayed). A tab you just left and close right after no longer takes the focus from the tab you went to.
- "Make private and remove from older backups" counts the daily backups a sync running at the same moment cleaned for it. Before, the message could say fewer backups were changed than were, or that no older backup held the list, when the sync had just taken it out of the storage location.
- While entries are on the move (Ctrl+X), and while any other notice shows at the bottom, the row or list head the arrow keys reach comes up above the notice instead of lying under it; that holds for the head of an empty last list too, and for the row with the focus when a notice comes over it. The page has room below its end for a taller notice in a narrow window. The notice of a move names a list's head as a place to choose when the lists' heads show.
- Lists' heads: as the target of a drag or a move, a head is marked with a line in the drop colour, as a window is, not only grayed. Home and End on a head go to the first and the last row or head of the tree.
- Undo history: in a narrow window (320 px, or a side panel at 200 %) it stays inside the page, without the page scrolling sideways and without cutting off the times. A step that comes from another Tab-Bat window while the history is open no longer changes what the row with the focus or under the pointer undoes: the row stays with its step. The arrow heads of the timeline show as arrows in Windows high contrast too.
- Import: a private list opened with "Open" starts with its windows not chosen, like everything in the dialog (before, they were chosen at once, so that opening a list to look into it put it into the import); a click on its checkbox chooses them all. After "Open" opened the last private list, the focus goes to that list's checkbox instead of being lost, and screen readers hear how many lists and windows were opened. "Import into" and the buttons at the bottom no longer make the dialog wider than a narrow window.
- The counter in the toolbar ("1 open · 3 windows · 62 tabs") takes a line of its own below the buttons where it does not fit beside them, instead of wrapping to three lines and being cut off at the end.
- The question of "Make private" names what each of its two buttons does in a paragraph of its own, with "the removal cannot be undone" first under "Make private and remove from older backups"; its three buttons wrap in a narrow window instead of being cut off.
- Fixed: single tabs opened from another device's tree or from a read-only list could land in a private window, and in Firefox nothing opened when the Tab-Bat window or private windows were the only ones open. They now open in the normal window used last, or in a new normal window when there is none. When some or all of them cannot open, a notice names the tab or says how many.
- Fixed in Firefox: "Lists in the settings …" and the other links to a part of the settings did nothing when the settings were closed and the Tab-Bat window was the only window left. The settings now open in a window of their own, and never in a private window.
- Fixed: right after a window reopened from the browser's history was linked to its saved window, a tab you opened in it with the address of one of its saved tabs took that saved entry, and closing the tab deleted the entry. Now such a tab gets an entry of its own.
- The sync mark in the Tab-Bat window tells screen readers which storage location has a problem, and also when a second one starts failing while the first still fails.

- "Make private and remove from older backups" keeps its promise in more cases. A storage location that is switched off while it waits stays in the job (Settings → Lists shows "waiting for …") and is cleaned once it is on again; only removing it takes it out. A list deleted or left on this device is still taken out of the backups that waited, and Settings → Lists says so below the lists; a list made public again drops what waited at once. With encryption on and the storage key not on this device, nothing counts as done until the key is back. After a sync, only storage locations whose part of it worked are cleaned, and one whose key was changed on another device, whose backups from this device still open with the key here. A removal asked for during an earlier private time of the list, while a device had the list as public, no longer cleans that device's backups when the list is made private again without asking for it; one that could not be noted is looked at again with the next sync, not only when the list changes.
- A list locked on this device because it was made private or given a new key on another device stays locked through syncs that do not reach the storage location holding its private description (one that does not answer, or a quick sync with the server alone), until a newer description this device can open arrives (the list made public again) or its key is entered. Before, the lock came and went with the storage locations a sync reached: in the syncs without that one, the list counted as unlocked, its changes from other devices were read with the wrong key, and its changes from here went into the other storage locations sealed with the storage key only. A list deleted on this device while locked is deleted only here: its deletion no longer goes out as a public one, which a later sync put over the private list in the other storage locations, and it never goes out later either. Once the list can be opened here (its key entered, or made public again), it arrives here again. The lock texts in Settings → Lists and the help now say how to get past a lock when the key cannot be entered: set up the storage location that holds the private list on this device too, or, if the list is active here, copy its windows into another active list (without its archive); a read-only list shows its entries again once it is unlocked. A list that was locked before this update is held from the first sync that reaches that storage location; until then, one more sync without it can unlock it as before.
- Backups with a private list, and "Remove from older backups": in a damaged backup, a window of the list that names the top of the tree as its place but is not listed there is now sealed or taken out with the rest of the list, with everything below it, and so is an entry below one of the list's windows that the window does not list, and a window of the list that hangs nowhere (no place, or one that is not there). Before, such entries stayed in the backup in the clear.
- Sync: a list made private while a sync was running no longer sends what was added to it right after (such as the windows put into a new private list) with the storage key only, or in the clear when the storage location is not encrypted; the next sync sends it sealed with the list's key. The same holds for a private list given a new key during a sync (what was added went out sealed with the old key) and for a list made public, and a sync no longer writes the list's name in its public description once it was made private meanwhile. The device's note of its open windows also leaves out the windows of a list made private just before it was written. "Remove from older backups": a list made public again while its older backups are being cleaned keeps its copy in the storage locations not cleaned yet.
- A read-only list locked on this device (made private or given a new key on another device) stays shown as it was last synced here after the browser starts or Tab-Bat's background starts anew, from the first sync after the start on (also one that reaches no storage location); before, it disappeared from the Tab-Bat window until it was unlocked. The same holds for a read-only list a sync cannot read for a while (its description not readable), and for every read-only list while no storage location can be reached after a start. A list that was active here when it was locked and is set to read only afterwards shows its entries as they are on this device, with the changes made while it was locked. A list made private on another device that is public here can have its windows copied into your lists from there; the lock texts in Settings → Lists say so.
- Sync status: a locked list no longer hides another problem of the lists. The lock and, on a line of its own, packs that wait or a list that failed are both said, in the settings, on the sync icon and on the toolbar icon; before, the other problem showed only once the lock ended.
- Sync: a sync no longer starts while a "Remove from older backups" run asked for during a quick sync with the server is still going on, so that the sync's daily backup and the run's removal of leftover backup parts never work on the same backup at once.
- A saved window that was only partly open when it closed (three tabs open of ten, the rest saved) is found again when the browser brings those tabs back: after a restart that counted the window as closed, when it is reopened from the browser's history, and with "Link open windows to saved ones". A window is now also known by the tabs that were open when it closed; before, three of ten were less than half, and the window came back as a new unnamed one beside the saved one. By itself this takes at least two of those tabs (a window reopened from the history must show exactly them); a window that had only one tab open comes back as a window of its own, and "Link open windows to saved ones" links it. Matching a new window also costs much less in a large tree.
- Tab by tab, in a window kept open by a pinned tab: a tab you close no longer comes back as a second, open-looking entry when the next tab opens (seen in Firefox). Before, closing the next tab then opened nothing, and when the window closed, the closed page stayed in it as an extra saved entry, so that Undo showed it twice.
- Diagnostic log: the browser tab group ids of private windows are replaced like their window and tab ids, also where a normal tab has the same number. `links` names each window as `{ node, window }`, so that a private browser window is taken out there too. An error is named only by its kind everywhere.
- The Tab-Bat server 1.3.0: a backup that fails is tried again an hour later, then after two, four and so on hours, never later than it would have come anyway, instead of only at the next time (a day by default); a backup that was written counts as written also when something after it fails. `stats` lists each of the server's backups with its size, so that a sudden drop (an emptied database being backed up) is seen before the good ones rotate out, and counts the devices' backups, not their files (a large backup lies in several). The README says how much room the backups need while one is written, what happens when the disk is full, and that the server answers nothing while it writes one.

- The texts of the extension, its help, the store listings and the website are rewritten in plain, short sentences; what they say stays the same.

## 1.3.0 – 2026-12-09

- Diagnostic log: every entry writes ids in full (before, some entries shortened a list's or a device's id to its first 8 characters) and names each kind of id the same way (`node`, `list`, `member`, `place`, `window`, `tab`, `group`; counts as `tabCount` and the like), so that entries match each other and the tree in the saved file without guessing.
- Undo history: a button beside Undo and Redo opens the steps that can be undone (above the line "Now") and redone (below it, grayed), each with its name and how long ago. A click undoes or redoes every step up to it at once, with one notice; Ctrl+Z and Ctrl+Y work as before.
- Tab by tab: the next saved tab opens only when the window's last open unpinned tab closes (in the browser or in Tab-Bat). A tab the page or you opened beside the current one just closes; before, closing it opened the next tab while the current one stayed open, so two were open. Pinned tabs stay: with only pinned tabs left, the window stays open and the next tab opens in it. When the active tab closes while more than one other tab stays open, the first open tab ("the next one") or a random one ("a random one") comes to the front, never a pinned one. The menu entries say so: "After the last open tab: open the next one" / "… open a random one".
- Chrome: "Tab-Bat: Add link to" saves the link with its label from the page (its title or text, or that of the link beside it with the same address, such as a video title next to its picture) instead of its bare address, as Firefox already did. Chrome holds two more permissions for it, `activeTab` and `scripting`, without an install warning.
- Import: the windows of a Tab-Bat export or backup are listed under the list they come from, by its name, each list with a checkbox that chooses or leaves all its windows (mixed when only some are chosen); filtered, it takes the windows that show. An encrypted private list shows as "Private list" without anything from inside until its key opens it. A key that does not open a private list no longer drops that list from the import: it stays, to be opened with another key or left locked. Lists opened one key after the other each keep the key that opened them, also when a later key is wrong.
- Import: a CSV file (a header line such as `url,title`, then `address,title` lines) is refused instead of read as a list of addresses with the rest of each line glued to the address.
- A Tab-Bat server on this computer (`localhost`, `127.0.0.1`) keeps its live connection while the computer is offline, and coming back online connects to a server at once instead of at the next round.
- Session Buddy import: at the import's size limit, a tab whose tab group no longer fits goes into its window instead of into the tab group before it.
- Context menu: a grayed-out entry ("Unload tab" for the active tab, "Open in a private window" without the right to private windows in Firefox) shows its reason under its label instead of only on hovering; the arrow keys reach it and screen readers read the reason; choosing it does nothing. "Keep in the list" is offered for a selection too, for the windows opened from the archive among it. A click on the mark "From archive" hits it within at least 24 px of height.
- A window opened from the archive: "Close and keep" on a tab group of it now keeps it in the list, like every other "Close and keep", instead of sending it back to the archive when the group held its open tabs. Worked through tab by tab, it is a normal window: a closed tab goes, as in any such window, instead of staying to be opened again.
- Chrome: a tab opened without loading whose page answers at another address (a redirect) keeps the title of its entry instead of showing the bare address until it loads.
- The Tab-Bat server 1.2.0: the server backs up its database by itself, once a day by default, into `backups/` next to its data (`/data/backups/` in the Docker image), and keeps the newest seven; it deletes only backups it wrote itself. `BACKUP_EVERY_HOURS` (`0` switches it off) and `BACKUP_KEEP` set how often and how many; a value that does not fit stops the server with a message. A backup that fails is written to the log and tried again at the next time, and the server goes on. The backups do not count against `MAX_DATA_MB`; they take about the size of the database times `BACKUP_KEEP`. `stats` names the newest one.
- The Tab-Bat server 1.2.0, its automatic backups after the machine's clock was wrong: backups named in the future (written while the clock was ahead) are neither counted among those kept nor deleted until that time, and the log names them once, so a new backup is no longer deleted the moment it is written; a clock set back while the server runs no longer holds back the next backup until the clock reaches its old time. A backup whose older ones cannot be removed afterwards is logged as written, not as failed. The backups can be read by the server's user only, and `stats` says when their folder cannot be read instead of ending with an error.
- A tab whose title only shows its address (a page still loading or without a title, or in Chrome a tab opened without loading that was unloaded before its page answered) no longer replaces its entry's title with the address: the entry keeps its title until the page brings its own.
- Making a list private (Settings → Lists) offers "Make private and remove from older backups": it also takes the list out of this device's automatic backups, pinned ones too, at once, and out of this device's daily backups in the storage locations, keeping the rest of each backup. A storage location that cannot be reached, or a backup there that could not be written, is tried again with every sync, also after a restart, until it is done, each storage location on its own: one that is away holds back no other; until then Settings → Lists shows "Removing from older backups: waiting for …" at the list. The request travels with the list, sealed with its key, to your other devices that have it, and each of them does the same once with its own backups when it next syncs. It cannot be undone; backups of devices with an older Tab-Bat and the files in the download folder stay as they are. Afterwards a message says how many backups changed and what still waits.
- The toolbar icon shows "!" when the sync needs attention (a storage location failed, also while Tab-Bat tries again), so that it is seen with the Tab-Bat window closed; on by default, in Settings → The Tab-Bat window. There, the icon can also show the number of open tabs (off by default; private windows count only when Tab-Bat shows them). A "!" comes first. While it shows, the icon's tooltip says what needs attention: a failed save, or what the sync icon in the Tab-Bat window says, one line for each storage location with a problem (by its kind, never an address): what failed and since when, and whether Tab-Bat tries again. The click stays as it is.
- "Close the browser's empty start window" leaves the window open when Tab-Bat's window or the first marked window takes more than five seconds after the start: the new tab may be in use by then.
- Recognizing windows (at the browser's start, after an import, "Link open windows to saved ones", a window another program opens): one rule everywhere, which weighs a page open in many windows less than a page only one window has, and links a window only when its match is clearly better than the next one. A small window that shares a page with a larger one (for example a new tab and one page) is no longer taken for the larger one, and tabs no longer move between them; where two saved windows match equally well, neither is linked: the open window is added and both stay as they were. A window of only blank pages (a new window with only a new tab) is never taken for a saved window, also not for one that held only a new tab; at the browser's start, such a window that was open when the browser ended still comes back as itself. "Link open windows to saved ones" no longer links a window by a single page in common: it uses the same rule as the browser's start (a new window with two pages of a saved window of nine stays apart), and its notice says how many windows were linked and how many open windows were left without a clear match.
- Very large lists sync and back up to every storage location: a snapshot or a daily backup larger than a storage location takes in one file (a Tab-Bat server takes 4 MiB per file by default; a WebDAV server may refuse large files) is stored in parts instead of failing there. Only such a file is split; what fits stays one file in the format before, so devices on older versions keep syncing with it (they skip a split one, which they could not store or read before either). A part missing or damaged makes the whole snapshot or backup count as not there, never half of it. "Backup from a storage location …" reads the parts along; "Import …" takes such a backup picked together with its parts (`<time>.part1-….json`, `.part2-….json` …).
- Moving without dragging (Ctrl+X): a list's head takes the entries, as dropping them there does: a click on it, or Enter or Ctrl+V with it focused, puts them at the end of that list. An empty list, which has no rows to place them next to, had no place for them before. Out of a private list it asks first, as the other ways of moving do; one undo takes it back.
- Tabs put on a list's head, dropped there or pasted after Ctrl+X, go into a new saved window at the end of that list, also of an empty one; before, nothing happened. Open tabs open that window with them, or close and stay saved there, as Settings → New and moved tabs says for tabs moved into a saved window; Ctrl (⌥ on a Mac) while dropping copies them as saved tabs. Out of a private list, or between private and normal windows, it asks first as every move there does, saved tabs too; one undo takes it back, and redo puts it there again (out of a private list after the same question).
- A list made private on another device is now locked on a device without its key, as it should be, also when one storage location still holds the list as it was before (it was away then, or only this device uses it). Before, such a device kept the list as a public one and failed on each of its new changes with "wrong key" in every sync, and the sync icon said that some changes from other devices could not be read yet.
- Making a list private or public, giving it a new key or renaming it is now newer than the list's last change also when that came from a device whose clock is ahead. Before, such a list made private could stay unlocked on a device without its key (as above), and a list made public could turn private again with the next sync.
- "Make private and remove from older backups": a daily backup stored in parts that was written again without the list no longer leaves its earlier parts in the storage location when deleting them failed or the browser stopped in between. The storage location now waits ("Removing from older backups: waiting for …") until they are deleted, instead of counting as done while the earlier parts, which still held the list, stayed until the backup was too old to keep.
- A list locked on this device (made private or given a new key on another device, with no key for it here) shows where sync problems show: the sync icon in the Tab-Bat window and the toolbar icon show "!", and their tooltips say that a list is locked and that its key goes in Settings → Lists. Before, the sync showed green while the list was not synced. The click on the toolbar icon stays as it is. A locked list set to "Not loaded" on this device (also by hiding it) gives no warning: on a device where it was public, entering its key was the only other way past it.
- Settings → Lists: a list locked because it was made private on another device now says so, instead of saying that its key was changed, and says that this device's backups and exports hold it readable (it was public here) and that, once its key is entered, a removal from older backups asked for on another device cleans them too. Before, it said that they kept it sealed.
- Settings → Lists, after "Make private" or "New key": the key and its warning come into view and take the focus, and the warning "Write this key down …" wraps instead of being cut off on one line (since 1.0.0). The result of "Make private and remove from older backups" shows right below the key too, not only at the end of the section.
- The arrow keys stop on the lists' heads as on rows, also on the head of an empty or folded list; ← and → on a head fold and unfold its list. Ctrl+V of a text (addresses, Markdown) with a head focused pastes at the end of that list, as Ctrl+V of entries moved with Ctrl+X already did.
- Windows marked "Open at start" open one after another, each saved before the next: a stop in between no longer leaves the earlier windows' tabs twice in the tree, and the tree answers while they open.
- An unnamed window of a section marked "Open at start" that was emptied goes when it closes, instead of staying as an empty saved window.
- Making a list private with "Make private and remove from older backups" leaves a Tab-Bat server's own backups of its database as they are, and the texts now say so; the server's README says what such a backup holds (also lists deleted or made private since) and how to be rid of it at once.
- Help, in a narrow window: the browser's address for its shortcuts (`chrome://extensions/shortcuts`) wraps instead of pushing the help sideways with wider fonts.

## 1.2.0 – 2026-12-07

- Tab by tab: when closing the last open tab takes the window along, the window's row and its sticky head show "Opening the next tab …" with a small turning ring (standing still with reduced motion), and the next tab's row shows "Opens in a moment", until the window opens again with the next tab. Following the active tab brings that next tab into view and stays with it meanwhile instead of jumping to another window.
- Firefox: WebDAV and a Tab-Bat server at an address with a port (such as `http://192.168.1.5:8080`) now sync. Tab-Bat now asks for access to the address's server name on any port, as Firefox lets no request through with access limited to one port. Where only such access is held from an earlier version, the storage location says so; "Save and connect" there asks for the new access. Nothing is deleted meanwhile. Chrome keeps the access it has.
- Chrome: opening or closing the ⋯ menu in the Tab-Bat window, or clicking into the search, no longer scrolls the tree up by about half its height (since 1.0.0).
- A tab the browser replaces with a new one (Chrome does so when it unloads a tab, for "Open without loading" or its memory saver) no longer appears twice in the tree: its entry keeps its place and nesting, and no second entry stays behind as a saved one after closing.
- Chrome: a window whose only tab Chrome unloaded while Tab-Bat's background was idle no longer appears twice in the tree, once as a saved window with its name and once open without it: it stays one open entry with its name and marks.
- Developer menu: a range of what is new now shows its news up to where it ends, also of a milestone past the version running, to see news before their release; after a real update the line still ends at the version running.
- Import from OneTab and Session Buddy: OneTab's list ("Import / Export URLs" there, one `address | title` per line) can be pasted into the tree or picked as a text file in ⋯ → "Import …", and so can OneTab's HTML export; each group becomes a saved window named like the group, with the titles of its tabs (a group copied from OneTab brings its title and note along; the HTML export also tab notes and indented tabs). Lines that are no address are skipped and counted, also in the notice of a paste. A file with a plain list of addresses comes in the same way, a window per block of lines. The import also reads Session Buddy's JSON export: collections become sections, their windows saved windows with their names, tab groups gray groups (windows of collections without a title first, outside any section); tabs from private windows stay out. Addresses that run code are skipped, as in the bookmark import, and so is Tab-Bat's own tree window when OneTab or Session Buddy saved it.
- The import in the ⋯ menu is now called "Import …", as it reads more than Tab-Bat and Tabs Outliner; a file it cannot read is refused with a message that lists every format it reads.
- Fewer entries on the browser's error page of the extension: the Tab-Bat window no longer reports "ResizeObserver loop completed with undelivered notifications" or Svelte's "assignment_value_stale" (from the keyboard shortcuts shown in what is new), and while the computer is offline Tab-Bat no longer tries the live connection to a Tab-Bat server, each failed try of which the browser lists as an error (it still tries while the server cannot be reached: after the first few tries, about every two minutes).
- At browser start: "Open at start" in the context menu of windows and sections (a power-button mark in the row; "Don't open at start" takes it off) opens those windows, and the saved windows of a marked section, when the browser starts, after recognizing the windows the browser brought back itself, so nothing opens twice. The mark is the choice: no setting to switch on. A marked window, and every window of a marked section, stays in the list when closed, so that it opens at the next start too; the mark stays on this device (not synced, not taken over by an import, a restore or a copy). "Close the browser's empty start window" (Settings → The Tab-Bat window, off by default) closes the one window with only a new tab the browser starts with, as soon as the Tab-Bat window or the first marked window is open; nothing closes while other windows are open, nor does a window opened later. Both only at a real browser start, not when Tab-Bat is re-enabled or updated while the browser runs, and without waiting seconds after the start: the browser has brought its last session back before Tab-Bat runs. The tree says it the first time, with a button to the setting.
- A window opened from the archive (one tab or all) shows "From archive" and a dashed frame, and goes back to the top of the archive with all its tabs when it is closed, instead of staying in the list as a saved window. A name, a favorite mark, a note, another tab or moving it make it a normal window; "Keep in the list" (context menu, or a click on the mark) and "Close and keep" keep it whole in the list, like a named window. For the moment after it is closed, until it is back in the archive, it keeps its look with "Going to the archive"; any other window just closed shows what becomes of it ("Going to the archive", "Stays in the list", "Open tabs to the archive", "Saved entries stay" or "Closing") with the same dashed frame.
- A moon in a tab's row marks an open tab that is unloaded, also one the browser's memory saver unloaded; screen readers hear "Unloaded". "Unload tab", "Unload tabs" (a window, a tab group, a selection) and "Unload the other tabs" in the context menu unload tabs; the active tab stays loaded, and so do tabs that play sound unless one is unloaded alone.
- "Open without loading" in the context menu opens a saved window with only its active tab loaded, the others unloaded with their titles and icons kept in the tree (Firefox shows the titles in its tab strip too), a saved tab of an open window behind the active one, or the tabs of a saved tab group of an open window. Settings → Clicking and opening → "When a saved window opens" makes it the default for windows; the menu then offers "Open and load all tabs". Pinned tabs, new tab pages and addresses that are not on the web still load. Chrome cannot open a tab unloaded: there the tabs start to load for a moment before they are unloaded, and the setting says so.

## 1.1.0 – 2026-12-04

- The help's part "Safety net" says what is stored in this browser and what goes to a storage location, which permissions Tab-Bat always holds, which it asks for only in the click that needs them (also when taking over settings from a settings file, a setup code or another device) and that switching a feature off gives its permission back; it links to the privacy policy.
- Settings: a section with a changed setting ends with "Reset to the defaults …", beside "More about it in the help"; the question lists what goes back ("Animations: Off → As the system says"). In the backups section it also switches off the backup into the download folder. Advanced → Reset settings stays for several sections at once and now does the same: it also resets the backup into the download folder, and switching off "Also search the text of pages" or the download backup gives back their access as their switches do, the storage locations keeping theirs. The language and the download backup on the settings page show a reset at once.
- "Forget this storage location …" in the section of each storage location (local folder, WebDAV, Tab-Bat server) and "Forget all storage locations …" at the end of Settings → Data and devices make this device forget them for good, after a question: address, login, token and folder, status, times and the browser's access for the address go; nothing in the storage location itself is deleted, and the lists on this device stay. Every section on the page shows it at once, and a confirmation still awaited from another device ends. Connecting again later works as on a new device (the address, then the key). The key stays unless "Forget all" is told to remove it too, which first shows it; if another storage location was set up meanwhile (in another settings tab), it says so and forgets nothing. With every storage location already forgotten one by one, "Remove the key from this device …" there removes it the same way.
- With a very large tree (hundreds of windows), collapsing or expanding all windows, deleting many entries, an undo of such a step and a sync round that brings many changes no longer freeze the tree for a second or more; the tree takes all of them in at once.
- With several lists, the sticky window head at the top of the tree no longer stays over the head of the next list after a quick scroll; it hides as soon as that list's head reaches it.
- Ctrl+A in the tree widens step by step: the whole window, pressed again its list, then all lists that are not private, then also the private lists, then also the private windows, then everything with the archive (on the head of a list it starts with that list). Only what the tree shows is selected. Pasting into another list what Ctrl+C or the context menu copied out of a private list or the private windows asks first, as copying out of them does, and so does an undo or redo that would take entries out of a private list, also one made private after the step. A move of private and normal windows together into a list closes and reopens only the ones that change between private and normal; normal windows stay open, and one undo takes the whole move back (before, such a move could not be undone).
- Shift+click (or Shift+Enter) on "Show active tab" switches "Follow the active tab" on or off; while the tree follows, the button is highlighted with a bar under its icon and its name says so, and screen readers hear each switch.
- Screen readers hear what a click in the settings did (taking settings over, forgetting a storage location, connecting, resetting, the "Copied" of a key) and what "Backup from a storage location …" found, and the focus goes to that line when the button it was on goes away. The link in the small "Add link to" window wraps instead of being cut off.
- Firefox: a box in a tab's row marks a tab that is in a container, open or saved (the tooltip says "In a Firefox container"; it does not name the container).
- The help can be searched: Ctrl+F in the open help goes to a field at its top that shows only the parts with a match; Enter goes to the next match. Ctrl+F no longer reaches the tree's search behind the help, and no key acts on the tree while a dialog is open.
- Context menus open towards the side with room and stay inside the window, also in the narrow side panel; long entries (such as the "Tab by tab" choices in German) wrap instead of being cut off.
- "Close the other tabs and keep them" in the context menu of a tab (Shift+Backspace in the tree, not on a Mac; a browser shortcut can be set): every other open tab of the window closes and stays saved in its place, pinned ones and those in tab groups too, while the selected tabs stay open. One undo opens them all again. Not offered in private windows.
- In the help, the explanations of open, saved and archived entries and of the clean-up stand in one column again, and below their terms in a narrow window; two of them had squeezed the others into a sliver.
- In German, Firefox's containers are called „Tab-Umgebungen“, as in Firefox itself.
- Each storage location's status, in the settings and at the sync mark in the tree, shows when a round runs ("Syncing …"), the time of the last successful round ("Last synced 10:45") and, for a problem, when the last attempt failed and that Tab-Bat tries again (not for a problem only you can solve, such as a wrong login or token or a full storage location) ("Trying again …" while it does). The problem goes away once a round gets through, and changing a storage location's settings starts a round at once. Screen readers hear a problem when it comes and when it goes.
- What is new: after an update to a new milestone (from 1.1 on), a slim line at the top of the tree, which stays in view while the list scrolls, says once what is new ("New in 1.1: …"); "More" lists the news with links to the help, × hides the line. Patch versions and a fresh install show nothing; it comes once on each device.
- The help's part "Reporting bugs" links to Tab-Bat's issues on GitHub.
- "Tab-Bat: Add link to ›" in the browser's right-click menu on a link puts the link into a window or tab group: the targets used last, the favorites, the windows set to "Open tabs one by one only" and the open windows, or "Find a target …" in a small Tab-Bat window. A window open here gets the link opened in the background; a closed window, one opening tabs one by one only or a saved group gets it as a saved tab. Each window and group shows its number of tabs. A link from a private window goes into a normal list only after a question, and the menu marks its targets ⚠. In Firefox the link goes into the container most of the target's tabs are in. Settings → New and moved tabs turns it off and sets how many targets used last it shows. Tab groups can be favorites now, too; a favorite group keeps its window when it is closed. Chrome asks for no new permission warning ("contextMenus").
- What is new in every version, at any time: the settings page "What is new" (after "Keyboard shortcuts") and "Show what is new" in the help's part about the controls list it grouped by version, newest first, with the same links into the help as the line after an update. Reading them there changes nothing about the line after an update.
- A hidden developer menu for testing: seven clicks on the version number in the settings open it on this device (in a test build it is always there). It shows the line of what is new as after an update for chosen versions (with sample news of two made-up versions, if wanted), runs the setup again, shows each storage location's state and lets one fail for a round, makes the automatic backup or the one before an update, counts what each list holds, and fills a test list with many windows and tabs (up to 1,000 windows and 20,000 tabs). It shows nothing the settings do not.
- "Move all windows to ›" and "Copy all windows to ›" in the context menu of a list's head move or copy all its windows (with their sections and notes) to the end of another active list, as dragging them all onto that list's head does: open windows stay open and go along, copies are saved entries, the archive stays with its list. A window's "Move ›" now lists the other active lists too, and "Copy into list ›" copies it there; the same for several selected windows. Out of a private list it asks first, as dragging does; read-only lists offer neither. Hundreds of windows go in one step, undone with one undo, and the tree takes them in at once. Deleting a list points to it for keeping its windows.
- Taking over settings with "Also search the text of pages" on (from a settings file, a setup code or another device) now asks the browser for the access to all pages it needs, in the same click, also when the setting is already on here but the browser does not hold that access (as after taking settings over with 1.0.0); before, the setting was switched on without it and no page text was read. Refused, or not really given though the browser said so, the page search stays as it was and the page says how to switch it on later; the other settings are taken over.
- Connecting a storage location (folder, WebDAV or Tab-Bat server) that other devices already use asks for its key right there, and says where to find it on one of those devices: the new "Show key" under Settings → Data and devices → Storage location → Key that encrypts the storage location. An empty one says that this device made the key, and where it is shown again later. One whose file that says which key encrypts it cannot be read by this version (made by a newer Tab-Bat, damaged, or empty) gets nothing written and no new key, and the settings say so. Before, the connection seemed to work and only an error afterwards said that the data was encrypted.
- ⋯ → "Backup from a storage location …" lists the daily backups of every storage location, the Tab-Bat server included, per device and day; "Add" brings one back, each window into its list, as with the automatic backups, and asks for the key of the storage location if this device does not have it (or its passphrase, for one that uses a passphrase). Before, a single backup could only be picked as a file from a folder or WebDAV, and from a Tab-Bat server not at all.
- The Tab-Bat server's section asks for the passphrase of a server that other devices use with a passphrase, also on a device with no other storage location; before, it took only a generated key (TBK-…). Taking the server's key there brings this device's other storage locations along, as taking the key of a folder or WebDAV does: one with only this device's files takes the key (those files are set aside), one with other devices' files keeps its key and the settings say so. Before, they were left behind and said "key changed".
- No encryption ("None") is no longer used where it would write plain text next to what other devices encrypted: connecting a storage location that is encrypted asks for its key instead, the Tab-Bat server's section asks for it too, and a round sends nothing to such a storage location and says why. Connecting with "None" while a key is on this device first asks, as it removes the key; before, the key went without a question. A storage location encrypted with the key on this device goes on using that key when "None" is chosen, without the question and without typing the key again; the Tab-Bat server's section offers "Use the key on this device" for a server encrypted with the key still on a device set to "None". A storage location switched to "None" with Tab-Bat 1.0.0 keeps the file that says which key encrypted it, so it counts as encrypted: on a device set to "None" without a key, its section offers "Use this storage location unencrypted again …", which after a question sets only that file aside, for all devices (a Tab-Bat server needs 1.1.0 for it).
- The Tab-Bat server 1.1.0: an internal error is written to the server's log in full, also for an address with a letter such as "é" in it; before, the error could be missing from the line. A single file at its root (the file that says which key encrypts it) can be removed, for "Use this storage location unencrypted again …"; whole roots still cannot.
- A settings file or setup code made with the access to the storage locations now includes the Tab-Bat server (address and token, encrypted with the rest); the preview names it, and taking over sets it up; the same server switched off here is switched on when the code has it on, and the preview says so. The storage location sections show what was taken over at once, without reloading the page. A file or code with only a server leaves the WebDAV location and the folder of the device that takes it over as they are, and the preview names what keeps working with the old key when the key changes, and what stays without encryption on a device set to "None" when the file brings a key; a file with "None" names the Tab-Bat server that stays here; Tab-Bat 1.0.0 takes only the settings from such a file. Before, only WebDAV came along.

## 1.0.0 – 2026-11-30

The first version in the Chrome Web Store and on Firefox Add-ons.

- The privacy policy says that the storage location's content is encrypted by default (not always), and names "the key of the storage location" plainly.

## 0.48.26 – 2026-11-29

- The clean-up no longer suggests tabs with a note or a favorite mark, and never deletes a favorite window as a whole.
- Texts checked against what Tab-Bat really does: settings, help, setup and store texts now say that encryption is on by default (not always), that private windows in a private list are saved, which closed windows a list keeps, and that the local folder and docking are Chrome only.
- In Firefox, the help, the keyboard shortcuts and the store picture name the sidebar instead of the side panel; the hint for the unset "New tab, alternative behavior" shortcut points to about:addons.
- The help no longer shows a Labs part while there are no experiments.
- The quick list setting and shortcut say that the quick list also shows named, closed windows.

## 0.48.25 – 2026-11-29

- The setup has five steps: how Tab-Bat works (with the language), its own window or the side panel, clicking, the tab strip, and hints for private windows, the storage location and Firefox containers.
- The quick list shows the current window in the Tab-Bat window or in the side panel (Firefox: sidebar). Chrome 116 or newer is needed.
- Taking settings over from a file no longer says "Taken over." when nothing was written: the button appears once the settings here are read, and the page says "The settings are the same as here." when nothing changes. Settings from another device that wait also say what was really taken over or kept.
- Moving to the store version: if your export has no first list, the store version's own empty first list makes way for the imported lists, and open and new windows go to the first imported list.
- The privacy policy is also available in German (docs/PRIVACY.de.md); German texts name Firefox's "Surf-Aktivität" as Firefox writes it.

## 0.48.24 – 2026-11-28

- The toolbar icon now opens the quick list by default; "Show in Tab-Bat" at its bottom opens Tab-Bat (Settings → The Tab-Bat window switches it back).
- Search in your own words is on by default; exact matches come first, and typos count only in words of five letters or more.
- Firefox: when Tab-Bat sees tabs in containers, it offers once to open saved tabs in their container again, with one click.
- Private windows: the close button no longer offers "close and keep" (it never kept them); the delete button there says "Close", and Backspace leaves private entries open.
- A private tab group closed with "close and keep" no longer stays behind as saved tabs.
- Moving from the local build to the store version: the README names the buttons of each step, and a browser test goes through the move.

## 0.48.23 – 2026-11-28

- The virtual tree is now how Tab-Bat always draws the tree: large trees open at once and stay quick. It is no longer an experiment in Labs, and the experiment "Skip drawing windows out of view" is gone, as it had no effect next to it.
- Settings → Advanced shows Labs only while there are experiments (none at the moment).
- The side panel shows the whole tree, with the archive and other devices' trees, and opens at the window it is in.
- Releases: a pushed version tag makes a GitHub release with the packages and the version's changelog section. Texts for the stores and a primer for the website are in `docs/`.

## 0.48.22 – 2026-11-27

- The settings are now four pages with a navigation on the left: Settings, Data and devices, Advanced, and Keyboard shortcuts. The device name comes before the storage locations, clean-up sits with the lists, and Labs, reset and start over are under Advanced.
- With a storage location, each section that can sync has a sync switch at its heading (the list of parts under "Also sync these settings" stays as an overview), and a device icon marks what stays on this device. The choice of which settings sync starts over, with all sections on.
- Every option shows its default.
- "Where your backups are" lists each place (this browser, the download folder, each storage location) with the time of its last backup, instead of the "Protected against" list.
- The two questions about private lists and "Open tabs moved into a closed window" now travel with the settings; a question switched off on another device waits for you like the others.
- Hints about keyboard shortcuts on the settings page name the key set in this browser and link to the shortcuts page.

## 0.48.21 – 2026-11-27

- Before every update of Tab-Bat (from the store or a new local build), the version being updated makes a backup, shown as "before the update to …" in the automatic backups; an update is held up for at most 30 seconds.
- When an update changes how the browser's database stores the lists, the old data is kept first and becomes such a backup at the next start, so an update that damages data can be undone with "Add".
- Sync: when no storage location took this device's note, it is written again in the next round instead of after several minutes.
- Node 26 is now the lowest version to build Tab-Bat and to run the Tab-Bat server.

## 0.48.20 – 2026-11-27

- Settings changes from another device that are not taken over by themselves (they drop a question, delete sooner or more, or keep the text of pages) now wait for you: a notice in the tree, and in the settings "Settings from another device wait for you" with the same preview as a settings file, and "Take over" or "Keep mine", per change or for all. "Keep mine" is remembered: the same change is not offered again, a later one is. The settings sync notes which device changed a setting.
- A window closed while the background was asleep goes to the archive again on slow computers, instead of sometimes staying as a saved window.
- Updates of the tools and libraries (Svelte 5.59 and others), the Tab-Bat server image on Node 26 (LTS), and the CI's actions.

## 0.48.19 – 2026-11-26

The findings of the closing review before launch (#119).

Data and sync:

- Sync: a change made on this device is no longer lost for the other devices when Tab-Bat stops (browser closed, update, background stopped) in the middle of a sync round.
- Private windows: when saving fails while a saved window is moved into or out of the private windows, the retry also saves or removes the entries below it; a saved window moved into the private windows is no longer lost if Tab-Bat stops right after the move.
- Sync: a round with nothing to do no longer writes each list's whole sync record to the database (it wrote it three times, about 49 MB per round for a list of 11,700 entries); a round that sends a change writes it twice instead of four times.
- Settings sync: settings changed closely after each other (for example with "Reset") each keep their time, so an older value from another device no longer comes back; a change made here at the same moment is not written over.
- Settings sync: a change that drops a question, deletes sooner or more, or stores page text is no longer taken over automatically from a storage location; set it on each device.
- Private lists: changing a list's key, or making a list private, can no longer leave the storage locations sealed with the old key after an interruption or a second key change during a sync. Settings → Lists: choosing how a list is loaded no longer undoes a status another list got a moment before.
- Sync status: a storage location that failed in a round no longer shows "last synced now" next to its error. Answers of a Tab-Bat server are read with a size limit; a very long list log is read over several rounds.
- The daily backup in a storage location can be brought back: pick the file from the location's `backups` folder in ⋯ → "Import (Tab-Bat or Tabs Outliner) …". Tab-Bat opens it with the key of the storage location or asks for it (not yet for backups kept on a Tab-Bat server).

Privacy:

- Page search: pages of private lists are never read, also when the list opens in normal windows; text kept for them before is deleted.
- Undo: a step saved after a failed save no longer carries entries of another (private) list into the session's memory.
- The question before entries leave a private list or move between private and normal windows opens on "Cancel", so a held or repeated Enter no longer answers yes; so do the questions before sending a password over an unencrypted address and before making a list public.
- Privacy policy corrected: the diagnostic log is kept in the extension's storage (not only in memory); the short-lived files of a joining device are listed.

Tree and interface:

- Large trees: moving with the arrow keys, selecting, the context menu and dragging no longer slow down with the size of the tree (about 8 ms instead of 140 ms per arrow key at 11,700 rows).
- A list that is read only on this device no longer breaks the tree window when another participant sends entries nested thousands deep: such entries show in a window "found again".
- Typing with an input method (Japanese, Chinese, Korean): Enter and Escape that belong to the word being composed no longer end a rename, jump in the search, open a window from the quick list or act on the tree.
- The lists of keyboard shortcuts fit narrow places (side panel, small windows, zoomed settings). "Copy address" for the browser's shortcut page says "Copied".
- Clean-up: when it steps aside to show an entry, screen readers hear that it is paused and where the way back is.
- Virtual tree (Labs): a jump puts a tab together with its window, as in the normal tree. Settings: Labs now comes before "Start over", which ends the page.
- Joining: a broken or oversized file in a join request no longer stops the list of requests from updating; very long device names are cut.
- Texts: clearer German where "Ihr" read like formal address; "Close all windows, keep them and quit" has one name everywhere; Labs says how its two experiments go together.

Server:

- `tab-bat-server restore <file>` puts a backup back in place. It refuses while the server runs, keeps the previous data next to it, and devices see the restored database as a new one. Copying a backup over the data file by hand could fail or be undone after a hard stop.
- `/v1/health` can no longer be read by web pages; `MAX_DATA_MB` empty or 0 means no limit (now documented).

For contributors: the "Nothing private published" check works for pull requests from forks and no longer prints what it found; Dependabot keeps the dependencies current; time budgets in tests hold on a busy machine, and `npm run mutate` tries 72 guards.

## 0.48.18 – 2026-11-26

- Fixed: switching off "Also search the text of pages" did not stick when a storage location was set up (no "Saved", on again after reloading the settings).
- Firefox: the messages and help about sending your tabs to a storage location use Firefox's own term "browsing activity" ("Surfaktivität"), and say that it means your tabs' addresses and titles, going (encrypted by default) only to your own storage location.
- Virtual tree (Labs): the scrollbar thumb stays under the mouse while it is dragged, also in lists with notes, sections and groups.

## 0.48.17 – 2026-11-26

- Clean-up: every entry, in both "Old tabs" and "Duplicate tabs", has a "Show in the tree" button. It selects the entry in the tree and scrolls to it, unfolding its window; "Back to clean-up" returns to the dialog with your choice intact.
- Showing an entry in the tree now also opens a collapsed list head.
- Behind the scenes: private windows and private lists are now checked against WebDAV, the Tab-Bat server, the device note, the download folder, undo and a background restart.

## 0.48.16 – 2026-11-26

- With "child tabs are dragged along" on, child tabs pulled along behind a tab dragged to the right keep their order in the tab strip.
- Saved tabs of private lists no longer load their icons from their websites: they show only icons the browser already has (Chrome), or a neutral icon (Firefox) until they are open.
- The permission to read pages (`scripting`) is no longer held all the time: it is asked for together with access to all pages when you switch on "Also search the text of pages", and given back when you switch it off. If the page search is on but the browser no longer allows reading pages (for example after this update), Settings → Search says so with an "Allow again" button. The page texts already kept stay.
- Firefox: connecting a WebDAV location or a Tab-Bat server now also asks, in the same prompt, whether Tab-Bat may send your browsing activity (your tabs' addresses and titles) there. If you decline, it does not connect; if you take it back later, the sync there pauses with a message and nothing is deleted.
- A Tab-Bat server that is your only storage location and cannot be used now shows why, instead of the sync looking switched off.
- Settings → Keyboard shortcuts and the help list the shortcuts that work anywhere in the browser apart from the keys in the tree, with the keys the browser really has set ("not set" for those without one) and where to change them.
- Storage location: a plain line says which kind fits when (local folder, WebDAV, Tab-Bat server).
- Screen readers: the collapse arrow of a window row names its window ("Collapse window “Work”"), also for other devices' windows.
- Devices: Chromium browsers that give their own name (Vivaldi in some versions, Yandex, Samsung Internet and others) are no longer all shown as "Chrome"; one that gives no name of its own shows as "Chromium".
- Virtual tree (Labs): a dragged entry dims together with everything inside it; the archive and the other devices' trees also draw only the rows near the view; after a jump, the rows in view appear about twice as fast; window blocks have the same small gap below them as without it; after the window gets wider or narrower, rows out of view (such as long notes) no longer keep their old height.

## 0.48.15 – 2026-11-26

- Settings → Appearance: "Like the system" on its own line, then light and dark each beside their high-contrast version; Muted, Slate, Night and the color editor are under "More colors", which is open when one of them or customized colors are in use.
- Settings → Usage: the quick-list setting says what a click on the toolbar icon and Alt+Shift+F do when it is on and when it is off.
- German: the open-warning setting now reads "Vor dem Öffnen nachfragen ab … Tabs auf einmal".

## 0.48.14 – 2026-11-26

The last code findings of the review, the double-click fix, and one way to sync settings.

- A double-click in the tree opens the entry under the first click, even if the list moved in between. "Follow the active tab" no longer jumps to the same tab again when the background wakes up, for example as the Tab-Bat window comes to the front.
- Settings no longer sync through the browser's own sync (Chrome to Chrome, Firefox to Firefox); they sync automatically only through Tab-Bat's storage locations, which also work between Chrome and Firefox. Settings files and setup codes stay. Where the browser's sync of settings was switched on, Tab-Bat takes the settings from there once and then removes its entries there.
- Help: the "Clean up" explanation is now two shorter paragraphs. Settings: the intro texts for the storage location, the key and the backup are each split into two shorter paragraphs.
- Behind the scenes: the large browser-facing modules are split into tested parts, Firefox and the settings components have tests of their own, and the browser tests wait for what they check instead of fixed times.

## 0.48.13 – 2026-11-25

The maintainer's decisions on the open review findings, Labs, and no more reading of what versions before 0.48.12 wrote.

Labs and the tree:

- Settings → Labs: experiments you switch on or off on this device; they may change or go away.
- Experiment "Virtual tree": only the rows near the view are in the page; a tree of 11,000 rows opens in under half a second.
- "Skip drawing windows out of view" is now an experiment in Labs, off at first: with it, dragging the scrollbar lagged behind the mouse. A large tree stays quicker when tabs load without it.
- Selecting the overview text at the top of the tree no longer scrolls the list to the top.

Private lists:

- Moving or copying entries out of a private list (or out of the private windows) into another list now asks first: they are then stored and synced without that list's key. Settings → Private windows → "Ask before entries leave a private list" turns the question back on.
- The list choice in the quick list now asks before moving a window between private and normal windows; before, the move did nothing. "Merge with" no longer moves a window out of a private list without asking.
- Settings: a private list whose key is not on this device says that backups and exports made here leave it out; a locked list says that its backups here keep the old key.

Undo and tabs:

- A tab you open yourself with the address of a saved entry no longer takes that entry over; closing the tab leaves the entry saved.
- Undo keeps its last steps when the browser stops Tab-Bat's background after a quiet while, until the browser closes. Steps that touch private windows or private lists stay in memory only.

Sync:

- When a change number was already used for other content (two installations under one device ID, or a stop at the wrong moment), the change is sent again under new numbers instead of being dropped silently; the Tab-Bat server refuses such a number instead of ignoring it.
- Sync no longer reads data a storage location holds in the form used before 0.41; list descriptions, private list descriptions and the settings file in that form are written anew, and old changes wait until a snapshot covers them.
- Entries nested more than 200 levels deep that arrive from another device go into the window "Found again" instead of being able to break the tree view.
- Privacy statement and help: showing a list loads the icons of its entries from their websites, also of entries added on other devices, so those sites see when the list is viewed.

Older versions:

- Backups and exports made by a Tab-Bat older than 0.48.12 can no longer be imported or added; Tab-Bat says so and asks for a new backup made with the current version. Nothing in the tree changes.
- Joining a storage location or a private list with a device that runs a Tab-Bat older than 0.48.12 is refused with a message to update that device.
- An old or newer backup inside a storage location's backup file is now recognized in every language.

## 0.48.12 – 2026-11-25

Most of the remaining review findings, and a faster tree.

Speed:

- The tree no longer stutters while tabs open, load and close in large trees, and expanding or collapsing windows no longer holds it up.
- The search reacts faster while typing in large trees, and clearing it no longer holds up the tree. Matches on other devices now update together with your own, after a short pause in typing.
- The tree no longer redraws everything when the background restarts.
- Lists with many thousands of entries under one window or folder sync again; before, every sync round of such a list failed. Large lists arriving on another device are taken in about ten times faster.

Saving, backups and import:

- If saving fails, Tab-Bat now tries again by itself, shows "!" on its toolbar button and tells every tree window that opens; after a stop it says that the latest changes may be missing.
- Tab-Bat works again after another Tab-Bat version touched its database, without a restart.
- When the open windows cannot be read at the start, they show as saved windows instead of linking to the wrong tabs, and Tab-Bat says so.
- A saved window is not opened when Tab-Bat cannot remember that it is opening it, so it cannot come back twice.
- A wrong clock (flat battery, date set by hand) no longer empties the automatic backups or their pins.
- Backups and exports say when a private list is missing because its key is not on this device, and nothing that needs a backup first is deleted until then.
- Clean-up of download backups only touches the folder the newest one went to. "Back up now" on an empty tree no longer says "Backup saved".
- Import keeps sections that are empty in the file, and says when windows already there differ in name or arrangement and how many damaged entries were repaired. A "Replace" import that fails after deleting puts everything back at once.
- Bookmark export leaves out tabs whose address would run code, and its tooltip says what the file leaves out; bookmark import takes only real page addresses.

Private windows and private lists:

- If the background cannot read what it kept for private windows after sleeping, it no longer overwrites that; their entries are kept in the session memory reliably and written only when they change.
- "Take the open windows into it" leaves private windows and the windows of other private lists where they are.
- A private window open during an extension update is no longer linked to a saved window of a list that opens privately.
- Closing private windows from the tree never closes a normal window or tab.
- "Leave" keeps the list's key if leaving fails, so the list still syncs and is backed up.
- A device's note in the storage location stops naming a list right after the list is left there. The help says what a storage location still sees of private lists.

Undo:

- Undo of an older step no longer moves a window back into the list it was in before; a window taken into another list since stays there with its tabs.
- Undo of a tab that has since gone to another page no longer splits it in two, and undo and redo keep notes and other changes that came from other devices in between.
- Linking open windows to saved ones keeps the notes and favorite marks of the open tabs.
- The clean-up no longer deletes a window as a whole if something was added to it after the dialog opened.

Sync:

- A storage location that fails a snapshot, a backup, join requests or the settings file no longer holds up the other locations, nor itself in the list sync.
- Changes a device cannot fully read (from a newer version, or damaged) are kept for devices that can, instead of being tidied away. An upload of a pack that was cut off is written again.
- A storage location that cannot be emptied after a new key is now reported.
- Large changes go out in several smaller packs, and requests to the Tab-Bat server are sized to its limits. Tab-Bat reads a restored or replaced server database from the start, and refuses a server that speaks an unknown protocol version.
- Changes from another device open at most as many tabs as opening without asking allows; more stay saved, with a notice. Windows and tabs deleted on another device close here only after a backup, and too many at once stay open.
- A list description or removed-device mark dated far in the future counts as made now. An entry can no longer be turned into another kind from elsewhere (except a note into a separator).
- A decision on a list deleted elsewhere made during a sync round is no longer asked again, and settings synced through a storage location no longer lose a setting another device wrote at the same moment.
- Live updates from the server start at most one quick round every two seconds.

Security:

- Joining a storage location or a private list binds the key it hands over to that join; joining with an older version still works. Daily backups in a storage location protect who wrote them and when.
- The placeholder page decides from the address itself why a page did not open, instead of trusting what its link says.
- When taking over settings, the preview marks changes that drop a question, suggest deleting sooner or keep page texts, and says which storage location or key the access replaces. The passphrase hint says that whoever runs the storage location can try passphrases.
- The diagnostic log keeps only the kind of an error, never its text.

Interface and texts:

- Keyboard: Tab from the toolbar now reaches the tree; one row is always a tab stop.
- The context menu no longer closes right after it opens when the list had just scrolled.
- Clean-up dialog: what "Keep" does is in the visible text; screen readers hear which copy of a duplicate each choice keeps; "Cancel" instead of "Close".
- Help: new parts on the search (including "own words" and "text of pages"), the quick list and private windows, the Tabs Outliner import, and links to every part at the top. Settings → Search and Private windows link to them.
- Setup: Next, Back and Skip stay in view in small windows and at high zoom. In a narrow side panel the counter wraps instead of being cut off.
- A sync problem shows as a red "!" instead of only a red dot. Menu: "Follow the active tab" shows a checkbox; "Close all windows and keep them" says that nothing is lost.
- Settings: a clearer note on the alternative new-tab shortcut, with a button to copy Chrome's shortcuts page address; "Reset settings" lists the sections in the order of the page.
- Texts: the same word for the same thing throughout, American spelling, and a next step in the remaining error messages.
- Firefox: a tab's container is kept, and with "Open saved tabs in their Firefox container" saved tabs open in it again (on this device).

Licence, privacy and browsers:

- Each package now carries Tab-Bat's licence, the terms for its name and icon, and the licences of the code from other projects it contains; the Tab-Bat server image too.
- New privacy policy (docs/PRIVACY.md): what Tab-Bat stores, what a storage location still sees, and how to delete everything. In Firefox, Tab-Bat now declares that tab addresses and titles go to a storage location you connect.
- In a browser without a side panel for extensions, the side panel shortcut now opens Tab-Bat's window and says so instead of doing nothing.
- Chrome: "New tab, alternative behavior" no longer suggests Alt+Shift+T, which Chrome never gives out; choose a key at chrome://extensions/shortcuts. Firefox keeps Alt+Shift+T.
- The steps for moving to the store version now cover shortcuts, restarting, and backups.

Server:

- Stopping (`docker stop`, Ctrl+C) now ends at once while devices are connected, and a start on a port that is in use ends with a message instead of running on without listening.
- A page of events is limited by size as well, so a list with large packs can always be read. The size limits can be set (`MAX_FILE_MB`, `MAX_BODY_MB`); health reports them and the release, and "too large" answers say the limit.
- Without Docker it now listens on this computer only (`127.0.0.1`) unless `HOST` is set; the Docker image is unchanged.
- The server reports its real version (0.48.12) again.
- New command `tab-bat-server backup <file>` makes a consistent copy while the server runs.
- Refused tokens are written to the log (at most once a minute), connections waiting for a token are capped, and answers are never cached. Moving something that is not there is a 404, a body that is not UTF-8 is refused, and deleting a list or device on the command line happens all at once.

## 0.48.11 – 2026-11-25

- Moving entries from a private list that opens privately into the private windows no longer says they close and load anew: nothing reloads. The question now only says that the private windows are never saved.

## 0.48.10 – 2026-11-25

The rest of the rules from the reviews: tests that cannot be fooled as easily, and checks on everything from outside.

- "Keep its tabs?" is no longer asked when a window of a private list that opens privately closes (it stays saved in that list), and keeping tabs no longer copies such a list's windows, or those of any other list, into a normal list.
- An older backup or file that holds a list in the clear from before it became private no longer puts that list's entries into the default list when the list is not loaded on this device; they go only into that list.
- The diagnostic log no longer holds the ids of private tabs brought back by undo, nor the id of a new tab group.
- A window deleted on another device while it is open here no longer takes along, once it closes, a tab you put or moved into it in the meantime: the window stays with the tab, on every device. When such a window was changed on a third device in the meantime, which brings it back, closing it here no longer deletes it again everywhere.
- Everything that comes from a file, a storage location, the server or another device is checked against bounds kept in one place: very long texts are cut on import, very deep nesting is lifted instead of breaking saving, oversized files and downloads are refused before they are read, and odd ids and names are refused. A single change nested very deep could before make every later save of a list fail.
- The Tab-Bat server: fixes for paths with unusual characters, folders differing only in case, a body over the limit, and a device named like a built-in name.

## 0.48.9 – 2026-11-24

Rules from the reviews, enforced where possible.

- Deleting or leaving a list that is cut short (the browser stops Tab-Bat at that moment) is finished at the next start: its entries no longer end up in another list, and an emptied list no longer sends deletions.
- An entry can change between a private and a normal list only on the paths meant for it (the confirmed move, a move you make, taking open windows into a list, a list leaving); any other change of that kind is put back, saved, in its old list.
- A storage location that cannot be read for a moment is no longer taken as empty: descriptions, deletion marks, device notes, join requests and the server's key check there are not written over, and packs no longer reuse numbers.
- Changes made to the lists while a sync round runs are kept.
- After a failed save while opening a saved window, a restart no longer opens its tabs twice.
- Making an archive smaller or unloading a list with open windows shows an error instead of going on when the count cannot be read.

## 0.48.8 – 2026-11-24

Fixes for the critical and high findings of the full review.

- Sync between devices no longer loses entries: when the background stops between two saving steps, when an entry is deleted on another device while its window is open here (new or changed tabs in it are kept, in "Found again" if needed), or when a list is left and added again. A change made here and not yet sent no longer loses to an older one from another device.
- A removed device's changes are no longer skipped, and its snapshots stay. A rename or deletion of a list during a sync round is no longer undone, and a deletion that could not be written everywhere is written again.
- One odd change from another device or a storage location can no longer stop syncing or move entries between lists; changes stamped more than a day ahead wait until their time. A list that fails to sync is shown in the status while the others go on.
- Private windows: tabs that are not web pages (for example `view-source:`) no longer open outside a private window; they stay saved and a notice names them. Entries of read-only private lists open only in a private window and cannot be copied. When a list stops opening privately, also on another device, its private windows close, saved in it.
- Joining a list or a storage location: the new device now also confirms the comparison code ("Same comparison code: confirm") before it takes the key.
- List ids from files and storage locations are checked; odd ones get a new id on import.
- The archive no longer deletes named, starred, one-by-one or annotated windows; starred tabs and one-by-one windows stay saved when closed. Making an archive smaller (also on another device) needs a stored backup first and can be undone. Imports keep their archived windows.

## 0.48.7 – 2026-11-24

- The settings section for devices is now called "Devices".
- Changing the storage key also re-keys a Tab-Bat server that holds only this device's files (its old files are set aside, not deleted); a shared server keeps its key and the settings say what to do. "Create a new key for all devices" now includes the server.
- The server settings show a hint when live updates are refused repeatedly (for example by a proxy or an old server); syncing goes on every few minutes.
- Joining a storage location waits through a moment the location can't be read, shows errors of "Check" and "Approve", and lists a request found in two locations only once.

## 0.48.6 – 2026-11-24

- Leaving a private list waits until you confirm the copy is saved; the passphrase needs at least 8 characters and the file name no longer shows the list's name.
- Making a list public closes its private windows (saved first).
- Duplicate tabs are compared within each list; private windows are left out, and saved entries are kept over open copies.
- Clean-up deletes nothing if its backup fails; saving and backups before deleting have fewer gaps.
- Import keeps the structure of damaged files, shows again which windows were open, and no longer takes an export with bookmark HTML in a note for a bookmark file; odd characters in dragged links no longer break the drop.
- The address-bar search works right after the browser wakes Tab-Bat, and no longer writes the search to disk.
- Most of the browser's own pages (except new tab, settings, extensions, history, downloads, bookmarks) from other devices or files now open through the placeholder page.
- The diagnostic log no longer contains address hashes or private lists; joining, settings transfer and the server connection check what they receive more strictly.
- Sync: a device whose clock is ahead no longer wins setting changes for good or undoes "keep for all devices"; events are tidied up even when some devices don't read a list; removing a device applies to all devices.
- Server: the size limit frees up again after deleting, there is a `compact` command, and it stops with a message when a setting does not fit.

## 0.48.5 – 2026-11-24

- A list deleted on another device that is the only list here is replaced by a new, empty list instead of staying behind.

## 0.48.4 – 2026-11-24

- A private list stays private unless a device holding its key made it public; a list description or deletion from the storage location alone no longer changes that.
- Undo after closing a private window keeps its tabs in the private windows, never in a stored list.
- Import and restore only merge windows within the same list; a twin in another list is imported as its own window. Linking open windows never crosses into or out of a private list.
- If deleting a list that was deleted on another device fails here, the list stays as it was and the deletion is tried again.
- Sync no longer skips changes that arrive out of order, changes from before a list was kept again, or changes after a gap on the Tab-Bat server.

## 0.48.3 – 2026-11-24

- Windows that open one by one only have a new mark: a tab coming out of a window, instead of the padlock.

## 0.48.2 – 2026-11-24

- Importing a file that holds only private lists shows the fields to open them first; filter and window list appear once there are windows to choose.
- Tabs side by side: the mark sits just left of their frame, no longer over the first tab's icon.

## 0.48.1 – 2026-11-24

- Links dragged onto a window that is open in the browser open there, in the background and at that place; undo closes them again.
- Leaving a private list offers to take a copy along as a file, sealed with a passphrase (importing it needs only the passphrase) or, with a warning, not encrypted. The dialog also shows the list's key for the automatic backups.
- Importing a file with private lists: "Open" first, then choose their windows like any other.
- Windows that never open as a whole are now called "open tabs one by one only" (German "Nur einzeln öffnen").
- Sound marks: a tab playing sound stands out, muted tabs step back.
- Tabs side by side: their mark sits on the left, stays visible on hover and can be dragged to move both.
- "The tab in front follows along" moved to the storage location settings.
- The live connection to a Tab-Bat server sends its token only as the first message, never in the address (servers from 0.43 on support this).

## 0.48.0 – 2026-11-22

- Deleting a list is safer: the list overview shows when each list was last changed, and deleting a list that another device still uses warns first and offers "only hide it here" instead.
- When in doubt, Tab-Bat keeps a list and asks rather than deleting it; choosing "Keep" brings the list back on every device.
- The README describes how to move all your data from a development version to the store version (Chrome).

## 0.47.3 – 2026-11-22

- Fix: after an update, opening a tab no longer fails with "No active tab known".

## 0.47.2 – 2026-11-22

- Fix: the "Keep none" text in the duplicate tabs dialog wraps correctly.

## 0.47.1 – 2026-11-22

- Pin and unpin tabs from the context menu.
- Duplicate tabs: new option "Keep none".
- Lists show on which devices they are active.

## 0.47.0 – 2026-11-21

- Drag links from web pages and other apps into the tree.
- Find duplicate tabs and clean them up.
- The tree shows pinned tabs and tabs that are playing sound.
- Search from the address bar: type the keyword and a search term to find saved and open tabs without opening Tab-Bat.
- Import and export bookmarks as HTML, compatible with browser bookmark files.

## 0.46.0 – 2026-11-21

- Privacy: the diagnostic log no longer contains IDs of private entries when you act on them.
- A saved tab that belongs to a tab group now opens inside that group; deleting a group with its tabs and then undoing brings the group back.
- If the background stops while a saved window is opening, the half-open window is taken over instead of producing duplicate tabs.
- The archive is set apart more clearly in the tree (greyed, with a fixed heading); the archive section in the settings was folded into the list settings.
- Help: the close button stays at the top while scrolling, and every settings section links to the matching part of the help.
- The folder for removed data in the storage location now has an English name and is cleaned up after 30 days.
- Fixes: list descriptions now reach storage locations that missed an update; storage location errors are no longer lost; resetting settings is now synced.

## 0.45.0 – 2026-11-21

- Private data: deleting a private list also removes its open windows from the database; the diagnostic log leaves out private tabs in every case.
- Internal: large parts of the background code were split into tested modules, and key flows are now tested in a real browser.

## 0.44.0 to 0.44.2 – 2026-11-21

- Keyboard: shortcuts no longer capture keys outside the tree, Tab moves focus out of the tree, and all menus work with the keyboard.
- Better contrast in all color themes and better screen reader support (tree states, missing labels).
- Consistent dialogs and buttons, with destructive actions set apart; larger click targets.
- Archive size is now set only per list, no longer per device.
- Setup explains the basic idea (open, saved and archived); settings are regrouped under headings ("Working with Tab-Bat", "Lists and windows", "Data and devices", "More").
- Clearer, consistent wording throughout, an updated help, and understandable error messages instead of raw technical ones.
- The quick switcher opens entries the same way as the tree and stays visible until closed; the version number appears in the window title.

## 0.43.0 – 2026-11-21

- Everything coming from outside (sync, import, shared lists, settings) is checked before use; addresses with unsafe schemes are not opened but shown as placeholders.
- A warning appears when credentials would be sent over plain `http://`.
- Tab-Bat server: hardened against invalid requests, checks incoming data, returns errors without internal details, and sends the access token in the first message instead of the address.
- Unpacking files is size-limited, and unused permissions are given back to the browser.

## 0.42.0 to 0.42.3 – 2026-11-20 to 2026-11-21

- Import never discards windows that carry data the existing copy lacks; notes and stars are added to existing windows.
- "Replace" deletes only after the import has been checked, and a failed import is rolled back completely.
- Backups keep every field, including the archive, and are repaired before an import if needed.
- The download backup records "last backed up" only once the file is really written.
- Import from Tabs Outliner no longer loses entries with an address but an unknown type.
- Fixes after updating: no false "duplicate device ID" alarm, removed devices are no longer waited for, existing sync gaps are closed by a one-time snapshot.
- The device list no longer loses devices between sync rounds and shows which storage locations each device uses; device ID and version as a tooltip.

## 0.41.0 – 2026-11-20

- Sync is more robust: changes survive an interrupted background, and changes that cannot be read yet or arrive late are retried until they can.
- A device returning after a long time gets all changes it missed.
- One broken storage location no longer blocks the others, and requests have time limits.
- Closing a window with both saved and open tabs no longer loses its open tabs.
- Undo now covers batch actions and permanent deletion.
- Sync status and storage errors are shown in the tree window.

## 0.40.0 – 2026-11-20

- Private lists: export never falls back to an unencrypted copy; undo no longer brings private entries back into a normal list after leaving it.
- Without the matching key a private list is locked instead of deleted on all devices.
- After changing the key or making a list private, old unencrypted data is removed from storage locations and backups.
- Closing a private window of a list that opens privately is now handled correctly; "Open privately" with many tabs works after confirming.
- Fixes in key handling and joining.

## 0.39.0 to 0.39.1 – 2026-11-20

- Private data: private lists from a backup or an import go only back into their own private list; open private windows stay private when lists are switched.
- The diagnostic log no longer contains titles and addresses.
- Joining a list is protected against an attacker in the storage location.
- Sync keeps every change when a round does not reach all storage locations, when a parent entry was deleted elsewhere, or when a list is hidden during a round.
- Undo no longer leaves orphaned entries; failed writes are reported instead of ignored.
- Backups are rotated by age, so the last good backup is kept longer.
- Each list keeps its own archive size.

## 0.37.0 to 0.37.15 – 2026-11-20

- Recognizes Chrome's split view and shows the two tabs as a framed pair that stays together when moved; show side by side or separate from the context menu.
- Regular backup to the downloads folder, without asking; old ones are cleaned up.
- Work through tabs one by one: after deleting a tab the next or a random saved tab opens; open a random tab.
- Moving open tabs into a closed window opens that window with them (setting), and can be undone.
- Quick switcher popup: name, star and list of the current window; close a tab and keep it.
- Snapshots of lists: new devices start from a snapshot, and old sync events are cleaned up.
- Storage locations in the settings behave the same way: each has an "Active" switch, its own messages and times; a daily backup also goes to the Tab-Bat server.
- Leave a private list on this device; request to join with a comparison code. All texts were reviewed for consistent terms.

## 0.36.0 to 0.36.6 – 2026-11-20

- Open private lists privately, choose the default list for new private windows, and move entries between private and normal with a confirmation.
- Private lists and private windows are marked with an icon in the list header and the quick switcher.
- Settings reorganized: a calm grid layout, switches instead of checkboxes, sections for backup, storage location with key, and this device; no master switch for sync.
- Pictures in the settings show what each option does.
- A short setup guide after installation, available again from the settings.

## 0.35.0 to 0.35.11 – 2026-11-19 to 2026-11-20

- All lists live in a storage location: one sync for folder, WebDAV and Tab-Bat server, replacing the earlier device sync and shared spaces.
- Devices in the storage location: last seen, inactive ones greyed out and removable.
- Live sync with the server in about one second.
- Private lists with their own key: invisible without the key, invitation with a comparison code, encrypted in backups.
- Private windows appear as a list in the tree, kept only in memory and never in the database, backups, sync, search or diagnostic log.
- Archive size per list; "Close all windows and quit the browser".
- Fixes: renaming a list reaches other devices immediately; WebDAV folders are created before writing.

## 0.34.0 to 0.34.1 – 2026-11-19

- Several lists on one device, each active, passive or not loaded; the first list has a name.
- Each list has its own archive, shown together.
- Backups and import handle lists; old backups can still be imported.
- Search also covers read-only lists; sections in the quick switcher are separated more clearly.

## 0.33.0 to 0.33.3 – 2026-11-19

- Share a window as a code that keeps its structure, not only as Markdown.
- Ctrl+drag copies windows and tabs; End jumps to the end of the list, not into the archive.
- Quick switcher popup: close the current window and keep it saved.
- First steps toward several lists: collapsible list headers, new windows go to the list of the last focused window.

## 0.32.0 to 0.32.3 – 2026-11-18 to 2026-11-19

- Open windows of a shared list are mirrored live on other devices (tabs, addresses, order, optionally the active tab).
- Shared lists with members, "open on …", rename, remove, new key, and read-only view of other shared lists; works in Firefox.
- Fixes for leaving, rejoining and deleting shared lists.

## 0.31.0 to 0.31.3 – 2026-11-18

- Option: Tab-Bat arranges the tab strip (new tabs below their origin, child tabs move along); "New tab below" via shortcut and context menu.
- The tree follows when you drag tabs in the tab strip, and scrambled trees repair themselves.

## 0.30.0 to 0.30.3 – 2026-11-18

- Full sync: lists shared between several devices and browsers via your own Tab-Bat server.
- Settings sync through your own sync, also between Chrome and Firefox.
- Deleting in a shared list also closes here; new tabs are placed next to their origin more reliably.

## 0.29.0 to 0.29.5 – 2026-11-18

- Take your settings along: browser sync, file export and import, or a setup code with encrypted access.
- Joining with confirmation; change the key; reset settings per section.
- Fixes for applying settings in Firefox; only actual changes are applied.

## 0.28.0 to 0.28.5 – 2026-11-18

- Local folder as a storage location (Chrome); one key for all storage locations.
- Clean up old devices in the sync; unnamed devices are named after their operating system.
- Backup and sync in one section; download backups.
- Friendlier look: golden star, favicons that are too light or dark get a subtle background; tooltip of unnamed windows lists all pages.

## 0.27.0 to 0.27.5 – 2026-11-17 to 2026-11-18

- Open a saved window or tab in a private window.
- Settings as an accordion, with a switch per sync method.
- New windows open on the monitor where Tab-Bat is.
- Other devices behave like the tree (click mode, selection, Enter); favicon contrast improvements.

## 0.26.0 to 0.26.2 – 2026-11-17

- Sync between devices via WebDAV, including backups and encryption; view the lists of other devices.
- Faster sync; copied browser profiles get a new device ID.

## 0.25.0 to 0.25.2 – 2026-11-17

- Tab-Bat in the browser's side panel.
- Docking: the Tab-Bat window sticks to the screen edge (option), with a width per screen size; also for maximized windows.

## 0.24.0 to 0.24.2 – 2026-11-16

- Search in your own words, including page text taken from page metadata. Search by meaning was tried and removed again in 0.24.2.

## 0.23.0 to 0.23.2 – 2026-11-16

- Favorites for tabs and sections, not only windows.
- Notes attached directly to tabs.
- Dragging works for private windows.
- Fix: full-screen windows come back as full screen on macOS.

## 0.22.0 to 0.22.2 – 2026-11-16

- More keyboard shortcuts from Tabs Outliner; jump back to where you were before the last jump.
- Notes: "---" becomes a separator; add a note above.
- Move to the very top or bottom; flatten a hierarchy; move by cut and paste (Ctrl+X).
- Open only the tabs that were last open in a window.
- Open, close and delete apply to every selected entry; child entries are shown semi-transparent.

## 0.21.0 to 0.21.1 – 2026-11-16

- The window header stays visible while scrolling and leads back to the window row.
- Menus are grouped; scrolling to a window shows it higher on the screen.

## 0.20.0 to 0.20.1 – 2026-11-15

- Sort the quick switcher.
- Consistent animations that can be turned off.
- Jump from a window row to its active and last tab.

## 0.19.0 – 2026-11-15

- More keyboard shortcuts that work anywhere in the browser.
- Private windows: shown in the tree but never stored.

## 0.18.0 to 0.18.1 – 2026-11-15

- Large windows: lock a window, and confirm before opening many tabs.
- The quick switcher shows open windows at their active tab.

## 0.17.0 to 0.17.5 – 2026-11-14 to 2026-11-15

- Quick switcher with open and favorite windows, including closed named windows; favorites at the top.
- Star windows as favorites, next to the tab count.
- Fixes for closing the quick switcher; private windows excluded in the manifest.

## 0.16.0 – 2026-11-05

- Firefox support.
- Linux and macOS, including Mac keys.

## 0.15.0 – 2026-11-05

- Search shows matches in context with next/previous instead of filtering the tree.
- After clearing the search, the selected entry stays in view.

## 0.14.0 to 0.14.6 – 2026-11-04 to 2026-11-05

- Regular reminder to clean up old tabs, with select all/none.
- Stable scrollbar and smoother scrolling in large trees.
- Fix: favicons from other extensions are no longer loaded.

## 0.13.0 – 2026-11-04

- Buttons to jump to the previous and next open window.
- Expand and collapse everything.
- Choose the interface language.

## 0.12.0 – 2026-11-04

- Interface in English and German, English as the main language.

## 0.11.0 – 2026-11-04

- Color themes and custom colors.
- Favicons are taken from Chrome's own cache first.

## 0.10.0 – 2026-11-04

- Backup frequency and number of backups are configurable.
- Copy and paste parts of the tree, also as Markdown.
- Open new tabs and windows from the tree.
- More fields taken over from Tabs Outliner exports; compact "Close all" button.

## 0.9.0 – 2026-11-04

- Chrome tab groups shown in the tree.
- Diagnostic log for bug reports.
- Move whole sections; Tabs Outliner groups are imported as sections.
- Redo, and notices that close by themselves.
- Own icon; a build for regular Chrome that updates itself.
- Import links already open windows instead of duplicating them; re-importing adds to existing windows.
- Windows and tabs opened from outside are recognized; window positions on several monitors are restored; "Delete all data".

## 0.8.0 – 2026-11-04

- Notes in the tree.
- Separators and sections to group windows.

## 0.7.0 – 2026-11-04

- Multiple selection.
- Full keyboard control.

## 0.6.0 – 2026-11-04

- Fully open a partly open window.
- Clearer look for open and saved entries; reworked settings texts; archive setting as a single choice.
- Open tabs and windows can be deleted; export follows the tree order.
- Fix: no duplicate windows after a slow browser shutdown.

## 0.5.0 – 2026-11-04

- Deleting a tab keeps its child tabs.
- Unlimited archive; its size is set only in the settings.
- Turning off autostart closes the restored Tab-Bat window.

## 0.4.0 – 2026-11-03

- Settings page.
- Open with a single or double click.
- Search and filter in the tree.
- Merge windows.

## 0.3.0 – 2026-11-03

- Robust restoring, including `file://` addresses and window positions.
- Tab hierarchy: new tabs appear below the tab they were opened from.
- Undo and a context menu.
- Archive for unnamed windows closed in the browser.
- Drag and drop in the tree.

## 0.2.0 – 2026-11-03

- Export and automatic backup.
- Import from Tabs Outliner, with partial selection.

## 0.1.0 – 2026-11-03

- First usable version: open windows and tabs shown as a tree in its own window.
- Save and close tabs and windows, or all at once; restore saved ones.
- Name windows.
- Windows are recognized again after a browser restart.
- Tab-Bat opens when the browser starts.
