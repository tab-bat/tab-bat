import { shortName } from '../../undo-label';
import { defineMessages } from '../define';

/** What the import reads, for the messages about a file it cannot read. */
const FORMATS_EN =
  'Choose a Tab-Bat backup or export, a Tabs Outliner export, a bookmark file (HTML), OneTab’s list (text or HTML) or Session Buddy’s export (JSON).';
const FORMATS_DE =
  'Wähle ein Backup oder einen Export von Tab-Bat, einen Export von Tabs Outliner, eine Lesezeichen-Datei (HTML), die Liste aus OneTab (Text oder HTML) oder den Export von Session Buddy (JSON).';

/**
 * An undo step that names its entries: what it did, a colon, the first entry's name and how
 * many more. The action comes first, so that a label cut short in a narrow history keeps it.
 */
const namedEn = (action: string, name: string, more: number) =>
  `${action}: “${name}”${more > 0 ? ` and ${more} more` : ''}`;
const namedDe = (action: string, name: string, more: number) =>
  `${action}: „${name}“${more > 0 ? ` und ${more} weitere` : ''}`;

/** What became of the tabs whose titles were to be fetched (`title-run.ts`). */
interface TitlesDone {
  titles: number;
  elsewhere: number;
  none: number;
  left: number;
  total: number;
  stopped: boolean;
  noWindow: boolean;
  /** The browser did not open the private window for the pages (Labs). */
  privateRefused: boolean;
  /** The user has a private window of their own open (Labs, in a private window). */
  privateInUse: boolean;
  /** The title fetched last: a single one is named, so that a wrong one is seen. */
  title: string;
}

function titlesDoneEn({
  titles,
  elsewhere,
  none,
  left,
  total,
  stopped,
  noWindow,
  privateRefused,
  privateInUse,
  title,
}: TitlesDone) {
  const needsWindow = 'This needs an open browser window that is not private.';
  const refused = 'The browser did not open the private window for the pages.';
  const inUse =
    'You have a private window of your own open, and the pages would see its logins. Close it, or turn off “Get titles: in a private window” in Labs.';
  if (total === 1) {
    if (titles === 1) return `Title fetched: “${shortName(title)}”`;
    if (noWindow) return `No title fetched. ${needsWindow}`;
    if (privateRefused) return `No title fetched. ${refused}`;
    if (privateInUse) return `No title fetched. ${inUse}`;
    if (elsewhere === 1) return 'The page went to another address. The tab keeps its title.';
    if (none === 1) return 'The page gave no title. The tab keeps the one it has.';
    if (left === 1) return 'The tab changed in the meantime. It keeps its title.';
    return 'Stopped. No title fetched.';
  }
  return [
    stopped ? 'Stopped.' : '',
    `${titles} of ${total} titles fetched.`,
    elsewhere > 0
      ? `${elsewhere === 1 ? '1 page' : `${elsewhere} pages`} went to another address.`
      : '',
    none > 0 ? `${none === 1 ? '1 page' : `${none} pages`} gave no title.` : '',
    left > 0 ? `${left === 1 ? '1 tab' : `${left} tabs`} changed in the meantime.` : '',
    noWindow ? needsWindow : '',
    privateRefused ? refused : '',
    privateInUse ? inUse : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function titlesDoneDe({
  titles,
  elsewhere,
  none,
  left,
  total,
  stopped,
  noWindow,
  privateRefused,
  privateInUse,
  title,
}: TitlesDone) {
  const needsWindow = 'Dafür muss ein Browserfenster offen sein, das nicht privat ist.';
  const refused = 'Der Browser hat das private Fenster für die Seiten nicht geöffnet.';
  const inUse =
    'Du hast ein eigenes privates Fenster offen, und die Seiten würden dessen Anmeldungen sehen. Schließ es, oder schalte „Titel holen: in einem privaten Fenster“ im Labor aus.';
  if (total === 1) {
    if (titles === 1) return `Titel geholt: „${shortName(title)}“`;
    if (noWindow) return `Kein Titel geholt. ${needsWindow}`;
    if (privateRefused) return `Kein Titel geholt. ${refused}`;
    if (privateInUse) return `Kein Titel geholt. ${inUse}`;
    if (elsewhere === 1) {
      return 'Die Seite hat auf eine andere Adresse geführt. Der Tab behält seinen Titel.';
    }
    if (none === 1) return 'Die Seite hat keinen Titel geliefert. Der Tab behält den, den er hat.';
    if (left === 1) return 'Der Tab hat sich inzwischen geändert. Er behält seinen Titel.';
    return 'Abgebrochen. Kein Titel geholt.';
  }
  return [
    stopped ? 'Abgebrochen.' : '',
    `${titles} von ${total} Titeln geholt.`,
    elsewhere > 0
      ? `${elsewhere === 1 ? '1 Seite hat' : `${elsewhere} Seiten haben`} auf eine andere Adresse geführt.`
      : '',
    none > 0
      ? `${none === 1 ? '1 Seite hat' : `${none} Seiten haben`} keinen Titel geliefert.`
      : '',
    left > 0 ? `${left === 1 ? '1 Tab hat' : `${left} Tabs haben`} sich inzwischen geändert.` : '',
    noWindow ? needsWindow : '',
    privateRefused ? refused : '',
    privateInUse ? inUse : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Notices, undo steps and default names from the background and the tree logic. */
export default defineMessages({
  en: {
    // Default names
    window: 'Window',
    note: 'Note',
    separator: 'Separator',
    group: 'Group',
    tabsWithoutWindow: 'Tabs without a window',

    // Undo steps. One that can name its entries says the same without a name: what was done.
    tabClosed: (name: string) => namedEn('Tab closed', name, 0),
    tabClosedPlain: 'Tab closed',
    syncSharedId:
      'This Tab-Bat shared its device identity with another one (a copied browser profile?) and got a new one. Give it its own name in the settings.',
    roomJoined: 'Join a list',
    syncJoinRequest: (name: string) =>
      `“${name}” wants to join your sync. Check that both devices show the same comparison code, then confirm it in the settings under Storage location.`,
    remoteCopied: (machine: string, windows: number, tabs: number) =>
      `Copied from “${machine}”: ${windows === 1 ? '1 window' : `${windows} windows`}, ${tabs === 1 ? '1 tab' : `${tabs} tabs`}`,
    privateWindowsClosed: (list: string) =>
      `“${list}” no longer opens in private windows. Its private windows were closed and are kept as saved windows in the list.`,
    privateWindowsLeft: (list: string) =>
      `“${list}” no longer opens in private windows. Its private windows were saved in the list. A window with a page that is not saved there stays open. Close it when you no longer need it.`,
    openedInsteadPrivately:
      'Your browser opens every window as a private window, so this one is private too. Its entry stays saved as it is, and Tab-Bat does not save what you do in the private window.',
    openedInsteadAtStart:
      'Your browser opens every window as a private window, so the windows that open at start are private too. Their entries stay saved as they are, and Tab-Bat does not save what you do in the private windows.',
    newWindowPrivate:
      'Your browser opens every window as a private window. The new window is therefore with the private windows, and Tab-Bat does not save it.',
    openPrivatelyAlready:
      'This entry is already open in a private window, because your browser opens every window as a private window.',
    remoteCopyPrivate:
      'Entries of a private list are not copied into another list. To work with them, set the list to Active in the settings under Lists.',
    windowClosed: 'Window closed',
    closeStep: 'Closed',
    othersClosed: (count: number) =>
      count === 1 ? '1 other tab closed' : `${count} other tabs closed`,
    allWindowsClosed: 'All windows closed',
    sidePanelUnavailable:
      'This browser has no side panel for extensions. Tab-Bat shows all windows here in its own window instead.',
    deleteStep: 'Deleted',
    editNote: 'Note edited',
    rename: 'Renamed',
    privateAdopted: 'Keep private windows',
    privateAdoptedInto: (list: string) => `Kept as saved windows in the list “${list}”.`,
    privateUpdated: (name: string) => namedEn('Updated from the private window', name, 0),
    privateUpdatedPlain: 'Updated from the private window',
    privateNotAllowed:
      'Tab-Bat may not open private windows. Allow it on the extension’s page (Chrome: “Allow in Incognito”, Firefox: “Run in Private Windows”).',
    privateNothing: 'There is no web page among them to open privately.',
    lock: 'Open tabs one by one only',
    unlock: 'Open as a whole again',
    keepFromArchive: 'Keep in the list',
    /**
     * "Move to the archive": how many windows went there, how many of the oldest the archive
     * deleted for them, how many stayed because no more fit into it, and how many other
     * entries dragged there with them stayed because only windows go there.
     */
    movedToArchive: (moved: number, dropped: number, full: number, others = 0) =>
      [
        moved === 1 ? 'Window moved to the archive.' : `${moved} windows moved to the archive.`,
        ...(dropped === 0
          ? []
          : [
              dropped === 1
                ? 'It was full, so its oldest window was deleted.'
                : `It was full, so its ${dropped} oldest windows were deleted.`,
            ]),
        ...(full === 0
          ? []
          : [
              full === 1
                ? '1 window stayed in the list because no more windows fit into the archive.'
                : `${full} windows stayed in the list because no more windows fit into the archive.`,
            ]),
        ...(others === 0
          ? []
          : [
              others === 1
                ? '1 other entry stayed where it was.'
                : `${others} other entries stayed where they were.`,
            ]),
      ].join(' '),
    /**
     * `folded`: how many of them are out of sight, in a collapsed section or list, and its name
     * if it is one and has one.
     */
    takenFromArchive: (count: number, folded?: { count: number; name?: string }) =>
      [
        count === 1 ? 'Window moved back to the list.' : `${count} windows moved back to the list.`,
        ...(folded
          ? [
              `${count === 1 ? 'It is' : folded.count === count ? 'They are' : folded.count === 1 ? '1 of them is' : `${folded.count} of them are`} ${
                folded.name
                  ? `under “${folded.name}” (collapsed).`
                  : 'in a collapsed section or list.'
              }`,
            ]
          : []),
      ].join(' '),
    lockedWindow: (title: string) =>
      `“${title}” opens one by one only, not as a whole. To let a tab open with the window, right-click it and choose “Open with the window”, or pin it. You can also open its tabs one by one or select several.`,
    markFavorite: 'Mark as favorite',
    unmarkFavorite: 'Remove favorite',
    insertNote: 'Note inserted',
    insertSeparator: 'Separator inserted',
    changeColor: 'Change color',
    collapseAll: 'Collapse all',
    keepTabs: 'Keep tabs',
    expandAll: 'Expand all',
    linkOpenWindows: 'Link open windows',
    paste: 'Pasted',
    copied: 'Copied',
    importReplacing: 'Import (replaces everything)',
    importStep: 'Import',
    addBackup: 'Add backup',
    moveToNewWindow: 'Moved to a new window',
    groupTogether: 'Tabs grouped',
    mergeWindows: 'Windows merged',
    move: 'Moved',
    // Undo steps that name their entries: the first one's name, and how many more
    moved: (name: string, more: number) => namedEn('Moved', name, more),
    copiedNamed: (name: string, more: number) => namedEn('Copied', name, more),
    renamed: (name: string) => namedEn('Renamed', name, 0),
    noteEdited: (name: string) => namedEn('Note edited', name, 0),
    noteInserted: (name: string) => namedEn('Note inserted', name, 0),
    pasted: (name: string, more: number) => namedEn('Pasted', name, more),
    closedNamed: (name: string, more: number) => namedEn('Closed', name, more),
    deletedNamed: (name: string, more: number) => namedEn('Deleted', name, more),
    deletedWithChildren: (name: string, more: number) =>
      namedEn('Deleted with child tabs', name, more),
    closedOrDeletedNamed: (name: string, more: number) => namedEn('Closed or deleted', name, more),
    opened: (name: string, more: number) => namedEn('Opened', name, more),
    keptOlder: (name: string, more: number) => namedEn('Kept only the older one', name, more),
    keptOlderPlain: 'Kept only the older one',
    mergedInto: (name: string) => namedEn('Windows merged into', name, 0),
    flattened: (name: string) => namedEn('Hierarchy flattened', name, 0),
    movedToNewWindow: (name: string, more: number) => namedEn('Moved to a new window', name, more),
    grouped: (name: string, more: number) => namedEn('Grouped', name, more),
    getTitles: 'Titles fetched',
    titlesFetched: (name: string, more: number) => namedEn('Title fetched', name, more),
    /** A step named after its menu entry, with the entries it changed. */
    withEntries: (label: string, name: string, more: number) => namedEn(label, name, more),
    sortedBy: {
      name: 'Windows sorted by name (A to Z)',
      tabs: 'Windows sorted by tab count (most first)',
      used: 'Windows sorted by last used (latest first)',
    },
    sortedByReversed: {
      name: 'Windows sorted by name (Z to A)',
      tabs: 'Windows sorted by tab count (fewest first)',
      used: 'Windows sorted by last used (oldest first)',
    },
    tabsOpened: (count: number) => (count === 1 ? '1 tab opened' : `${count} tabs opened`),
    tabsOpenedIn: (name: string, count: number) =>
      namedEn(count === 1 ? '1 tab opened in' : `${count} tabs opened in`, name, 0),
    tabsUnloaded: (unloaded: number, failed: number, audible: number) =>
      [
        unloaded === 1 ? '1 tab unloaded.' : `${unloaded} tabs unloaded.`,
        failed > 0
          ? `The browser did not unload ${failed === 1 ? '1 tab' : `${failed} tabs`}.`
          : '',
        audible > 0 ? 'Tabs that play sound stay loaded.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    titlesDone: (done: TitlesDone) => titlesDoneEn(done),
    titlesInterrupted:
      'Tab-Bat stopped while it was getting titles. Those already fetched stay. Start it again for the others.',
    windowsRecognized: (names: string) => `Window recognized: ${names}`,
    everythingDeleted: 'Everything deleted',

    // Notices
    windowsSorted: {
      name: 'Windows sorted by name (A to Z).',
      tabs: 'Windows sorted by tab count (most first).',
      used: 'Windows sorted by last used (latest first).',
    },
    windowsSortedReversed: {
      name: 'Windows sorted by name (Z to A).',
      tabs: 'Windows sorted by tab count (fewest first).',
      used: 'Windows sorted by last used (oldest first).',
    },
    windowsAlreadySorted: 'The windows are already in this order.',
    windowsLinked: (linked: number, unclear: number) => {
      const windows = (count: number) => (count === 1 ? '1 open window' : `${count} open windows`);
      const done =
        linked === 0 ? 'No open window linked.' : `${windows(linked)} linked to saved ones.`;
      if (unclear === 0) return linked === 0 ? 'No open window matches a saved one.' : done;
      return `${done} ${windows(unclear)} ${unclear === 1 ? 'has no clear match and stays as it is' : 'have no clear match and stay as they are'}.`;
    },
    itemsPasted: (count: number) => (count === 1 ? '1 entry pasted.' : `${count} entries pasted.`),
    backupSaved: (count: number) => `Backup saved (${count} in total).`,
    backupGone: 'This backup no longer exists.',
    locationBackupGone:
      'This backup is no longer in the storage location. A newer one has taken its place. Open “Backup from a storage location …” again and choose another one.',
    backupPartsPick:
      'This backup was too large for one file and is in several. Pick it together with its parts (the files of the same name with .part1-…, .part2-… and so on), or add it with ⋯ → “Backup from a storage location …”.',
    backupPartsMissing:
      'Not every part of this backup could be read (it is in several files). Try again in a while, or choose another one.',
    groupingRefused: 'The browser refused to group the tabs (for example pinned tabs).',
    omniboxDefault: 'Search Tab-Bat: saved and open tabs and windows',
    omniboxOpen: 'open',
    omniboxSaved: 'saved',
    omniboxWindow: 'window',
    movingRefused: 'The browser refused to move the tabs (for example pinned tabs).',
    moveTargetGone:
      'Nothing was moved. The target is no longer there, or the entry cannot go there now.',
    /** A step whose names went with the private window they were in. */
    changeStep: 'Changed',
    undone: (label: string) => `${label} (undone)`,
    redone: (label: string) => `${label} (redone)`,
    undoneSteps: (count: number) => `Undone: ${count} steps`,
    redoneSteps: (count: number) => `Redone: ${count} steps`,
    stepGone: (kind: 'undo' | 'redo'): string =>
      kind === 'undo'
        ? 'That step is no longer in the history. Nothing was undone.'
        : 'That step is no longer in the history. Nothing was redone.',
    stoppedAtPrivate: (kind: 'undo' | 'redo'): string =>
      kind === 'undo'
        ? 'Stopped before a step that would take entries out of a private list. Undo it on its own to be asked first.'
        : 'Stopped before a step that would take entries out of a private list. Redo it on its own to be asked first.',
    tabNotOpened: (title: string) => `“${title}” could not be opened. Try again in a moment.`,
    tabsNotOpened: (count: number) =>
      count === 1
        ? 'The tab could not be opened. Try again in a moment.'
        : `The ${count} tabs could not be opened. Try again in a moment.`,
    windowNotOpened: 'The window could not be opened. Try again in a moment.',
    windowSlow:
      'The window is taking a long time to open. It stays saved. If the browser opens it after all, the tree shows it as open.',
    newWindowSlow: 'The window is taking a long time to open. It may still appear in a moment.',
    windowNotRemembered:
      'The window was not opened because the browser has no room left to remember private windows until it is closed. It stays saved. Try again in a moment, or close private windows to make room.',
    openedAsPlaceholders: (titles: string[]) =>
      `Opened as placeholders because the browser refused to open them: ${titles.map((t) => `“${t}”`).join(', ')}`,
    notMovedPrivately: (titles: string[]) =>
      `Only web pages open in a private window. Not moved, still open: ${titles.map((t) => `“${t}”`).join(', ')}`,
    notOpenedPrivately: (titles: string[]) =>
      `Only web pages open in a private window. Not opened, still saved: ${titles.map((t) => `“${t}”`).join(', ')}`,
    syncedTabsNotOpened: (count: number) =>
      count === 1
        ? '1 tab came from another device into a window open here: more than Tab-Bat opens by itself. It is saved in the window. Open it from the tree.'
        : `${count} tabs came from another device into a window open here: too many to open at once. They are saved in the window. Open them from the tree.`,
    syncedCloseKept: (count: number) =>
      count === 1
        ? 'Another device deleted 1 tab that is open here: more than Tab-Bat closes by itself. It stays open, and once you close it, it is gone here too.'
        : `Another device deleted ${count} tabs that are open here: too many to close at once. They stay open, and once you close them, they are gone here too.`,
    quoted: (title: string) => `“${title}”`,
    windowsStayedOpen: (count: number) =>
      count === 1
        ? 'The window did not close, perhaps because one of its pages asks first. It is back in the tree.'
        : `${count} windows did not close, perhaps because one of their pages asks first. They are back in the tree.`,
    windowAdopted: (names: string) => `New window recognized as saved window ${names}.`,
    windowMirrored: (names: string) =>
      `This window is open on ${names} too. When tabs open, close or move, both follow along.`,
    mainList: 'My list',
    listNoKey: 'The key of this list is not on this device.',
    listBadKey: 'That is not a key (TBK-…). Check it for typos.',
    listGone: 'This list no longer exists.',
    listNotPrivate: 'This list is not private, so its backups stay as they are.',
    listKeyChangeNotWaiting: 'The key change of this list does not wait any more.',
    listKeyLocked:
      'This list is locked on this device, so its key cannot change here. Enter its current key under “Join a private list” first.',
    listKeyNotLoaded:
      'Its key can change only while the list is loaded on this device. Set it to “Active” or “Read only”, wait for the next sync, and try again.',
    nextOnCloseStep: 'Tab by tab',
    /** Undo: a tab moved to another place in the queue. */
    queueStep: 'Move in the queue',
    notTabByTab: 'This window is no longer worked tab by tab, so no next tab opened.',
    nextTabNone: 'No saved tab left in this window.',
    splitRefused:
      'Chrome could not show these tabs side by side (both pinned or both not, in the same group?).',
    nextTabDone: 'You have been through all tabs of this window.',
    nextTabWrapped: 'Back to the top of the window',
    privateEntriesLeft: (count: number) =>
      count === 1
        ? '1 entry of a private list not loaded here left out'
        : `${count} entries of private lists not loaded here left out`,
    entriesNotActive: (count: number, list: string) =>
      `${count === 1 ? '1 entry' : `${count} entries`} of the list “${list}” left out`,
    notActiveNext: (names: readonly string[]): string => {
      const lists = names.map((name) => `“${name}”`).join(', ');
      return names.length === 1
        ? `The list ${lists} is not active on this device. To add what was left out, set it to “Active” in Settings → Lists, then add the backup or file again.`
        : `The lists ${lists} are not active on this device. To add what was left out, set them to “Active” in Settings → Lists, then add the backup or file again.`;
    },
    stillLoadingNext: (names: readonly string[]): string => {
      const lists = names.map((name) => `“${name}”`).join(', ');
      return names.length === 1
        ? `The list ${lists} is still being loaded. Add the backup or file again in a moment.`
        : `The lists ${lists} are still being loaded. Add the backup or file again in a moment.`;
    },
    privateListsLocked: (count: number) =>
      count === 1
        ? '1 private list not imported: its key is missing'
        : `${count} private lists not imported: their keys are missing`,
    listNotInvite: 'That is not an invitation code (TBL-…).',
    listJoinNoPlace: 'Joining needs a storage location (folder, WebDAV or Tab-Bat server).',
    listJoinRequest: (device: string, list: string) =>
      `${device} asks to join the private list “${list}”. Confirm in the settings under Lists.`,
    listDeletionAsk: (list: string, by?: string) =>
      `The list “${list}” was deleted ${by ? `on ${by}` : 'on another device'}, but you use it here. It stays until you decide in the settings under Lists.`,
    listDeletedElsewhere: (list: string, by?: string) =>
      `The list “${list}” was deleted ${by ? `on ${by}` : 'on another device'}, so it is deleted here as well. A backup from before is under ⋯ → Automatic backups.`,
    list: 'list',
    lastList: 'The last list cannot be deleted.',
    importedList: 'Imported list',
    lostList: 'Recovered list',
    foundAgain: 'Found again',
    downloadBackupFailed: (why: string) =>
      `The backup into the download folder did not complete (${why}). Nothing was deleted there. Tab-Bat tries again with the next backup.`,
    tabsFilledIn: (count: number) =>
      count === 1
        ? '1 tab there got its note or favorite mark back'
        : `${count} tabs there got their note or favorite mark back`,
    replaceLocked:
      'Nothing was replaced: a private list in the file could not be opened (key missing or mistyped).',
    replaceEmpty: 'Nothing was replaced: the file has no windows.',
    replaceNotActive:
      'Nothing was replaced: everything in the file belongs to lists that are not active on this device or are still being loaded. Set them to “Active” in Settings → Lists or wait a moment, then import the file again.',
    dbNewer:
      'Your data was saved by a newer Tab-Bat, and this version cannot read it. Update Tab-Bat. Nothing was changed.',
    dbFailed:
      'Tab-Bat could not open its database. Nothing was changed. Restarting the browser may help.',
    archiveShrunk: 'Archive made smaller',
    archivedKeptSaved: (count: number) =>
      count === 1
        ? '1 archived window came in as a saved window: more than the archive keeps'
        : `${count} archived windows came in as saved windows: more than the archive keeps`,
    firstListNotSent:
      'The first list could not be prepared for syncing, so nothing of it was sent. It stays on this device as it is, and Tab-Bat tries again with every round. If it is private and this message stays, give it a new key in Settings → Lists.',
    listPacksWaiting:
      'Some changes from other devices cannot be read yet. They have not fully arrived, are damaged, or come from a newer version of Tab-Bat. In the last case, update Tab-Bat here. Tab-Bat tries again with every round.',
    saveFailed: (reason: string) =>
      `Saving failed (${reason}). Tab-Bat keeps the changes and tries again with the next one. Is the disk full?`,
    saveRecovered: 'Saving works again; nothing was lost.',

    // The toolbar icon's tooltip while it shows "!"
    toolbarSaveFailed: 'Saving failed. Tab-Bat keeps the changes and tries again.',
    toolbarSyncProblem: (lines: readonly string[]) => ['Sync problem.', ...lines].join('\n'),
    privateNotKept:
      'The browser has no room left to remember the private windows’ entries until it is closed. While Tab-Bat runs, nothing is lost, and it tries again. If Tab-Bat stops before that works, their nesting and notes are gone. The private windows themselves stay open.',
    saveLostBefore:
      'Last time, saving failed until Tab-Bat stopped, so its latest changes may be missing. Check the tree. Earlier states are under ⋯ → Automatic backups.',
    startNotMatched:
      'Tab-Bat could not read the open windows at the start, so they show as saved windows for now. Restart the browser to link them again.',
    pageTextBlocked:
      '“Also search the text of pages” is on, but the browser does not allow Tab-Bat to read pages right now, so no new page text is kept. Allow it again under Settings → Search. What was already read stays.',
    startFailed: (reason: string) =>
      `Tab-Bat did not start completely (${reason}). Restart the browser. If it happens again, save the diagnostic log (menu ⋯) and send it along.`,
    noTree: 'Tab-Bat did not start, so there is no tree to show. Restart the browser.',
    treeFailed: (reason: string) =>
      `Tab-Bat could not read its tree (${reason}), so there is nothing to show. Nothing was changed. Restart the browser.`,
    backupFailed: (reason: string) =>
      `The automatic backup failed (${reason}). Tab-Bat tries again in 10 minutes.`,
    clearFailed: (reason: string) => `Nothing was deleted, and everything is as it was. ${reason}`,
    backupFailedNothingDeleted: (reason: string) =>
      `The backup before deleting failed (${reason}). Nothing was deleted.`,
    backupMissing: (count: number) =>
      count === 1
        ? 'a private list could not go into it: its key is not on this device'
        : `${count} private lists could not go into it: their keys are not on this device`,
    backupMissingLists: (count: number) =>
      `${count === 1 ? '1 private list is' : `${count} private lists are`} not in the backups, because ${count === 1 ? 'its key is' : 'their keys are'} not on this device. Enter ${count === 1 ? 'its key' : 'their keys'} under Settings → Lists → “Join a private list”, or leave ${count === 1 ? 'the list' : 'the lists'} there. Until then, nothing is deleted that needs a backup first.`,
    backupNothing: 'Nothing to back up: the tree is empty.',
    passphraseTooShort: (min: number) => `The passphrase needs at least ${min} characters.`,
    crashBroughtBack: (count: number) =>
      count === 1
        ? 'Tab-Bat was not closed properly last time and lost its latest changes. It brought one entry back from its sync data. An entry you deleted shortly before may be back too.'
        : `Tab-Bat was not closed properly last time and lost its latest changes. It brought ${count} entries back from its sync data. Entries you deleted shortly before may be back too.`,
    listsLost: (count: number) =>
      count === 1
        ? 'Tab-Bat found entries of a list whose name and settings are gone. They are in the private list “Recovered list”, which is neither synced nor in your backups. If a storage location still has the list, its name comes back with the next sync. Otherwise you can rename the list, make it public or delete it in Settings → Lists.'
        : `Tab-Bat found entries of ${count} lists whose names and settings are gone. They are in private lists named “Recovered list”, which are neither synced nor in your backups. If a storage location still has a list, its name comes back with the next sync. Otherwise you can rename the lists, make them public or delete them in Settings → Lists.`,
    treeHealed: (count: number) =>
      `The tree was damaged: ${count === 1 ? '1 entry could not be reached and is' : `${count} entries could not be reached and are`} back now (some in the window “Found again”).`,
    allDeleted:
      'All windows and tabs deleted. The previous state is under “Automatic backups”; Undo also brings it back.',
    noNewWindows: 'No new windows',
    windowsAdded: (windows: number, tabs: number) =>
      `${windows === 1 ? '1 window' : `${windows} windows`} with ${tabs === 1 ? '1 tab' : `${tabs} tabs`} added`,
    ofThemLinked: (count: number) =>
      `${count} of them linked to ${count === 1 ? 'an open window' : 'open windows'}`,
    alreadyPresent: (count: number) =>
      count === 1
        ? '1 window was already there and was only completed'
        : `${count} windows were already there and were only completed`,
    twinsDiffer: (count: number) =>
      count === 1
        ? '1 of them has another name or arrangement in the file: kept as it is here'
        : `${count} of them have another name or arrangement in the file: kept as they are here`,
    entriesRepaired: (count: number) =>
      count === 1
        ? '1 entry of the file was damaged and was repaired or left out'
        : `${count} entries of the file were damaged and were repaired or left out`,
    replaceFailed: (reason: string) =>
      `Nothing was replaced (${reason}), and everything is as it was. The backup made before is under ⋯ → Automatic backups.`,

    // Import errors
    notJson: `Tab-Bat cannot read this file. ${FORMATS_EN}`,
    notAnExport: `The file is not one Tab-Bat can import. ${FORMATS_EN}`,
    newerVersion:
      'The file comes from a newer version of Tab-Bat. Update Tab-Bat, then import it again.',
    oldBackup:
      'This backup was made by a Tab-Bat older than 0.48.12 and can no longer be read. Make a new backup with the current version.',
    damaged: 'The file is damaged. Try another one, for example an automatic backup (⋯ menu).',
    fileTooLarge: (megabytes: number) =>
      `The file is too large (more than ${megabytes} MB) for a backup, an export or settings. Check that you picked the right file.`,
  },
  de: {
    window: 'Fenster',
    note: 'Notiz',
    separator: 'Trenner',
    group: 'Gruppe',
    tabsWithoutWindow: 'Tabs ohne Fenster',

    tabClosed: (name: string) => namedDe('Tab geschlossen', name, 0),
    tabClosedPlain: 'Tab geschlossen',
    syncSharedId:
      'Dieses Tab-Bat teilte seine Geräte-Kennung mit einem anderen (kopiertes Browserprofil?) und hat eine neue bekommen. Gib ihm in den Einstellungen einen eigenen Namen.',
    roomJoined: 'Liste beitreten',
    syncJoinRequest: (name: string) =>
      `„${name}“ möchte deinem Abgleich beitreten. Vergleiche auf beiden Geräten den Vergleichscode und bestätige es dann in den Einstellungen unter Speicherort.`,
    remoteCopied: (machine: string, windows: number, tabs: number) =>
      `Von „${machine}“ übernommen: ${windows === 1 ? '1 Fenster' : `${windows} Fenster`}, ${tabs === 1 ? '1 Tab' : `${tabs} Tabs`}`,
    privateWindowsClosed: (list: string) =>
      `„${list}“ öffnet sich nicht mehr in privaten Fenstern. Die privaten Fenster der Liste wurden geschlossen und bleiben in ihr gespeichert.`,
    privateWindowsLeft: (list: string) =>
      `„${list}“ öffnet sich nicht mehr in privaten Fenstern. Die privaten Fenster der Liste wurden in ihr gespeichert. Ein Fenster mit einer Seite, die dort nicht gespeichert ist, bleibt offen. Schließ es, wenn du es nicht mehr brauchst.`,
    openedInsteadPrivately:
      'Dein Browser öffnet jedes Fenster als privates Fenster, also auch dieses. Der Eintrag bleibt gespeichert, wie er ist. Was du im privaten Fenster machst, speichert Tab-Bat nicht.',
    openedInsteadAtStart:
      'Dein Browser öffnet jedes Fenster als privates Fenster, also auch die Fenster, die beim Start aufgehen. Die Einträge bleiben gespeichert, wie sie sind. Was du in den privaten Fenstern machst, speichert Tab-Bat nicht.',
    newWindowPrivate:
      'Dein Browser öffnet jedes Fenster als privates Fenster. Das neue Fenster steht deshalb bei den privaten Fenstern, und Tab-Bat speichert es nicht.',
    openPrivatelyAlready:
      'Dieser Eintrag ist schon in einem privaten Fenster offen, weil dein Browser jedes Fenster als privates Fenster öffnet.',
    remoteCopyPrivate:
      'Einträge einer privaten Liste werden nicht in eine andere Liste übernommen. Um mit ihnen zu arbeiten, stell die Liste in den Einstellungen unter Listen auf Aktiv.',
    windowClosed: 'Fenster geschlossen',
    closeStep: 'Geschlossen',
    othersClosed: (count: number) =>
      count === 1 ? '1 anderer Tab geschlossen' : `${count} andere Tabs geschlossen`,
    allWindowsClosed: 'Alle Fenster geschlossen',
    sidePanelUnavailable:
      'Dieser Browser hat keine Seitenleiste für Erweiterungen. Tab-Bat zeigt alle Fenster stattdessen hier in seinem eigenen Fenster.',
    deleteStep: 'Gelöscht',
    editNote: 'Notiz bearbeitet',
    rename: 'Umbenannt',
    privateAdopted: 'Private Fenster übernehmen',
    privateAdoptedInto: (list: string) =>
      `Als gespeicherte Fenster in die Liste „${list}“ übernommen.`,
    privateUpdated: (name: string) => namedDe('Aus dem privaten Fenster aktualisiert', name, 0),
    privateUpdatedPlain: 'Aus dem privaten Fenster aktualisiert',
    privateNotAllowed:
      'Tab-Bat darf keine privaten Fenster öffnen. Erlaube es auf der Seite der Erweiterung (Chrome: „Im Inkognitomodus zulassen“, Firefox: „In privaten Fenstern ausführen“).',
    privateNothing: 'Darunter ist keine Webseite, die sich privat öffnen ließe.',
    lock: 'Nur einzeln öffnen',
    unlock: 'Wieder als Ganzes öffnen',
    keepFromArchive: 'In der Liste behalten',
    movedToArchive: (moved: number, dropped: number, full: number, others = 0) =>
      [
        moved === 1 ? 'Fenster ins Archiv verschoben.' : `${moved} Fenster ins Archiv verschoben.`,
        ...(dropped === 0
          ? []
          : [
              dropped === 1
                ? 'Es war voll, deshalb wurde sein ältestes Fenster gelöscht.'
                : `Es war voll, deshalb wurden seine ${dropped} ältesten Fenster gelöscht.`,
            ]),
        ...(full === 0
          ? []
          : [
              full === 1
                ? '1 Fenster blieb in der Liste, weil nicht mehr Fenster ins Archiv passen.'
                : `${full} Fenster blieben in der Liste, weil nicht mehr Fenster ins Archiv passen.`,
            ]),
        ...(others === 0
          ? []
          : [
              others === 1
                ? '1 anderer Eintrag blieb, wo er war.'
                : `${others} andere Einträge blieben, wo sie waren.`,
            ]),
      ].join(' '),
    takenFromArchive: (count: number, folded?: { count: number; name?: string }) =>
      [
        count === 1
          ? 'Fenster in die Liste zurückgeholt.'
          : `${count} Fenster in die Liste zurückgeholt.`,
        ...(folded
          ? [
              `${count === 1 ? 'Es steht' : folded.count === count ? 'Sie stehen' : folded.count === 1 ? '1 davon steht' : `${folded.count} davon stehen`} ${
                folded.name
                  ? `unter „${folded.name}“ (zugeklappt).`
                  : 'in einem zugeklappten Abschnitt oder einer zugeklappten Liste.'
              }`,
            ]
          : []),
      ].join(' '),
    lockedWindow: (title: string) =>
      `„${title}“ öffnet sich nur einzeln, nicht als Ganzes. Soll ein Tab mit dem Fenster aufgehen, wähle in seinem Kontextmenü „Mit dem Fenster öffnen“ oder hefte ihn an. Du kannst die Tabs auch einzeln öffnen oder mehrere auswählen.`,
    markFavorite: 'Als Favorit markieren',
    unmarkFavorite: 'Favorit entfernen',
    insertNote: 'Notiz eingefügt',
    insertSeparator: 'Trenner eingefügt',
    changeColor: 'Farbe ändern',
    collapseAll: 'Alle zuklappen',
    keepTabs: 'Tabs behalten',
    expandAll: 'Alle aufklappen',
    linkOpenWindows: 'Offene Fenster verknüpfen',
    paste: 'Eingefügt',
    copied: 'Kopiert',
    importReplacing: 'Import (ersetzt alles)',
    importStep: 'Import',
    addBackup: 'Backup hinzufügen',
    moveToNewWindow: 'In ein neues Fenster verschoben',
    groupTogether: 'Als Gruppe zusammengefasst',
    mergeWindows: 'Fenster zusammengeführt',
    move: 'Verschoben',
    moved: (name: string, more: number) => namedDe('Verschoben', name, more),
    copiedNamed: (name: string, more: number) => namedDe('Kopiert', name, more),
    renamed: (name: string) => namedDe('Umbenannt', name, 0),
    noteEdited: (name: string) => namedDe('Notiz bearbeitet', name, 0),
    noteInserted: (name: string) => namedDe('Notiz eingefügt', name, 0),
    pasted: (name: string, more: number) => namedDe('Eingefügt', name, more),
    closedNamed: (name: string, more: number) => namedDe('Geschlossen', name, more),
    deletedNamed: (name: string, more: number) => namedDe('Gelöscht', name, more),
    deletedWithChildren: (name: string, more: number) =>
      namedDe('Mit Unter-Tabs gelöscht', name, more),
    closedOrDeletedNamed: (name: string, more: number) =>
      namedDe('Geschlossen oder gelöscht', name, more),
    opened: (name: string, more: number) => namedDe('Geöffnet', name, more),
    keptOlder: (name: string, more: number) => namedDe('Nur den älteren behalten', name, more),
    keptOlderPlain: 'Nur den älteren behalten',
    mergedInto: (name: string) => namedDe('Fenster zusammengeführt in', name, 0),
    flattened: (name: string) => namedDe('Hierarchie aufgelöst', name, 0),
    movedToNewWindow: (name: string, more: number) =>
      namedDe('In neues Fenster verschoben', name, more),
    grouped: (name: string, more: number) => namedDe('Als Gruppe zusammengefasst', name, more),
    getTitles: 'Titel geholt',
    titlesFetched: (name: string, more: number) => namedDe('Titel geholt', name, more),
    withEntries: (label: string, name: string, more: number) => namedDe(label, name, more),
    sortedBy: {
      name: 'Fenster nach Name sortiert (A bis Z)',
      tabs: 'Fenster nach Anzahl der Tabs sortiert (meiste zuerst)',
      used: 'Fenster nach letzter Nutzung sortiert (neueste zuerst)',
    },
    sortedByReversed: {
      name: 'Fenster nach Name sortiert (Z bis A)',
      tabs: 'Fenster nach Anzahl der Tabs sortiert (wenigste zuerst)',
      used: 'Fenster nach letzter Nutzung sortiert (älteste zuerst)',
    },
    tabsOpened: (count: number) => (count === 1 ? '1 Tab geöffnet' : `${count} Tabs geöffnet`),
    tabsOpenedIn: (name: string, count: number) =>
      namedDe(count === 1 ? '1 Tab geöffnet in' : `${count} Tabs geöffnet in`, name, 0),
    tabsUnloaded: (unloaded: number, failed: number, audible: number) =>
      [
        unloaded === 1 ? '1 Tab entladen.' : `${unloaded} Tabs entladen.`,
        failed > 0
          ? `${failed === 1 ? '1 Tab hat' : `${failed} Tabs hat`} der Browser nicht entladen.`
          : '',
        audible > 0 ? 'Tabs, die Ton abspielen, bleiben geladen.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    titlesDone: (done: TitlesDone) => titlesDoneDe(done),
    titlesInterrupted:
      'Tab-Bat wurde beendet, während es Titel geholt hat. Die schon geholten bleiben. Für die übrigen starte es noch einmal.',
    windowsRecognized: (names: string) => `Fenster erkannt: ${names}`,
    everythingDeleted: 'Alles gelöscht',

    windowsSorted: {
      name: 'Fenster nach Name sortiert (A bis Z).',
      tabs: 'Fenster nach Anzahl der Tabs sortiert (meiste zuerst).',
      used: 'Fenster nach letzter Nutzung sortiert (neueste zuerst).',
    },
    windowsSortedReversed: {
      name: 'Fenster nach Name sortiert (Z bis A).',
      tabs: 'Fenster nach Anzahl der Tabs sortiert (wenigste zuerst).',
      used: 'Fenster nach letzter Nutzung sortiert (älteste zuerst).',
    },
    windowsAlreadySorted: 'Die Fenster sind schon in dieser Reihenfolge.',
    windowsLinked: (linked: number, unclear: number) => {
      const windows = (count: number) =>
        count === 1 ? '1 offenes Fenster' : `${count} offene Fenster`;
      const done =
        linked === 0
          ? 'Kein offenes Fenster verknüpft.'
          : `${windows(linked)} mit gespeicherten verknüpft.`;
      if (unclear === 0) {
        return linked === 0 ? 'Kein offenes Fenster passt zu einem gespeicherten.' : done;
      }
      return `${done} ${windows(unclear)} ${unclear === 1 ? 'passt nicht eindeutig und bleibt, wie es ist' : 'passen nicht eindeutig und bleiben, wie sie sind'}.`;
    },
    itemsPasted: (count: number) =>
      count === 1 ? '1 Eintrag eingefügt.' : `${count} Einträge eingefügt.`,
    backupSaved: (count: number) => `Backup gespeichert (${count} vorhanden).`,
    backupGone: 'Dieses Backup gibt es nicht mehr.',
    locationBackupGone:
      'Dieses Backup ist nicht mehr im Speicherort. Ein neueres hat seinen Platz eingenommen. Öffne „Backup aus einem Speicherort …“ noch einmal und wähle ein anderes.',
    backupPartsPick:
      'Dieses Backup war für eine Datei zu groß und liegt in mehreren. Wähle es zusammen mit seinen Teilen aus (die Dateien gleichen Namens mit .part1-…, .part2-… usw.), oder füge es über ⋯ → „Backup aus einem Speicherort …“ hinzu.',
    backupPartsMissing:
      'Nicht alle Teile dieses Backups ließen sich lesen (es liegt in mehreren Dateien). Versuche es später noch einmal, oder wähle ein anderes.',
    groupingRefused:
      'Der Browser hat das Gruppieren abgelehnt (zum Beispiel bei angehefteten Tabs).',
    omniboxDefault: 'In Tab-Bat suchen: gespeicherte und offene Tabs und Fenster',
    omniboxOpen: 'offen',
    omniboxSaved: 'gespeichert',
    omniboxWindow: 'Fenster',
    movingRefused:
      'Der Browser hat das Verschieben abgelehnt (zum Beispiel bei angehefteten Tabs).',
    moveTargetGone:
      'Nichts wurde verschoben. Das Ziel gibt es nicht mehr, oder der Eintrag kann jetzt nicht dorthin.',
    changeStep: 'Geändert',
    undone: (label: string) => `${label} (rückgängig gemacht)`,
    redone: (label: string) => `${label} (wiederholt)`,
    undoneSteps: (count: number) => `Rückgängig: ${count} Schritte`,
    redoneSteps: (count: number) => `Wiederholt: ${count} Schritte`,
    stepGone: (kind: 'undo' | 'redo'): string =>
      kind === 'undo'
        ? 'Diesen Schritt gibt es im Verlauf nicht mehr. Es wurde nichts rückgängig gemacht.'
        : 'Diesen Schritt gibt es im Verlauf nicht mehr. Es wurde nichts wiederholt.',
    stoppedAtPrivate: (kind: 'undo' | 'redo'): string =>
      kind === 'undo'
        ? 'Angehalten vor einem Schritt, der Einträge aus einer privaten Liste nehmen würde. Mach ihn einzeln rückgängig, dann wirst du vorher gefragt.'
        : 'Angehalten vor einem Schritt, der Einträge aus einer privaten Liste nehmen würde. Wiederhole ihn einzeln, dann wirst du vorher gefragt.',
    tabNotOpened: (title: string) =>
      `„${title}“ konnte nicht geöffnet werden. Versuch es gleich noch einmal.`,
    tabsNotOpened: (count: number) =>
      count === 1
        ? 'Der Tab konnte nicht geöffnet werden. Versuch es gleich noch einmal.'
        : `Die ${count} Tabs konnten nicht geöffnet werden. Versuch es gleich noch einmal.`,
    windowNotOpened: 'Das Fenster konnte nicht geöffnet werden. Versuch es gleich noch einmal.',
    windowSlow:
      'Das Fenster braucht lange zum Öffnen. Es bleibt gespeichert. Öffnet der Browser es doch noch, zeigt der Baum es als offen.',
    newWindowSlow: 'Das Fenster braucht lange zum Öffnen. Vielleicht erscheint es gleich noch.',
    windowNotRemembered:
      'Das Fenster wurde nicht geöffnet, weil der Browser keinen Platz mehr hat, um sich private Fenster zu merken, bis er geschlossen wird. Es bleibt gespeichert. Versuch es gleich noch einmal oder schließ private Fenster, damit Platz wird.',
    openedAsPlaceholders: (titles: string[]) =>
      `Als Platzhalter geöffnet, weil der Browser sie nicht öffnen wollte: ${titles.map((t) => `„${t}“`).join(', ')}`,
    notMovedPrivately: (titles: string[]) =>
      `In einem privaten Fenster öffnen sich nur Webseiten. Nicht verschoben, weiter offen: ${titles.map((t) => `„${t}“`).join(', ')}`,
    notOpenedPrivately: (titles: string[]) =>
      `In einem privaten Fenster öffnen sich nur Webseiten. Nicht geöffnet, weiter gespeichert: ${titles.map((t) => `„${t}“`).join(', ')}`,
    syncedTabsNotOpened: (count: number) =>
      count === 1
        ? '1 Tab ist von einem anderen Gerät in ein hier offenes Fenster gekommen: mehr, als sich von selbst öffnet. Er ist im Fenster gespeichert. Öffne ihn aus dem Baum.'
        : `${count} Tabs sind von einem anderen Gerät in ein hier offenes Fenster gekommen: zu viele, um sie auf einmal zu öffnen. Sie sind im Fenster gespeichert. Öffne sie aus dem Baum.`,
    syncedCloseKept: (count: number) =>
      count === 1
        ? 'Ein anderes Gerät hat 1 Tab gelöscht, der hier offen ist: mehr, als sich von selbst schließt. Er bleibt offen, und sobald du ihn schließt, ist er auch hier weg.'
        : `Ein anderes Gerät hat ${count} Tabs gelöscht, die hier offen sind: zu viele, um sie auf einmal zu schließen. Sie bleiben offen, und sobald du sie schließt, sind sie auch hier weg.`,
    quoted: (title: string) => `„${title}“`,
    windowsStayedOpen: (count: number) =>
      count === 1
        ? 'Das Fenster ist noch offen, vielleicht weil eine seiner Seiten erst nachfragt. Es ist wieder im Baum.'
        : `${count} Fenster sind noch offen, vielleicht weil eine ihrer Seiten erst nachfragt. Sie sind wieder im Baum.`,
    windowAdopted: (names: string) => `Neues Fenster als gespeichertes Fenster ${names} erkannt.`,
    windowMirrored: (names: string) =>
      `Dieses Fenster ist auch auf ${names} offen. Gehen Tabs auf oder zu oder werden sie verschoben, ziehen beide mit.`,
    mainList: 'Meine Liste',
    listNoKey: 'Der Schlüssel dieser Liste liegt nicht auf diesem Gerät.',
    listBadKey: 'Das ist kein Schlüssel (TBK-…). Prüf ihn auf Tippfehler.',
    listGone: 'Diese Liste gibt es nicht mehr.',
    listNotPrivate: 'Diese Liste ist nicht privat, darum bleiben ihre Backups, wie sie sind.',
    listKeyChangeNotWaiting: 'Der Schlüsselwechsel dieser Liste wartet nicht mehr.',
    listKeyLocked:
      'Diese Liste ist auf diesem Gerät gesperrt, darum lässt sich ihr Schlüssel hier nicht ändern. Gib zuerst unter „Einer privaten Liste beitreten“ ihren aktuellen Schlüssel ein.',
    listKeyNotLoaded:
      'Der Schlüssel der Liste lässt sich nur ändern, solange sie auf diesem Gerät geladen ist. Stell sie auf „Aktiv“ oder „Nur lesen“, warte den nächsten Abgleich ab und versuch es noch einmal.',
    nextOnCloseStep: 'Tab für Tab',
    queueStep: 'In der Warteschlange verschieben',
    notTabByTab:
      'Dieses Fenster wird nicht mehr Tab für Tab abgearbeitet, darum ging kein nächster Tab auf.',
    nextTabNone: 'Kein gespeicherter Tab mehr in diesem Fenster.',
    splitRefused:
      'Chrome konnte die Tabs nicht nebeneinander zeigen (beide angeheftet oder beide nicht, in derselben Gruppe?).',
    nextTabDone: 'Alle Tabs dieses Fensters sind durch.',
    nextTabWrapped: 'Wieder oben im Fenster',
    privateEntriesLeft: (count: number) =>
      count === 1
        ? '1 Eintrag einer hier nicht geladenen privaten Liste ausgelassen'
        : `${count} Einträge hier nicht geladener privater Listen ausgelassen`,
    entriesNotActive: (count: number, list: string) =>
      `${count === 1 ? '1 Eintrag' : `${count} Einträge`} der Liste „${list}“ ausgelassen`,
    notActiveNext: (names: readonly string[]): string => {
      const lists = names.map((name) => `„${name}“`).join(', ');
      return names.length === 1
        ? `Die Liste ${lists} ist auf diesem Gerät nicht aktiv. Stell sie unter Einstellungen → Listen auf „Aktiv“ und füge das Backup oder die Datei dann noch einmal hinzu.`
        : `Die Listen ${lists} sind auf diesem Gerät nicht aktiv. Stell sie unter Einstellungen → Listen auf „Aktiv“ und füge das Backup oder die Datei dann noch einmal hinzu.`;
    },
    stillLoadingNext: (names: readonly string[]): string => {
      const lists = names.map((name) => `„${name}“`).join(', ');
      return names.length === 1
        ? `Die Liste ${lists} wird noch geladen. Füge das Backup oder die Datei gleich noch einmal hinzu.`
        : `Die Listen ${lists} werden noch geladen. Füge das Backup oder die Datei gleich noch einmal hinzu.`;
    },
    privateListsLocked: (count: number) =>
      count === 1
        ? '1 private Liste nicht importiert: Schlüssel fehlt'
        : `${count} private Listen nicht importiert: Schlüssel fehlen`,
    listNotInvite: 'Das ist kein Einladungscode (TBL-…).',
    listJoinNoPlace:
      'Zum Beitreten brauchst du einen Speicherort (Ordner, WebDAV oder Tab-Bat-Server).',
    listJoinRequest: (device: string, list: string) =>
      `${device} möchte der privaten Liste „${list}“ beitreten. Bestätige es in den Einstellungen unter Listen.`,
    listDeletionAsk: (list: string, by?: string) =>
      `Die Liste „${list}“ wurde ${by ? `auf ${by}` : 'auf einem anderen Gerät'} gelöscht, du nutzt sie aber hier. Sie bleibt, bis du in den Einstellungen unter Listen entscheidest.`,
    listDeletedElsewhere: (list: string, by?: string) =>
      `Die Liste „${list}“ wurde ${by ? `auf ${by}` : 'auf einem anderen Gerät'} gelöscht und darum auch hier. Ein Backup von vorher liegt unter ⋯ → Automatische Backups.`,
    list: 'Liste',
    lastList: 'Die letzte Liste lässt sich nicht löschen.',
    importedList: 'Importierte Liste',
    lostList: 'Gerettete Liste',
    foundAgain: 'Wiedergefunden',
    downloadBackupFailed: (why: string) =>
      `Das Backup in den Download-Ordner ist nicht fertig geworden (${why}). Dort wurde nichts gelöscht. Tab-Bat versucht es mit dem nächsten Backup wieder.`,
    tabsFilledIn: (count: number) =>
      count === 1
        ? 'bei 1 vorhandenen Tab Notiz oder Favoritenmarke ergänzt'
        : `bei ${count} vorhandenen Tabs Notiz oder Favoritenmarke ergänzt`,
    replaceLocked:
      'Nichts ersetzt: Eine private Liste in der Datei ließ sich nicht öffnen (Schlüssel fehlt oder vertippt).',
    replaceEmpty: 'Nichts ersetzt: Die Datei enthält keine Fenster.',
    replaceNotActive:
      'Nichts ersetzt: Alles in der Datei gehört zu Listen, die auf diesem Gerät nicht aktiv sind oder noch geladen werden. Stell sie unter Einstellungen → Listen auf „Aktiv“ oder warte einen Moment und importiere die Datei dann noch einmal.',
    dbNewer:
      'Deine Daten hat ein neueres Tab-Bat gespeichert, und diese Version kann sie nicht lesen. Aktualisiere Tab-Bat. Es wurde nichts geändert.',
    dbFailed:
      'Tab-Bat konnte seine Datenbank nicht öffnen. Es wurde nichts geändert. Ein Neustart des Browsers hilft vielleicht.',
    archiveShrunk: 'Archiv verkleinert',
    archivedKeptSaved: (count: number) =>
      count === 1
        ? '1 archiviertes Fenster als gespeichertes Fenster übernommen: mehr, als das Archiv behält'
        : `${count} archivierte Fenster als gespeicherte Fenster übernommen: mehr, als das Archiv behält`,
    firstListNotSent:
      'Die erste Liste ließ sich nicht für den Abgleich vorbereiten, deshalb wurde nichts von ihr gesendet. Sie bleibt auf diesem Gerät, wie sie ist, und Tab-Bat versucht es mit jeder Runde wieder. Ist sie privat und bleibt diese Meldung, gib ihr unter Einstellungen → Listen einen neuen Schlüssel.',
    listPacksWaiting:
      'Einige Änderungen anderer Geräte lassen sich noch nicht lesen. Sie sind noch nicht ganz angekommen, beschädigt oder stammen von einer neueren Version von Tab-Bat. Im letzten Fall aktualisiere Tab-Bat hier. Tab-Bat versucht es mit jeder Runde wieder.',
    saveFailed: (reason: string) =>
      `Speichern fehlgeschlagen (${reason}). Tab-Bat behält die Änderungen und versucht es mit der nächsten wieder. Ist der Datenträger voll?`,
    saveRecovered: 'Speichern klappt wieder; nichts ist verloren gegangen.',

    toolbarSaveFailed:
      'Speichern fehlgeschlagen. Tab-Bat behält die Änderungen und versucht es wieder.',
    toolbarSyncProblem: (lines: readonly string[]) =>
      ['Problem beim Abgleich.', ...lines].join('\n'),
    privateNotKept:
      'Der Browser hat keinen Platz mehr, um sich die Einträge der privaten Fenster zu merken, bis er geschlossen wird. Solange Tab-Bat läuft, geht nichts verloren, und es versucht es wieder. Hält Tab-Bat an, bevor das klappt, sind ihre Verschachtelung und Notizen weg. Die privaten Fenster selbst bleiben offen.',
    saveLostBefore:
      'Beim letzten Mal schlug das Speichern fehl, bis Tab-Bat beendet wurde. Die letzten Änderungen fehlen deshalb vielleicht. Prüf den Baum. Frühere Stände liegen unter ⋯ → Automatische Backups.',
    startNotMatched:
      'Tab-Bat konnte beim Start die offenen Fenster nicht lesen. Sie stehen vorerst als gespeicherte Fenster da. Starte den Browser neu, um sie wieder zu verknüpfen.',
    pageTextBlocked:
      '„Auch im Text der Seiten suchen“ ist an, aber der Browser erlaubt Tab-Bat gerade nicht, Seiten zu lesen. Deshalb kommt kein neuer Seitentext dazu. Erlaube es wieder unter Einstellungen → Suche. Was schon gelesen ist, bleibt.',
    startFailed: (reason: string) =>
      `Tab-Bat ist nicht vollständig gestartet (${reason}). Starte den Browser neu. Tritt es wieder auf, speichere das Diagnose-Protokoll (Menü ⋯) und schick es mit.`,
    noTree:
      'Tab-Bat ist nicht gestartet, deshalb gibt es keinen Baum zu zeigen. Starte den Browser neu.',
    treeFailed: (reason: string) =>
      `Tab-Bat konnte seinen Baum nicht lesen (${reason}), deshalb gibt es nichts zu zeigen. Es wurde nichts geändert. Starte den Browser neu.`,
    backupFailed: (reason: string) =>
      `Das automatische Backup ist fehlgeschlagen (${reason}). Tab-Bat versucht es in 10 Minuten wieder.`,
    clearFailed: (reason: string) => `Nichts wurde gelöscht, alles ist wie vorher. ${reason}`,
    backupFailedNothingDeleted: (reason: string) =>
      `Das Backup vor dem Löschen ist fehlgeschlagen (${reason}). Es wurde nichts gelöscht.`,
    backupMissing: (count: number) =>
      count === 1
        ? 'eine private Liste konnte nicht hinein: Der Schlüssel dieser Liste ist nicht auf diesem Gerät'
        : `${count} private Listen konnten nicht hinein: Die Schlüssel dieser Listen sind nicht auf diesem Gerät`,
    backupMissingLists: (count: number) =>
      `${count === 1 ? '1 private Liste fehlt' : `${count} private Listen fehlen`} in den Backups, weil ${count === 1 ? 'ihr Schlüssel nicht auf diesem Gerät ist' : 'ihre Schlüssel nicht auf diesem Gerät sind'}. Gib ${count === 1 ? 'den Schlüssel' : 'die Schlüssel'} unter Einstellungen → Listen → „Einer privaten Liste beitreten“ ein oder verlass ${count === 1 ? 'die Liste' : 'die Listen'} dort. Bis dahin wird nichts gelöscht, was vorher ein Backup braucht.`,
    backupNothing: 'Nichts zu sichern: Der Baum ist leer.',
    passphraseTooShort: (min: number) => `Die Passphrase braucht mindestens ${min} Zeichen.`,
    crashBroughtBack: (count: number) =>
      count === 1
        ? 'Tab-Bat wurde beim letzten Mal nicht richtig beendet und hat die letzten Änderungen verloren. Einen Eintrag hat es aus den Daten des Abgleichs zurückgeholt. Ein Eintrag, den du kurz davor gelöscht hast, kann auch wieder da sein.'
        : `Tab-Bat wurde beim letzten Mal nicht richtig beendet und hat die letzten Änderungen verloren. ${count} Einträge hat es aus den Daten des Abgleichs zurückgeholt. Einträge, die du kurz davor gelöscht hast, können auch wieder da sein.`,
    listsLost: (count: number) =>
      count === 1
        ? 'Tab-Bat hat Einträge einer Liste gefunden, deren Name und Einstellungen fehlen. Sie stehen in der privaten Liste „Gerettete Liste“, die weder abgeglichen noch in Backups gesichert wird. Hat ein Speicherort die Liste noch, kommt ihr Name mit dem nächsten Abgleich zurück. Sonst kannst du die Liste unter Einstellungen → Listen umbenennen, öffentlich machen oder löschen.'
        : `Tab-Bat hat Einträge von ${count} Listen gefunden, deren Namen und Einstellungen fehlen. Sie stehen in privaten Listen mit dem Namen „Gerettete Liste“, die weder abgeglichen noch in Backups gesichert werden. Hat ein Speicherort eine Liste noch, kommt ihr Name mit dem nächsten Abgleich zurück. Sonst kannst du die Listen unter Einstellungen → Listen umbenennen, öffentlich machen oder löschen.`,
    treeHealed: (count: number) =>
      `Der Baum war beschädigt: ${count === 1 ? '1 Eintrag war nicht erreichbar und ist' : `${count} Einträge waren nicht erreichbar und sind`} wieder da (manches im Fenster „Wiedergefunden“).`,
    allDeleted:
      'Alle Fenster und Tabs gelöscht. Der Stand davor liegt unter „Automatische Backups“; Rückgängig holt ihn auch zurück.',
    noNewWindows: 'Keine neuen Fenster',
    windowsAdded: (windows: number, tabs: number) =>
      `${windows} Fenster mit ${tabs} ${tabs === 1 ? 'Tab' : 'Tabs'} hinzugefügt`,
    ofThemLinked: (count: number) =>
      `davon ${count} mit ${count === 1 ? 'einem offenen Fenster' : 'offenen Fenstern'} verknüpft`,
    alreadyPresent: (count: number) =>
      `${count} ${count === 1 ? 'Fenster war' : 'Fenster waren'} schon vorhanden und ${count === 1 ? 'wurde' : 'wurden'} nur ergänzt`,
    twinsDiffer: (count: number) =>
      count === 1
        ? 'davon hat 1 in der Datei einen anderen Namen oder Aufbau: so belassen, wie es hier ist'
        : `davon haben ${count} in der Datei einen anderen Namen oder Aufbau: so belassen, wie sie hier sind`,
    entriesRepaired: (count: number) =>
      count === 1
        ? '1 Eintrag der Datei war beschädigt und wurde repariert oder ausgelassen'
        : `${count} Einträge der Datei waren beschädigt und wurden repariert oder ausgelassen`,
    replaceFailed: (reason: string) =>
      `Nichts ersetzt (${reason}), alles ist wie vorher. Das Backup von vorher liegt unter ⋯ → Automatische Backups.`,

    notJson: `Tab-Bat kann diese Datei nicht lesen. ${FORMATS_DE}`,
    notAnExport: `Diese Datei kann Tab-Bat nicht importieren. ${FORMATS_DE}`,
    newerVersion:
      'Die Datei stammt aus einer neueren Tab-Bat-Version. Aktualisiere Tab-Bat und importiere sie dann noch einmal.',
    oldBackup:
      'Dieses Backup stammt von einem Tab-Bat älter als 0.48.12 und kann nicht mehr gelesen werden. Mach mit der aktuellen Version ein neues Backup.',
    damaged:
      'Die Datei ist beschädigt. Versuch eine andere, etwa ein automatisches Backup (Menü ⋯).',
    fileTooLarge: (megabytes: number) =>
      `Die Datei ist zu groß (mehr als ${megabytes} MB) für ein Backup, einen Export oder Einstellungen. Prüfe, ob du die richtige Datei gewählt hast.`,
  },
});
