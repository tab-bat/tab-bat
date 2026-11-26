# Privacy

Tab-Bat is a browser extension that manages windows and tabs as a tree. This page says what it stores, where, and what leaves the browser. It is the privacy policy for the store listings.

**Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics.**

Tab-Bat has no account, no server of the developer, no analytics, no tracking, no advertising and no remote code. It does not sell or share data with anyone.

## What is stored in the browser

On your device, in the browser profile, readable only by Tab-Bat (and by anything that can read your browser profile):

- **The tree:** your lists with their windows and tabs (addresses, titles, icons' addresses, notes, sections, tab groups, when a tab was last used), the archive, and per-device choices.
- **Automatic backups** of the lists (default: the newest 20, plus daily and weekly ones). They go when Tab-Bat is removed.
- **Settings**, and for a storage location its address, user name and password or token, and the key. Keys are kept so that they can be shown again and handed to another device.
- **The text of pages,** only if you switch on "Also search the text of pages" (off by default): a short part of each page loaded since then (its description, headings, or else its beginning), for the search. It never leaves the device and is deleted when you switch the search off. Pages in private windows are never read.
- **The diagnostic log:** the latest 500 events, in memory only, see below.

**Private windows** appear in the tree while they are open and are kept in memory only: they never reach the database, backups, storage locations, the diagnostic log, the page search, the address bar suggestions or caches, unless you explicitly keep a window in a list.

## What leaves the browser

Only what you set up:

- **A storage location** (a local folder synced by your cloud's program, WebDAV, or a Tab-Bat server you run yourself): your lists, device notes, one backup per device per day and, if you choose, your settings. Everything is compressed and encrypted on the device before it is written, with a key only your devices have (AES-GCM; a generated key or a passphrase). If you choose "no encryption" when you set it up, the storage location can read everything.
- **Files you save:** exports, settings files, the backup into the download folder (off by default), bookmark files and the diagnostic log go where you save them. Exports keep private lists encrypted with their own key; the rest is not encrypted.
- **Copies to the clipboard** ("Copy with structure", Markdown) are not encrypted.
- **Icons of tabs:** like the browser itself, the tree may load a tab's icon from its website. In Chrome it first uses the browser's own icon store. Icons of private windows are never loaded over the network, and neither are those of saved tabs in a private list: they show only what the browser's icon store already has (Chrome), or a neutral icon (Firefox) until they are open. For normal lists this includes the entries of a shared list that came from other devices: showing the list loads their icons from their websites, so those sites see (by your network address) that, and when, the list is viewed on this device. Whoever can add entries to a list (another device using it, or anyone with the storage key) can choose those sites.

### What a storage location still sees

The encryption hides the content: list names, windows, tabs, addresses, titles, notes, device names in the device notes, settings. Whoever can read the storage location (you, the provider of the cloud or WebDAV, the operator of the Tab-Bat server, anyone with the storage key) still sees:

- **Structure:** the folder of each list (`lists/<id>/`, the list ids are random), how many lists there are and which ones are private, when lists change or are deleted.
- **Devices:** a random id per device (in file names), which device wrote which data and when, the size and times of each write, and which lists each device reads, private ones included.
- **Backups:** one file per device and day, named by its time; it says in plain text which device wrote it (device name, browser, Tab-Bat version) and when.
- **Private lists:** that they exist, when they change, how much they hold and which devices use them. Their name and entries are sealed with the list's own key, which the storage key does not open.
- **A Tab-Bat server** also learns, while a device is connected, the ids of all lists that device holds (to tell it about changes), and the network addresses it connects from.
- **When a list is viewed, through icons:** anyone with the storage key, or another device using a list, can add an entry whose icon comes from a site they watch; that site then sees when the list is shown on your device (see "Icons of tabs" above).
- **A passphrase** instead of the generated key can be guessed offline by whoever can read the storage location; the generated key cannot.

Changing the key protects what is written from then on; older backups sealed with the old key stay readable for whoever has that key until they are replaced.

## The diagnostic log

A list of the latest 500 events (browser events, actions in Tab-Bat, sync rounds, matching windows at startup) for bug reports. It contains identifiers, positions, counts and flags only: no titles, no addresses (not even hashed), no notes, no names, and nothing from private windows or private lists. The saved file adds the Tab-Bat version, the browser's user agent and the shape of the tree (ids and types, no content). It is never sent anywhere: ⋯ → "Save diagnostic log …" saves it as a file, which you can look at and attach to a bug report yourself.

## Deleting everything

- **In the browser:** remove Tab-Bat (in `chrome://extensions` or `about:addons`). The browser deletes its database, settings, keys, automatic backups, the page text and the diagnostic log. To keep Tab-Bat but empty it: Settings → Start over, and delete or leave each list under Settings → Lists.
- **The backup into the download folder:** delete the folder `Tab-Bat` in your downloads.
- **A storage location:** delete the folder Tab-Bat wrote to (the chosen local folder; on WebDAV the folder `Tab-Bat`). On a Tab-Bat server, delete its database, or remove lists and devices with its command line (`tab-bat-server delete-list`, `delete-device`; see the server's README). Deleting a list in Tab-Bat leaves a deletion mark there, so that your other devices delete it too; its stored data stay in the storage location until you delete them there.
- **Settings in the browser's sync:** Tab-Bat no longer uses the browser's own sync. Where an older version had it switched on, Tab-Bat takes the settings from there and then removes its entries there by itself; nothing is left to do.
- **Files you saved** (exports, settings files, diagnostic logs) stay where you saved them.

## Permissions

What each permission is for. Permissions that are not needed all the time are asked for in the click that needs them and given back when the feature is switched off ([decision 0029](decisions/0029-permissions.md)).

Single purpose: manage the browser's windows and tabs as a tree, and keep them when they are closed.

| Permission                                   | Browser           | Why                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tabs`                                       | both              | Read the open windows and tabs (address, title, icon) to show them in the tree, and open, move and close them when you ask.                                                                                                                                                                                                                              |
| `tabGroups`                                  | both              | Show the browser's tab groups in the tree and keep them when windows are saved and opened again.                                                                                                                                                                                                                                                         |
| `storage`                                    | both              | Keep the settings and the state of the views.                                                                                                                                                                                                                                                                                                            |
| `unlimitedStorage`                           | both              | The lists and their backups stay saved even when the disk runs nearly full.                                                                                                                                                                                                                                                                              |
| `scripting`                                  | both              | Only for "Also search the text of pages" (off by default): reads a short part of the pages you load, for the local search. Works only together with the optional access to all pages below; never in private windows.                                                                                                                                    |
| `alarms`                                     | both              | A sync round with the storage locations every few minutes, also while the background sleeps.                                                                                                                                                                                                                                                             |
| `system.display`                             | Chrome            | Check that a remembered window position is still on a screen before a window opens there; docking at the screen edge.                                                                                                                                                                                                                                    |
| `favicon`                                    | Chrome            | Tab icons from the browser's own icon store, when the page's own icon cannot be loaded.                                                                                                                                                                                                                                                                  |
| `sidePanel`                                  | Chrome            | The current window's part of the tree in the browser's side panel, when you open it.                                                                                                                                                                                                                                                                     |
| `menus`                                      | Firefox           | "New tab below" in the menu of the tab strip.                                                                                                                                                                                                                                                                                                            |
| `incognito: spanning`                        | both              | One background for normal and private windows, so that private windows can be shown while open and kept out of everything stored. Private windows are only seen if you allow Tab-Bat in them in the browser's extension settings.                                                                                                                        |
| `omnibox` (keyword `tb`)                     | both              | Search the tree from the address bar; needs no permission. Private entries are left out of the suggestions.                                                                                                                                                                                                                                              |
| Access to all pages (`<all_urls>`)           | both, optional    | Asked for when you switch on "Also search the text of pages"; given back when you switch it off.                                                                                                                                                                                                                                                         |
| Access to a WebDAV or Tab-Bat server address | both, optional    | Asked for in the click that connects that storage location; only for that address.                                                                                                                                                                                                                                                                       |
| Data: browsing activity (`browsingActivity`) | Firefox, optional | Asked for in the same click, together with the address: the lists (tabs' addresses and titles) go to that storage location. Declined: not connected. Taken back later in about:addons: nothing more goes there, the sync there pauses with a message, nothing is deleted. Given back when the last WebDAV or server location is removed or switched off. |
| `downloads`                                  | both, optional    | Asked for when you switch on the backup into the download folder.                                                                                                                                                                                                                                                                                        |
| `cookies`                                    | Firefox, optional | Asked for when you switch on "Open saved tabs in their Firefox container": Firefox needs it to open a tab in a container. Tab-Bat reads no cookies.                                                                                                                                                                                                      |

A local folder as storage location uses the browser's own folder permission, given when you choose the folder.

## Questions

Questions and reports go to the issues of the repository; security problems privately, see [SECURITY.md](../SECURITY.md).
