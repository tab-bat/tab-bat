import type { ChangeWarning } from '../../portable-settings';
import { defineMessages } from '../define';
import type { LabId, LabOptionTexts } from '../../labs';

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

/** The settings page. */
export default defineMessages({
  en: {
    title: 'Tab-Bat – Settings',
    saved: 'Saved',

    moreInHelp: 'More about it in the help',
    clicking: 'Clicking and opening',
    pages: {
      settings: 'Settings',
      data: 'Data and devices',
      advanced: 'Advanced',
      shortcuts: 'Keyboard shortcuts',
      news: 'What is new',
    },
    pagesLabel: 'Pages of the settings',
    pageProblem: 'A storage location reports a problem',
    deviceOnly: 'this device only',
    deviceOnlyTitle: 'This device only: not synced, set on each device by itself.',
    defaultMark: 'Default',
    defaultOn: 'on',
    defaultOff: 'off',
    sectionSync: 'Sync the settings of this section',
    sectionSyncedTitle: 'Synced with your other devices. Click to stop.',
    sectionNotSyncedTitle: 'Not synced with your other devices. Click to sync.',
    thisDevice: 'This device',
    deviceName: 'Name of this device',
    otherDevices: 'Other devices',
    alsoSync: 'Also sync these settings',
    alsoSyncIntro:
      'The chosen settings go to your other installations that use the same storage location. For each setting, the one changed last wins. Some changes wait until you take them over or keep yours: those that drop a question, delete sooner or more, or keep the text of pages. Passwords and keys never go along. The sync icon at the heading of each section switches the same settings.',
    takeAlong: 'Take along as a file',
    takeAlongIntro:
      'Set up another device or browser like this one, with a file or a setup code. Nothing about this device goes along (window positions, its device name).',
    exportHeading: 'Export lists',
    exportIntro: 'All lists as one file, to keep or to import elsewhere.',
    backupOverview: 'Where your backups are',
    backupOverviewHint:
      'A backup in this browser helps against slips. A file in the download folder or a storage location also survives reinstalling the browser. A storage location on another device or a server also survives losing this device.',
    backupOverviewNotRead: 'The backups in this browser could not be read.',
    lineBrowser: 'In this browser',
    lineDownload: 'Download folder',
    lineWebdav: (name: string | undefined) => (name ? `WebDAV (${name})` : 'WebDAV'),
    lineLocal: (name: string | undefined) => (name ? `Local folder (${name})` : 'Local folder'),
    lineServer: (name: string | undefined) =>
      name ? `Tab-Bat server (${name})` : 'Tab-Bat server',
    forgetPlace: 'Forget this storage location …',
    forgetPlaceTitle: (name: string) => `Forget ${name} on this device?`,
    forgetPlaceText:
      'This device stops syncing with it and forgets its address, login or folder, its status and times, and the access the browser gave for it. Nothing is deleted in the storage location itself. The lists, backups and other devices’ files stay there. The lists on this device stay as they are, and so does the key. If you connect it again later, it works as on a new device: you enter the address (or choose the folder) first, then the key.',
    forgetPlaceAction: 'Forget',
    forgetPlaceDone: (name: string) =>
      `${name} is forgotten on this device. Nothing was deleted in it.`,
    forgetFailed: (reason: string) => `Not forgotten: ${reason}`,
    forgetAllHeading: 'Forget storage locations',
    forgetAllIntro:
      'This device forgets every storage location, as “Forget this storage location …” does for one. Nothing is deleted in the storage locations, and the lists on this device stay as they are.',
    forgetAllNone: 'No storage location is set up on this device.',
    forgetAllKey: 'Also remove the key from this device',
    forgetAllKeyShown: 'Keep the key before it is removed from this device:',
    forgetAllKeyPassphrase:
      'This device uses a passphrase. To connect again, you need that passphrase once more.',
    forgetAllKeyNotShown:
      'This device cannot show its key (it was set up with a Tab-Bat older than 0.29).',
    forgetAllKeyWarning:
      'Without the key, the lists and backups in your storage locations can no longer be read from here. Keep it, or make sure another device still has it.',
    forgetAll: 'Forget all storage locations …',
    forgetAllTitle: 'Forget all storage locations on this device?',
    forgetAllText: (names: string, key: boolean) =>
      `This device forgets ${names}. It stops syncing with them and forgets their addresses, logins and folders, their status and times, and the access the browser gave for them. Nothing is deleted in the storage locations themselves, and the lists on this device stay as they are. ${key ? 'The key is removed from this device too. Without it, the lists and backups in the storage locations can no longer be read from here.' : 'The key stays on this device.'} If you connect again later, it works as on a new device: you enter the address (or choose the folder) first, then the key.`,
    forgetAllAction: 'Forget all',
    forgetAllDone: (key: boolean): string =>
      key
        ? 'All storage locations and the key are forgotten on this device. Nothing was deleted in the storage locations.'
        : 'All storage locations are forgotten on this device, and the key stays. Nothing was deleted in the storage locations.',
    forgetKeyOnly: 'Remove the key from this device …',
    forgetKeyTitle: 'Remove the key from this device?',
    forgetKeyText:
      'No storage location is set up on this device any more. Without the key, the lists and backups in your storage locations can no longer be read from here, and connecting one again asks for its key. Nothing is deleted in the storage locations.',
    forgetKeyAction: 'Remove the key',
    forgetKeyDone:
      'The key is removed from this device. Nothing was deleted in the storage locations.',
    backupNever: 'no backup yet',
    backupFailed: 'failed last time',
    backupToday: (time: string) => `today ${time}`,
    backupYesterday: (time: string) => `yesterday ${time}`,
    backupsKeptCount: (count: number) => `${count} kept`,
    backupsKeptAtMost: (count: number) => `up to ${count} kept`,
    shortcutsIntro:
      'The keys of the tree and the shortcuts that work anywhere in the browser. There is nothing to set here. The browser itself lets you change those shortcuts.',
    newsIntro:
      'What each version brought, newest first. After an update that brings something new, a line at the top of the tree also says so, once on this device.',
    newTabs: 'New and moved tabs',
    tabBatWindow: 'The Tab-Bat window',
    cleanupOld: 'Clean up old tabs',
    openLegend: 'Opening tabs and windows',
    doubleClick: 'Double-click',
    doubleClickHint:
      'A double-click opens a tab or window or brings it to the front. A single click selects, with Ctrl or Shift several.',
    singleClick: 'Single click',
    singleClickHint:
      'A click opens a tab or window or brings it to the front, like a link. Select with Ctrl or Shift.',
    partialLegend: 'A window with only some of its tabs open',
    openAll: 'Open the other tabs too',
    openAllHint: 'The window in the browser then matches Tab-Bat again.',
    focusOnly: 'Only bring it to the front',
    focusOnlyHint: '“Open all tabs” is then in the context menu.',
    openLoadLegend: 'When a saved window opens',
    openLoadAll: 'Load all its tabs',
    openLoadAllHint: '“Open without loading” is then in the context menu.',
    openUnloaded: 'Load only the active tab',
    openUnloadedHint:
      'The other tabs show their titles but load only when you go to them. Big windows open fast and take little memory. “Open and load all tabs” is then in the context menu.',
    openUnloadedChrome:
      'In Chrome the tabs still start to load for a moment. Chrome cannot open a tab unloaded, so Tab-Bat unloads each one as soon as it has its address. This saves memory, but not the first loading.',
    openLoadMarked: 'Also load tabs marked “Open with the window”',
    openLoadMarkedHint:
      'The mark works in windows whose tabs open one by one or tab by tab. Pinned tabs always load.',
    openLoadMarkedFixed:
      'You can change this once “Load only the active tab” is chosen. Until then, all tabs load.',
    moveIntoSavedLegend: 'Open tabs moved into a closed window',
    moveIntoSavedOpenMoved: 'Open the window with these tabs',
    moveIntoSavedOpenMovedHint: 'They stay open, and the other tabs of the window stay closed.',
    moveIntoSavedOpenAll: 'Open the window with all its tabs',
    moveIntoSavedOpenAllHint: 'The moved tabs stay open, the others open too.',
    moveIntoSavedClose: 'Close them, the window stays closed',
    moveIntoSavedCloseHint: 'They are kept in the window, closed.',

    appearance: 'Appearance',
    language: 'Language',
    languageBrowser: (name: string) => `Like the browser (${name})`,
    languageHint:
      'The name of the extension in the browser’s own menus follows the browser’s language.',
    colors: 'Colors',
    likeSystem: 'Like the system',
    moreColors: 'More colors',
    customized: (label: string) => `${label} (customized)`,
    customizeColors: (label: string) => `Customize colors of “${label}”`,
    systemIsDark: (label: string) =>
      `The system is dark right now, so the changes apply to “${label}”.`,
    systemIsLight: (label: string) =>
      `The system is light right now, so the changes apply to “${label}”.`,
    changed: 'changed',
    resetTo: (label: string) => `Reset to “${label}”`,
    mixedHint: 'Borders, lines, hover and the selection color are mixed from these colors.',

    colorBg: 'Background',
    colorText: 'Text',
    colorSaved: 'Saved entries',
    colorOpen: 'Green marks (sync working)',
    colorAccent: 'Selection and highlight',
    colorNamed: 'Named windows',
    colorNote: 'Notes',
    colorNotice: 'Notices',

    presetLight: 'Light',
    presetDark: 'Dark',
    presetContrastLight: 'High contrast light',
    presetContrastDark: 'High contrast dark',
    presetSepia: 'Muted',
    presetSlate: 'Slate',
    presetBlack: 'Night',

    autostart: 'Open Tab-Bat when the browser starts',
    autostartHint:
      'Otherwise open Tab-Bat from its icon in the toolbar (in the quick list there: “In the Tab-Bat window”).',
    closeStartWindow: 'Close the browser’s empty start window',
    closeStartWindowHint:
      'When the browser starts with one window that shows only a new tab, Tab-Bat closes it as soon as its own window, or a window marked “Open at start”, is open. Nothing closes while other windows are open (as when the browser brings back the last session). A window with more than the new tab stays open, and so does one you open later. A start page you chose in the browser’s settings stays open too, because the browser shows it at your request. To have the window closed, let the browser start with the new tab page.',
    windowLabel: 'Unnamed windows show',
    windowLabelChoices: {
      domains: 'Their sites',
      favicons: 'Their sites’ icons',
      'active-tab': 'The active tab',
    } as Record<'domains' | 'favicons' | 'active-tab', string>,
    windowLabelHint: 'Named windows always show their name.',
    dropPreview: 'The spot where dragged entries land',
    dropPreviewChoices: {
      off: 'Only the mark',
      preview: 'With a preview of the entries',
      placeholder: 'With a placeholder',
    } as Record<'off' | 'preview' | 'placeholder', string>,
    dropPreviewHints: {
      off: 'A line marks the spot, a frame the entry they go into.',
      preview:
        'A faint copy of the first entry stands where they would land, and the rows below make room.',
      placeholder:
        'An empty row in the accent color stands where they would land, and the rows below make room.',
    } as Record<'off' | 'preview' | 'placeholder', string>,
    dropBlock: 'The window or entry dragged entries land in',
    dropBlockChoices: {
      off: 'Not shown',
      tint: 'Tinted',
      bar: 'With a bar at its indent',
      barTint: 'With a bar and a light tint',
    } as Record<'off' | 'tint' | 'bar' | 'barTint', string>,
    dropBlockHint:
      'It shows once the pointer stays on it for a moment, so that nothing flickers while you drag on.',
    motion: 'Animations',
    motionChoices: {
      system: 'As the system says',
      normal: 'Normal',
      short: 'Short',
      off: 'Off',
    } as Record<'system' | 'normal' | 'short' | 'off', string>,
    setupAgain: 'Setup …',
    storageHeading: 'Storage location',
    storageListsShort: 'Lists',
    serverFillIn: 'Enter the address and token of the server first.',
    storageIntro:
      'A storage location keeps your lists outside this browser. You need one for several devices, and with it your lists survive a reinstall. Each storage location gets a backup a day.',
    storageIntroKinds:
      'Which one? A local folder if a cloud program already syncs one (OneDrive, Dropbox, Google Drive; not in Firefox). WebDAV if you have Nextcloud, ownCloud or a NAS. A Tab-Bat server if you run one yourself: it tells your devices at once. Several side by side work too.',
    keyHeading: 'Key that encrypts the storage location',
    keyIntro:
      'With a key or a passphrase, your lists in the storage location are encrypted with a key only your devices have. The storage location still sees the names of your devices and when they wrote. Write the key down. Without it, the lists there cannot be read again.',
    keyIntroOther:
      'Another device gets the key when you enter it there, or when you confirm that device here with a short comparison code.',
    backupHeading: 'Backup',
    backupIntro:
      'Against slips and mistakes, Tab-Bat backs up all lists automatically in this browser, when it starts and at a fixed interval. The backups are in the menu ⋯ under “Automatic backups”, and importing a file is there too.',
    devicesNone: 'Other devices show up here once a storage location is set up.',
    syncUrl: 'WebDAV address',
    syncUrlHint:
      'Nextcloud: Files → Settings (bottom left) → WebDAV. Tab-Bat puts its files into a folder “Tab-Bat” there.',
    syncUser: 'User name',
    syncPassword: 'Password',
    syncPasswordHint:
      'Better an app password than your own (Nextcloud: Settings → Security → Devices & sessions). It stays on this device.',
    syncMachine: 'Name of this device',
    syncMachinePlaceholder: (fallback: string) =>
      fallback
        ? `empty: “${fallback}”; or for example “Office”`
        : 'for example “Office” or “Laptop”',
    syncMachineHint:
      'Each browser and profile syncs on its own and counts as a device of its own. Several may share a name, for example all browsers in the office. The other devices then see the browser next to the name (“Office · Firefox”).',
    syncEncryption: 'Encryption',
    syncEncryptionModes: {
      key: 'With a generated key',
      passphrase: 'With a passphrase',
      none: 'None',
    } as Record<'key' | 'passphrase' | 'none', string>,
    syncEncryptionHints: {
      key: 'The storage location cannot read your tabs, only the names of your devices. You get the key once; enter it on your other devices (a password manager is the best place for it).',
      passphrase:
        'Like the key, but made from a passphrase you choose: a long password, best of several words. It is only as strong as the passphrase, because whoever runs the storage location can try passphrases as often as they like.',
      none: 'The storage location can read your tabs (every address you had open).',
    } as Record<'key' | 'passphrase' | 'none', string>,
    syncCode: 'Key of your other devices',
    syncCodeHint:
      'Leave it empty to start. When you connect, Tab-Bat makes a new key for an empty storage location, and asks for the key of one already in use. Without the key, nobody can read the data in the storage location.',
    syncPassphrase: 'Passphrase',
    syncPassphraseAgain: 'Passphrase again',
    syncPassphraseHint:
      'At least 8 characters. Use the same one on your other devices. If it is forgotten, the data in the storage location cannot be read any more.',
    syncKeySet: 'The key is set up on this device and applies to every storage location.',
    syncNewCode:
      'Your new key. Keep it safe now (password manager) and enter it on your other devices. “Show key” shows it again:',
    placeEmptyMade:
      'This storage location was empty, so this device made its key. Keep it safe (a password manager is best). Your other devices need it when they connect. Later any device that has it shows it again under Settings → Data and devices → Storage location → Key that encrypts the storage location → “Show key”.',
    placeEmptyPassphrase:
      'This storage location was empty, so it is now encrypted with your passphrase. Your other devices need the same passphrase when they connect.',
    placeInUse: (passphrase: boolean, join: boolean) =>
      passphrase
        ? `This storage location is already used by other devices and is encrypted with their passphrase. Enter that passphrase here${join ? ', or let one of those devices confirm this one' : ''}.`
        : `This storage location is already used by other devices and is encrypted. Enter its key (TBK-…) here${join ? ', or let one of those devices confirm this one' : ''}. You find the key on one of those devices under Settings → Data and devices → Storage location → Key that encrypts the storage location → “Show key”.`,
    placeOtherKey: (passphrase: boolean, join: boolean) =>
      passphrase
        ? `This storage location is used by other devices and is encrypted with their passphrase, not with this device’s key. To sync with them, enter that passphrase here${join ? ', or let one of those devices confirm this one' : ''}. This device then uses it for every storage location.`
        : `This storage location is used by other devices with another key than this device’s. To sync with them, enter its key (TBK-…) here${join ? ', or let one of those devices confirm this one' : ''}. This device then uses it for every storage location. You find the key on one of those devices under Settings → Data and devices → Storage location → Key that encrypts the storage location → “Show key”.`,
    keyWhere:
      'You find the key on a device that has it: Settings → Data and devices → Storage location → Key that encrypts the storage location → “Show key”.',
    placeCheckUnreadable:
      'This storage location is in use, but this version of Tab-Bat cannot read the file that says which key encrypts it (keycheck.json), so nothing was written there. If your other devices have a newer Tab-Bat, update it on this device first. Otherwise the file may be damaged. On a device that syncs there, “Create a new key for all devices …” writes it anew.',
    placeCheckMissing:
      'This storage location holds files of other devices, but the file that says which key encrypts them (keycheck.json) is missing. This device does not know which key that is, so nothing was written there. The file may still be on its way, for example while a cloud program is copying the folder. Wait until it has finished, then try again.',
    placeUnknownKeyHint:
      'If you have the key, enter it before you try again. If it opens the files there, this device uses it for every storage location.',
    placeUnknownHint:
      'If the file does not come back by itself, connect this storage location once more on a device that has its key. That device writes the file again.',
    placeTryAgain: 'Try again',
    placeTakeNew: 'Use it with a new key …',
    placeTakePassphrase: 'Use it with a new passphrase …',
    placeTakeOwn: 'Use it with this device’s key …',
    placeTakeTitle: 'Use this storage location with another key?',
    placeTakeText: (wanted: 'own' | 'new' | 'passphrase') =>
      `${{ own: 'This device’s key then encrypts this storage location, for all devices.', new: 'This device makes a new key. It then encrypts this storage location, for all devices.', passphrase: 'The passphrase you entered under “Key that encrypts the storage location” then encrypts this storage location, for all devices.' }[wanted]} Your other devices stop syncing there until you enter this key on them. Nothing is deleted, but what they encrypted there before cannot be opened with this key. Do this only if the missing file does not come back and you cannot find the old key.`,
    placeTakeAction: 'Use this key',
    replaceKeyTitle: 'Replace this device’s key?',
    replaceKeyText: (places: string) =>
      `A device has one key for all its storage locations. These use the key this device has now: ${places}. If only files of this device are there, they change to the other key. If your other devices have files there, those still need the key this device has now, and this device stops syncing there. If you have not kept that key anywhere else, cancel and keep it first (“Show key”).`,
    replaceKeyOff:
      'The one that is switched off does not change. It keeps the key this device has now.',
    replaceKeyAction: 'Replace key',
    placeOff: (name: string) => `${name} (switched off)`,
    otherServerTitle: 'Use another Tab-Bat server?',
    otherServerText: (old: string) =>
      `This device then stops syncing with ${old} and forgets its address and access token. The key this device has now does not fit the new server. When you enter the key of the new server, it replaces the one this device has now, but the files on ${old} still need that one. If you have not kept it anywhere else, cancel and keep it first (“Show key”).`,
    otherServerAction: 'Use the new server',
    syncKeyIncomplete:
      'This device has a key, but the information your other devices recognize it by is missing or does not fit. New devices can then not be set up from here. Choose “Create a new key for all devices …” under “Key that encrypts the storage location”, note the new key and enter it on your other devices. Nothing was deleted.',
    keyUnseen:
      'This device made a new key, but you may not have seen it, because the settings were closed or connecting failed. Keep it safe now (password manager). Your other devices need it:',
    keyNoted: 'I have noted it',
    newKeyStopped: (place: string, reason: string) =>
      `No new key was made and nothing has changed, because this storage location cannot be used right now: ${place}. ${reason} Every storage location has to be reachable for a new key. Make sure of that, or forget this one here, then try again.`,
    newKeyLater: (places: string) =>
      `Not reached any more: ${places}. This device puts the new key there with the next sync that gets through. Until then the old key counts there.`,
    newKeyNewer: (places: string) =>
      `Another device changed the key at the same moment, and its key counts here: ${places}. Enter that key there, or create a new key for all devices once more.`,
    syncShowKey: 'Show key',
    syncShownKey:
      'The key of the storage location. Enter it on your other devices when they connect:',
    syncKeyNotShown:
      'This key was set up with a Tab-Bat older than 0.29 and cannot be shown. Enter it here once more (“Enter the key of your other devices”). After that, it can be shown.',
    syncCopy: 'Copy',
    syncConnect: 'Save and connect',
    syncNow: 'Sync now',
    syncWebdav: 'WebDAV (Nextcloud, ownCloud, NAS …)',
    syncStateOff: 'off',
    syncStateNotConnected: 'not connected yet',
    syncStateConnected: 'connected',
    syncStateError: 'error, see below',
    syncStateLastSynced: (time: string) => `last synced ${time}`,
    syncStateSyncing: 'syncing …',
    syncStateRetrying: 'trying again …',
    syncSyncedAt: (time: string) => `Last synced ${time}`,
    syncNotYet: 'Not synced yet',
    syncRunning: 'Syncing …',
    syncRetrying: 'Trying again …',
    syncFailedAt: (time: string | undefined, what: string, again: boolean) =>
      `${time ? `Last attempt failed at ${time}` : 'Last attempt failed'}: ${what}${again ? ' Tab-Bat tries again on its own.' : ''}`,
    syncConnected: 'Connected. The first sync runs now.',
    syncBadUrl: 'That is not a web address. Check it for typos.',
    syncNoAccess: 'Tab-Bat may not access that address. Connect again and allow it.',
    syncNoAccessPort:
      'Firefox lets no request through to this address. An earlier version of Tab-Bat asked for access to it with its port, which Firefox does not accept. Connect again and allow access to the address. Nothing was deleted.',
    syncNoAccessFirefox:
      'Not connected. This storage location needs access to its address, and Firefox asks for “browsing activity”. That means your tabs’ addresses and titles. They go only to your storage location, encrypted by default. Connect again and allow both.',
    syncNoConsent:
      'Firefox does not let Tab-Bat share “browsing activity”. That means your tabs’ addresses and titles, which would go only to your storage location, encrypted by default. So nothing goes there. Connect again and allow it, or allow it in Tab-Bat’s permissions in about:addons. Nothing was deleted.',
    syncNoKey: 'The key is missing on this device. Enter it and connect again.',
    syncWrongKey: 'That key does not fit the data in the storage location.',
    syncUsesCode:
      'The storage location is encrypted with a generated key. Choose that and enter the key.',
    syncUsesPassphrase:
      'The storage location is encrypted with a passphrase. Choose that and enter it.',
    syncPassphraseShort: 'The passphrase needs at least 8 characters.',
    syncPassphraseDiffers: 'The two passphrases differ.',
    syncNever: 'never',
    placeTimes: (sync: string, backup: string) => `Last synced: ${sync} · Backup: ${backup}`,
    syncFolderAccess:
      'Tab-Bat may not use the local folder right now. The browser lets go of it when the settings close or after a restart. Allow it again under “Local folder”, with “Allow on every visit”.',
    syncNoFolder: 'No local folder chosen yet.',
    syncLocalShort: 'Local folder',
    syncKeyChanged:
      'The key in the storage location was changed on another device. Enter the new one, or let this device join with a confirmation.',
    syncPlaceEncrypted:
      'This storage location is encrypted, but this device is set to encrypt nothing (“None”), so nothing goes there. Under “Key that encrypts the storage location”, choose the kind of key it uses and enter that key. A device that encrypts it shows the key there with “Show key”.',
    syncListLocked:
      'A list is locked on this device. It is not synced until you enter its key in Settings → Lists. If you do not need it here, set it to “Not loaded” there instead.',
    placeEncryptedNone:
      'This storage location is encrypted, so this device cannot use it without encryption.',
    noEncryptionTitle: 'Stop encrypting on this device?',
    noEncryptionText:
      'This device then writes its lists and backups into the storage location as plain text, readable by whoever can open it, and the key is removed from this device. Your other devices and the files already in your storage locations still need the key. If you have not kept it anywhere else, cancel and keep it first (“Show key”). A storage location that is encrypted gets nothing from this device without its key.',
    noEncryptionAction: 'Stop encrypting',
    serverKeyHereUnused:
      'This Tab-Bat server is encrypted with the key that is still on this device, but this device is set to “None”, so nothing goes there. If you use that key again, this device encrypts with it, for its other storage locations too.',
    serverUseKeyHere: 'Use the key on this device',
    placeEncryptedKeyKept:
      'Connected. This storage location is encrypted with the key on this device, so this device goes on encrypting with it (“None” was not saved). The first sync runs now.',
    plainAgainHint:
      'This device does not have the key of this storage location. If no device encrypts it any more (as after choosing “None” with Tab-Bat 1.0.0), it can be used without encryption again.',
    plainAgain: 'Use this storage location unencrypted again …',
    plainAgainTitle: 'Use this storage location without encryption again?',
    plainAgainText:
      'This removes the file that says which key encrypts this storage location (keycheck.json), for all devices. The file and the encrypted settings your devices share there are kept aside there for 30 days. Lists, backups and everything else in it stay as they are. Then this device and your other devices set to “None” sync with it without encryption, as plain text readable by whoever can open it. Do this only if no device encrypts it any more. Devices that still encrypt with its key no longer sync with the others there until they are set to “None” too. On a Tab-Bat server they write the file back, which stops the devices without encryption again. If you still have the key, cancel and enter it instead.',
    plainAgainAction: 'Use without encryption',
    plainAgainDone:
      'The storage location is used without encryption again. The first sync runs now.',
    plainAgainServerOld:
      'This Tab-Bat server cannot remove that file (keycheck.json) yet. Update the server, then try again.',
    syncKeyChangedHere:
      'New key set. Note it down. Your other devices need it, or they join with a confirmation.',
    syncChangeKey: 'Create a new key for all devices …',
    syncChangeKeyConfirm:
      'Make a new key for all devices? Your other devices can then no longer read or write until they get it (enter the new key, or join with a confirmation). Use it after removing a device that should not read along any more.',
    changeKeyLeaves: (name: string) =>
      `${name} is switched off and does not get the new key. Its files still need the key this device has now, which is then no longer on this device. If the server should get the new key too, cancel and switch it on first.`,
    joinAsk: 'Let another device confirm this one instead',
    joinAskHint:
      'Then open the Tab-Bat settings on a device that has the key. It shows a request, both devices show the same comparison code, and you confirm on both.',
    joinWaiting:
      'Waiting for another device … Open the Tab-Bat settings there, under Storage location.',
    joinCompare: (name: string) =>
      `“${name}” answered. Check that it shows the same comparison code as this one. Only if it does, confirm on both devices:`,
    joinConfirm: 'Same comparison code: confirm',
    joinConfirmed: 'Confirmed here. Now confirm on the other device too …',
    joinDone: (name: string) => `Joined: the key came from “${name}”. The first sync is running.`,
    joinTimeout: 'No answer within 30 minutes. Ask again when the other device is ready.',
    joinRequests: 'Requests to join',
    joinCheck: 'Show comparison code',
    joinCompareHere: 'Confirm it here only if the other device shows exactly this comparison code.',
    joinApprove: 'Same comparison code: confirm',
    joinReject: 'Reject',
    joinApproved: (name: string) => `“${name}” gets the key now.`,
    joinKeyOld:
      'The key here cannot be handed on. Enter it here once more (“Enter the key of your other devices”), then confirm again.',
    syncOtherKeyElsewhere: (target: string) =>
      `Other devices’ files with another key are here: ${target}. This device does not sync there for now. Set those devices to this key, or connect there again with the other key.`,
    syncOtherKeyServer:
      'The Tab-Bat server keeps its other key, because it holds lists or other devices’ files written with it. To use one key everywhere, choose “Create a new key for all devices …” here. Your other devices then need that key.',
    syncKeyOther: 'Enter the key of your other devices',
    syncKeySave: 'Save key',
    syncKeySaved: 'Key saved. The sync uses it from now on.',
    syncKeyNeedsTarget:
      'Connect a storage location first (WebDAV or a local folder): the key is checked there.',
    syncKeyNeeded:
      'The storage location uses another key than this device. Enter the key or passphrase of your other devices and save it.',
    syncLocal: 'Local folder (OneDrive, Dropbox, Google Drive, Syncthing …)',
    syncLocalUnsupportedShort: 'not in this browser',
    syncLocalIntro:
      'Tab-Bat writes into a folder on this device, and the sync program of your cloud (OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing …) carries it to your other devices. Choose the same synced folder on each of them. When the browser asks, pick “Allow on every visit”. Otherwise the access lasts only while this page is open.',
    syncLocalChosen: (name: string, folder: string) =>
      `Folder: “${name}”, Tab-Bat writes into “${folder}” in it.`,
    syncLocalChoose: 'Choose folder and connect …',
    syncLocalOther: 'Choose another folder …',
    syncLocalAllow: 'Allow the folder again',
    syncLocalUnsupported:
      'A local folder only works in Chrome and other Chromium browsers. Firefox cannot write to folders, so use WebDAV there.',
    syncNotRunning: 'The background of Tab-Bat does not answer. Try again in a moment.',
    dockHeading: 'Docking',
    dockIntro:
      'Docking puts Tab-Bat at the left edge of its screen, at full height. It does so when Tab-Bat opens, when the screens change, and after you move or resize it. The width you give it is kept for each screen size. Docking does not work under Wayland on Linux.',
    dockModes: { off: 'Off', tree: 'Tab-Bat only', all: 'Tab-Bat and browser windows' } as Record<
      'off' | 'tree' | 'all',
      string
    >,
    dockHints: {
      off: '',
      tree: 'Browser windows stay where they are.',
      all: 'Browser windows on the same screen fill the rest next to Tab-Bat, when they open or Tab-Bat brings them to the front. Windows on other screens are left alone.',
    } as Record<'off' | 'tree' | 'all', string>,
    searchHeading: 'Search',
    searchIntro:
      'The search finds tabs by their title, address, note and window name. These settings make it smarter. You switch each on or off on its own, and everything stays on this device.',
    searchWords: 'Search in your own words',
    searchWordsHint:
      'Filler words like “the tab where I read …” drop out, small typos count (in words of five letters or more), and not every word has to match. The best matches come first, and Enter goes through them.',
    searchPageText: 'Also search the text of pages',
    searchPageTextHint:
      'Tab-Bat reads the pages open when you switch it on, and then each page as it loads. It keeps on this device what they say about themselves (description, headings), or else their beginning. This needs access to all pages, which the browser asks for now. Only these pages are found. When you switch it off, the text is deleted and the access given back.',
    searchPageTextUse: (pages: number, megabytes: number) =>
      `Now: ${plural(pages, 'page', 'pages')}, about ${megabytes} MB.`,
    searchPageTextBlocked:
      'The browser does not allow Tab-Bat to read pages right now (after an update, or taken back in the browser). Until you allow it again, no new page text is kept. What was read stays.',
    searchPageTextAllow: 'Allow again',
    privateHeading: 'Private windows',
    privateIntro:
      'Tab-Bat shows open private windows at the end of the tree, under “Private windows”, and does not save them there: not in a list, not in backups, not in the diagnostic log. Only what you keep in a list is saved, also in a private list that opens its windows privately (Lists), and a link or page you add from a private window after Tab-Bat asks.',
    privateNotAllowed:
      'Private windows appear in Tab-Bat under “Private windows”, with everything a list can do. They are not saved unless you keep one in a list or add a link or page from one. For that, allow Tab-Bat in private windows in the browser’s extension details.',
    privateMoveAsk: 'Ask before a window goes between private and normal',
    privateMoveAskHint:
      'When a window is moved from a private list into a normal one or back. Off after “Understood, do not ask again”.',
    privateLeaveAsk: 'Ask before entries leave a private list',
    privateLeaveAskHint:
      'When entries are moved or copied out of a private list or the private windows into another list, where they are stored without that list’s key. Off after “Understood, do not ask again”.',
    privateAsk: 'Offer to keep a private window when it closes',
    privateAskHint:
      'Useful for a fresh session without cookies whose tabs should stay. When a private window closes, a notice offers to keep its addresses as a saved window. Otherwise a closed private window is gone.',
    openWarningLabel: 'Ask before opening many tabs at once',
    openWarningBefore: 'from',
    openWarningUnit: 'tabs on',
    openWarningHint:
      '0 never asks. Very large windows can also be set to “Open tabs one by one only” (right-click).',
    newTabLegend: 'Ctrl+T puts the new tab',
    containers: 'Open saved tabs in their Firefox container',
    containersHint:
      'A tab in a container (Work, Banking) opens there again, with its logins. This applies only on this device, and other devices open the tab without a container. Firefox asks for the right to pass containers on (Tab-Bat reads no cookies).',
    newTabBelowChoice: 'Below the current tab',
    newTabBelowHint: 'In the tree, and right next to it in the tab strip.',
    newTabEndChoice: 'At the end of the window',
    newTabEndHint: 'As the browser does it. Links always go below their page.',
    newTabOtherKey: (key: string) =>
      `The shortcut “New tab, alternative behavior” (${key}) does the other one: below when Ctrl+T goes to the end, and the other way round.`,
    newTabOtherUnset: (firefox: boolean) =>
      `The shortcut “New tab, alternative behavior” does the other one: below when Ctrl+T goes to the end, and the other way round. It is not set yet: choose a key at ${firefox ? 'about:addons → gear menu → “Manage Extension Shortcuts”' : 'chrome://extensions/shortcuts (copy the address into the address bar)'}.`,
    newTabCopyAddress: 'Copy address',
    arrangeTabStrip: 'Tabs below a dragged tab come along',
    arrangeTabStripHint:
      'When you drag a tab in the tab strip, its tabs from the tree follow it. Otherwise they stay where they are and take its place in the tree.',
    quickListPopup: 'Show the quick list at the toolbar icon',
    quickListPopupOn: (quick: string, tree: string) =>
      `On: a click on the toolbar icon${quick ? ` and ${quick} open` : ' opens'} the quick list of open and named windows and favorites as a small window at the icon.${tree ? ` Tab-Bat itself opens with ${tree}.` : ''}`,
    quickListPopupOff: (quick: string) =>
      `Off: a click on the toolbar icon opens Tab-Bat.${quick ? ` ${quick} opens Tab-Bat with the quick list in it.` : ''}`,
    badgeSync: 'Show “!” on the toolbar icon when the sync needs attention',
    badgeSyncHint:
      'The “!” shows when a storage location could not be synced, also while Tab-Bat tries again. This way you see it even while the Tab-Bat window is closed. Pointing at the icon tells you what the sync icon in Tab-Bat says: the storage location, what went wrong and since when. A failed save shows “!” in any case.',
    badgeTabs: 'Show the number of open tabs on the toolbar icon',
    badgeTabsHint:
      'Tabs of private windows count only when Tab-Bat shows them. When there is a “!” to show, it comes first.',
    profileHeading: 'This profile',
    profileShow: 'Show a name and color for this profile',
    profileShowHint:
      'For more than one browser profile with Tab-Bat, so that you can tell their Tab-Bat windows apart. If you switch this on without a name, Tab-Bat fills in the name of this device, if it has one. The name goes into the title of the Tab-Bat window. A strip in the color with the name sits at the top of the Tab-Bat window and the side panel (Firefox: sidebar), and the first letter in the color marks the toolbar icon and the icon of the Tab-Bat page. Name and color are not synced. Switched off, they are kept.',
    profileName: 'Name',
    profileNameHint:
      'Without a name, nothing of it is shown. A name that starts with a letter is the easiest to read on the icons; an emoji is hard to make out there.',
    profileColor: 'Color',
    profileColorHint:
      'The icons have the color as it is here. The strip has a darker shade of it in a light theme and a lighter one in a dark theme.',
    profileColors: {
      blue: 'Blue',
      green: 'Green',
      red: 'Red',
      orange: 'Orange',
      purple: 'Purple',
      pink: 'Pink',
      teal: 'Teal',
      gray: 'Gray',
    },
    shortcutsLink: 'Keyboard shortcuts',

    archive: 'Archive',
    archiveIntro:
      'Windows without a name that you close in the browser go to the archive of the list. Named and favorite windows stay in the list, and so do notes, saved tabs and tabs with a note or favorite mark in other windows. The size counts on every device.',
    keepLastBefore: 'Keep the last',
    keepLastAfter: 'windows',
    archiveCount: 'Number of windows in the archive',
    keepAll: 'Keep all windows',
    noArchive: 'No archive',
    noArchiveHint:
      'Closed windows without a name disappear from the list, except what was saved or marked in them.',
    confirmArchiveOff: (archived: number) =>
      archived === 1
        ? 'The archive contains 1 window. It will be deleted.'
        : `The archive contains ${archived} windows. All of them will be deleted.`,
    confirmArchiveShrink: (archived: number, dropped: number) =>
      `The archive contains ${plural(archived, 'window', 'windows')}. The ${dropped === 1 ? 'oldest one' : `${dropped} oldest`} will be deleted.`,

    cleanupIntro:
      'Tab-Bat suggests now and then deleting saved tabs you have not used for a long time. Nothing is deleted without you. “Clean up …” in the ⋯ menu works at any time.',
    cleanupSuggest: 'Suggest',
    cleanupInterval: (days: number): string =>
      days === 0
        ? 'never'
        : days === 7
          ? 'every week'
          : days === 30
            ? 'every month'
            : days === 90
              ? 'every three months'
              : 'every year',
    cleanupOldAfter: 'Tabs count as old after',
    cleanupAge: (days: number) =>
      days < 365
        ? `${Math.round(days / 30)} months`
        : days === 365
          ? '1 year'
          : `${days / 365} years`,
    exportNow: 'Export as a file …',
    downloadBackup: 'Also into the download folder',
    downloadBackupChoices: { off: 'Never', daily: 'Daily', weekly: 'Weekly' } as Record<
      'off' | 'daily' | 'weekly',
      string
    >,
    downloadBackupLast: (at: string) => `Last one: ${at}`,
    downloadBackupNone: 'None yet. The next one comes with the next backup.',
    downloadBackupError: (why: string) => `The last one did not complete: ${why}`,
    downloadBackupHint:
      'Tab-Bat saves a file under Downloads/Tab-Bat, without the browser asking. The file is outside the browser, so it stays when Tab-Bat is removed. This is handy where there is no storage location, above all in Firefox.',
    downloadBackupKeep: 'Files to keep',
    transferSyncOwn:
      'Through Tab-Bat’s sync (WebDAV, folder, Tab-Bat server; also between Chrome and Firefox)',
    transferSyncGroups: 'These parts of the settings:',
    transferOut: 'As a file or setup code',
    transferOutIntro:
      'All settings, as a file or as one line of text to paste on the other device.',
    transferWithAccess:
      'Include the access to the storage locations (address, login or token, key), encrypted with a password',
    transferPassword: 'Password for this access',
    transferPasswordHint: 'Asked for on the other device. At least 8 characters.',
    transferPasswordShort: 'The password needs at least 8 characters.',
    transferSaveFile: 'Save as a file …',
    transferCopyCode: 'Copy setup code',
    transferSaved: 'Saved.',
    transferCopied:
      'Setup code copied. Paste it on the other device under “Take over from another device”.',
    transferIn: 'Take over from another device',
    lists: 'Lists',
    devicesHint:
      'The devices using the storage locations, with their active lists. A device not seen for a month is grayed out. A removed device disappears from here and comes back if it is used again.',
    deviceRemoveConfirm: (name: string) => `Remove “${name}” from the devices? Its lists stay.`,
    server: 'Tab-Bat server',
    serverIntro:
      'Your own Tab-Bat server is a storage location for the lists like WebDAV or a folder, and the quickest one: it tells the other devices right away. It uses the key below, like the other storage locations, unless encryption is off.',
    serverKey: 'The key',
    serverKeyHint:
      'Your lists on the server are encrypted with the key. Make one on the first device, and enter it on the others.',
    serverKeyEnter: 'Use this key',
    serverKeyMake: 'Make a new key (first device)',
    syncListsHint:
      'All lists go into the storage locations set up here. Lists from other devices arrive on this device as “Not loaded”.',
    syncListsChoose: 'Choose under Lists which ones to load here',
    listsIntro:
      'Several lists of windows, for example work and home. Active lists are in Tab-Bat on this device, each under its head. Read-only lists show at the bottom, and lists that are not loaded stay saved but out of the way. A list from another device arrives here as “Not loaded”. To see it, set it to “Read only” or “Active”. Backups and exports made on this device hold a list’s entries only once it has been active here.',
    listsHint:
      'The dot marks the list that takes new windows the browser opens on its own (at start, from other programs). Windows you open from a window of a list stay in that list.',
    listMain: 'My list',
    listDefault: 'New windows go here',
    listActive: 'Active',
    listPassive: 'Read only',
    listUnloaded: 'Not loaded',
    listsArrived: (count: number) =>
      count === 1
        ? 'A list from another device arrived here as “Not loaded”. Its row says “New here”.'
        : `${count} lists from other devices arrived here as “Not loaded”. Their rows say “New here”.`,
    listsArrivedHide: 'Hide note',
    listNewHere: 'New here',
    listRename: 'Rename …',
    listPrivate: 'Private: only devices with its key see this list',
    listPrivateMore: 'Private …',
    listPrivateOff:
      'Make private: the list gets its own key. Only devices with that key see it, others not even its name. Backups keep it encrypted with this key.',
    listPrivateOn:
      'Private: only devices with its key see this list. Another device joins with the invitation code (confirmed here) or the key. Encryption does not protect against someone at your unlocked device.',
    listMakePrivate: 'Make private',
    listOpenPrivately: 'Open in the browser privately',
    listOpenPrivatelyHint:
      'Its windows open as private windows. Nothing of them goes into the browser history, and logins and cookies end with the window. The list itself is saved (encrypted) and goes along to your devices that have its key. When you switch this off, its open private windows close and stay saved in the list.',
    listDefaultPrivate: 'New private windows go into',
    listDefaultPrivateNone: 'Private windows (never saved)',
    listMakePublic: 'Make public again',
    listShowKey: 'Show key',
    listNewKey: 'New key',
    listKeyLockedHint:
      'While this list is locked, its key cannot change here: “Make private”, “New key” and “Make public again” come back once its current key is entered.',
    listKeyChangeWaits:
      'The key change of this list has not gone out: this device had not read the list yet, so nothing changed in your storage locations, and the list is not synced here. “Cancel key change” makes the list here what it is in your storage locations. After “Make private”, it is public again. After “Make public again”, it is private again with its key. After “New key”, it stays private and is locked here until you enter the key it had before under “Join a private list”. Then load it, wait for the next sync, and change its key again if you still want to.',
    listKeyChangeCancel: 'Cancel key change',
    listKeyChangeCancelled: (name: string) =>
      `The key change of “${name}” is cancelled. The list is here as it is in your storage locations.`,
    listKeyNeedsLoaded:
      'To make this list private, give it a new key or make it public again, set it to “Active” or “Read only” first. A key change replaces the list in your storage locations with what this device has read of it, and a list that is not loaded has nothing read here.',
    listHide: 'Hide on this device',
    listLeave: 'Leave …',
    listKeyWrong:
      'This key opens none of the private lists in your storage locations. Check it for typos and enter it again.',
    listHidePrivateHint:
      'A hidden list stays on this device with its key, only out of sight. To remove both from here, use “Leave …”.',
    listLocked:
      'Locked: the key of this list was changed on another device. Its entries stay here, but nothing is synced. Enter the new key below under “Join a private list”, or remove the list here with “Leave …”. A key is found only in a storage location that holds the private list, so set that one up here too. Without the key, you can still copy the windows of a list that is active here into another active list (right-click its head, then “Copy all windows to ›”; its archive stays behind). A read-only list stays shown as it was last synced here. Set to “Not loaded” (or hidden), it stays here, and the sync no longer warns about it.',
    listLockedBackups:
      'Backups and exports made on this device keep it sealed with the key it had before: that key opens them, the new one does not.',
    listLockedMadePrivate:
      'Locked: this list was made private on another device, and its key is not on this device. Its entries stay here, but nothing is synced. Enter its key below under “Join a private list”. A key is found only in a storage location that holds the private list, so set that one up here too. Without the key, you can still copy the windows of a list that is active here into another active list (right-click its head, then “Copy all windows to ›”; its archive stays behind). A read-only list stays shown as it was last synced here, and “Copy into my list” on one of its windows copies that window. If you do not need the list on this device, set it to “Not loaded” (or hide it). It stays here as it is, and the sync no longer warns about it.',
    listLockedMadePrivateBackups:
      'Backups and exports made on this device hold it readable without its key, as it is here, because it was public here. Once its key is entered here, a removal from older backups asked for on another device (“Make private and remove from older backups”) also cleans this device’s backups.',
    listWithoutKey:
      'The key of this list is not on this device, so backups and exports made here leave the list out (never in the clear). Enter its key below under “Join a private list”.',
    listLeaveConfirm: (name: string) =>
      `Leave “${name}” on this device? It goes from here with its key, and your other devices that have it keep it. It comes back only with a new invitation or the key. If no other device has the list and the key is not written down, it is lost.`,
    listLeft: (name: string) => `You left “${name}” on this device.`,
    listLeaveKept: (name: string) => `“${name}” stays on this device.`,
    leaveSavedTitle: 'Is the copy saved?',
    leaveSavedText: (name: string) =>
      `Check that the file is in your download folder or where you saved it. Leave “${name}” only then. Without the file, its key or another device that has it, the list cannot come back.`,
    leaveSavedAction: 'File saved, leave now',
    listUnhide: 'Show again',
    listsHidden: (count: number) => `Hidden on this device (${count})`,
    listCopyKey: 'Copy',
    listKeyWriteDown:
      'Write this key down and keep it safe. Without it the list is lost once no device has it any more.',
    listPrivateConfirm: (name: string) =>
      `Make “${name}” private? It gets its own key. On your other devices it is locked until you enter the key there.\n\n“Make private”: older backups (here and in the storage locations) still hold it as it was until now.\n\n“Make private and remove from older backups”: the removal cannot be undone. Besides making the list private, it takes it out of this device’s automatic backups (those kept before deleting too) and of this device’s daily backups in the storage locations. The rest of each backup stays. A storage location that cannot be reached now, or is switched off, is cleaned as soon as a sync reaches it again. Your other devices that have the list do the same with their own backups when they next sync. A device without its key does so only once its key is entered there, and devices with an older Tab-Bat keep it in their backups until those are replaced. Backup files in your download folder, and a Tab-Bat server’s own backups of its database, stay as they are.`,
    listMakePrivateClean: 'Make private and remove from older backups',
    listCleaning: (name: string) => `Removing “${name}” from this device’s older backups …`,
    listCleanBrowser: 'the automatic backups in the browser',
    listCleanLocations: 'the storage locations',
    listCleanWaiting: (places: string[]) =>
      `Removing from older backups: waiting for ${places.join(', ')}.`,
    listCleanWaitingGone: (count: number, places: string[]) =>
      `${count === 1 ? 'A list deleted or left here is' : `${count} lists deleted or left here are`} still being removed from older backups: waiting for ${places.join(', ')}.`,
    listCleaned: (name: string, changed: number, failed: number, notReached: string[]) =>
      [
        changed === 0
          ? notReached.length > 0
            ? `No backup looked at so far held “${name}”.`
            : `No older backup of this device held “${name}” any more.`
          : changed === 1
            ? `“${name}” removed from 1 older backup.`
            : `“${name}” removed from ${changed} older backups.`,
        failed === 1
          ? '1 backup could not be changed and still holds it.'
          : failed > 1
            ? `${failed} backups could not be changed and still hold it.`
            : '',
        notReached.length > 0
          ? `Still waiting for: ${notReached.join(', ')}. Each is cleaned as soon as a sync reaches it. With encryption on, this works only while the key of the storage locations is on this device, and one that is switched off is cleaned once it is on again.`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    listNewKeyConfirm: (name: string) =>
      `Give “${name}” a new key? On devices without the new key it is locked. Their copy stays there, but nothing new reaches them. Older backups still hold it with the old key, and this device forgets that key. To open them later, write it down first (“Show key”).`,
    listPublicConfirm: (name: string, openPrivately: boolean) =>
      `Make “${name}” public again? Every device with access to your storage location sees it then.${openPrivately ? ' Its open private windows close and stay in it, saved.' : ''}`,
    listEnterKey: 'Join a private list: invitation code or key',
    listEnterKeyHint:
      'With an invitation code (TBL-…), a device that has the list confirms. With the key (TBK-…), it works right away. The list appears after the next sync as “Not loaded”. Set it above to “Read only” or “Active”.',
    listEnterKeyButton: 'Join',
    listInviteHint:
      'Invitation code: enter it on the other device under “Join a private list”, then confirm on both devices. It does not contain the key.',
    listJoinWaiting: 'Waiting for a device that has the list to answer …',
    listJoinOwnCode: (from: string) => `Compare with ${from}:`,
    listJoinConfirmHint:
      'Confirm here and there only if the other device shows exactly this comparison code.',
    listJoinConfirm: 'Same comparison code: confirm',
    listJoinConfirmed: 'Confirmed here. Now confirm on the other device too …',
    listJoinCancel: 'Cancel',
    listJoinAsks: (device: string, list: string) => `${device} asks to join “${list}”.`,
    listJoinCompare: 'Does the other device show the same comparison code?',
    listJoinCheck: 'Show comparison code',
    listJoinWaitCode: 'Waiting for the other device to show its comparison code …',
    listJoinApprove: 'Same comparison code: hand over the key',
    listJoinReject: 'Reject',
    listKeyEntered: 'Key saved. The list appears with the next sync.',
    listMore: 'More …',
    listMoveUp: 'Move up',
    /** The same for the search in the settings, which names no list. */
    listStatusSearch: 'How each list is loaded on this device',
    listStatusLabel: (name: string) => `How “${name}” is loaded on this device`,
    listRenameAction: 'Rename',
    listArchiveLegend: 'Archive: how many closed windows this list keeps',
    listArchiveConfirmTitle: (name: string) => `Make the archive of “${name}” smaller?`,
    listArchiveConfirmAction: 'Delete the oldest windows',
    listLeaveTitle: (name: string) => `Leave “${name}”?`,
    listLeaveAction: 'Leave list',
    leaveCopyLegend: 'Take a copy along',
    leaveCopyPassphrase: 'As a file, sealed with a passphrase (recommended)',
    leaveCopyPassphraseHint:
      'To import it later, you need only this passphrase, not the list’s key. Tab-Bat does not keep the passphrase. Without it, the file cannot be opened.',
    leavePassphrase: 'Passphrase',
    leavePassphraseAgain: 'Passphrase again',
    leavePassphraseMismatch: 'The two do not match.',
    leavePassphraseMin: (min: number) => `At least ${min} characters.`,
    leaveCopyPlain: 'As a file, not encrypted',
    leaveCopyPlainWarning:
      'Not recommended: the entries of this private list then lie in the clear on the disk, readable for anyone who gets the file.',
    leaveCopyNone: 'No copy',
    leaveKeyHint: 'The automatic backups of this list open only with its key.',
    leaveKeyCopy: 'Copy',
    leaveKeyCopied: 'Copied',
    listDeleteTitle: (name: string) => `Delete “${name}”?`,
    listDeleteAction: 'Delete list',
    confirmClearTitle: 'Delete all windows and tabs?',
    confirmClearAction: 'Delete everything',
    listRenamePrompt: 'New name of the list:',
    listDelete: 'Delete …',
    listDeleteConfirm: (name: string) =>
      `Delete the list “${name}” with all its entries? A backup is made first. Its open windows stay open and go to another list.`,
    listDeletePrivateConfirm: (name: string) =>
      `Delete the private list “${name}” with all its entries, on all devices? A backup is made first (sealed).`,
    listDeleteNotHereConfirm: (name: string) =>
      `Delete the list “${name}” with all its entries, on all devices? This device’s backups hold none of its entries, so the backup made first does not keep them either.`,
    listDeletePrivateNotHereConfirm: (name: string) =>
      `Delete the private list “${name}” with all its entries, on all devices? This device’s backups hold none of its entries, so the backup made first does not keep them either.`,
    listNothingHere: (locations: boolean) =>
      `This device’s backups and exports hold none of this list’s entries.${locations ? ' Your storage locations hold them.' : ''} To have them in this device’s backups, set the list to “Active”.`,
    listLeaveDamaged:
      'What this device holds of this list cannot be read, so no copy can be taken along from here. To keep the list, cancel and use “Hide on this device” instead.',
    listLeaveNothingHere:
      'This device holds none of this list’s entries, so a copy taken along from here would be empty. To take its entries along, set the list to “Active” first. To keep the list on this device, only out of sight, use “Hide on this device” instead.',
    listDeleteMoveFirst:
      'To keep its windows, move them first: right-click the list’s head in the tree, “Move all windows to ›”.',
    listDeleted: (name: string) => `“${name}” is deleted.`,
    listOneActive: 'At least one list stays active.',
    listOpenQuestion: (name: string, count: number) =>
      `${count === 1 ? 'A window' : `${count} windows`} of “${name}” ${count === 1 ? 'is' : 'are'} still open. What should happen to ${count === 1 ? 'it' : 'them'}?`,
    listCloseOpen: 'Close (they stay saved in the list)',
    listKeepOpen: (name: string) => `Keep open and move to “${name}”`,
    listNew: 'New list',
    listNewPlaceholder: 'Work, Home …',
    listTakeOpen: 'Take the open windows into it',
    listCreate: 'Create list',
    listCreated: (name: string) => `“${name}” is created.`,
    serverUrl: 'Server address',
    serverToken: 'Access token of the server',
    serverTokenHint: 'Set when starting the server (TAB_BAT_TOKEN).',
    serverLiveRefused:
      'Live updates do not work right now. Syncing still happens every few minutes. Check that the server is version 0.43 or newer and that a proxy in front of it passes WebSocket connections.',
    deviceRemoveTitle: (name: string) => `Remove ${name}?`,
    deviceRemoveAction: 'Remove device',
    resetAction: 'Reset',
    syncChangeKeyTitle: 'A new key for all devices?',
    syncChangeKeyAction: 'Make a new key',
    insecureTitle: 'Connect without encryption?',
    insecureAction: 'Connect anyway',
    insecureConfirm:
      'This address is not encrypted (http://). The password or token goes over the network in plain text, and without a key your tabs too. ',
    insecureHint:
      'Not encrypted: password or token go over the network in plain text. Use https:// if you can.',
    serverOlder: 'The server is older than this Tab-Bat. Updating the server is recommended.',
    serverConnected: 'Connected to the server.',
    serverFailed: (reason: string) => `The server does not answer as expected: ${reason}`,
    serverKeyLabel: 'Key',
    serverKeyText: 'The key, for your other devices:',
    deviceThisOne: 'this device',
    listUsedBy: (devices: string) => `Active on: ${devices}`,
    listUsedByNoneSeen: 'No device seen from here has it active',
    listChanged: (ago: string, device: string) => `Changed ${ago} on ${device}`,
    listChangedElsewhere: 'another device',
    listDeleteInUse: (usage: string) => `It may still be in use: ${usage}.`,
    listDeleteEverywhere: 'Delete on all devices',
    listDeleteAsked: (name: string) =>
      `Delete “${name}” here as well? It was deleted on another device. A backup is made first.`,
    /** After the questions that delete or leave a private list. */
    listPrivateWindowsGo: (openPrivately: boolean): string =>
      openPrivately
        ? 'Its open private windows stay open under “Private windows” and are saved nowhere. Its other open windows close.'
        : 'Its open windows close.',
    listDeletedThere: (name: string, device: string, ago: string) =>
      `“${name}” was deleted on ${device} (${ago}), but you use it here. If you keep it, it comes back on all devices. Or delete it here as well.`,
    listKeepDeleted: 'Keep (for all devices)',
    listDeleteHereToo: 'Delete here as well',
    listKeptDeleted: (name: string) => `“${name}” stays, and comes back on the other devices.`,
    devicePlaces: (names: string) => `via ${names}`,
    deviceSeen: (time: string) => `last seen ${time}`,
    deviceRemove: 'Remove …',
    followHint:
      'A window open on several of your devices follows along: tabs opened, closed, moved or sent to another address elsewhere do the same here.',
    followActiveTab: 'Also switch to the tab that is active on the other device',
    followActiveTabHint: 'Switch it on on every device that should take part.',
    resetSettings: 'Reset settings',
    resetIntro:
      'Resets the chosen parts of the settings to how Tab-Bat starts. The lists, the storage locations (access and key), the window positions and this profile’s name, color and whether they show stay.',
    resetAll: 'Choose all',
    resetChosen: 'Reset chosen …',
    resetConfirm: (sections: string) => `Reset to the defaults: ${sections}?`,
    resetDone: 'Reset to the defaults.',
    resetSection: 'Reset to the defaults …',
    resetSectionTitle: (section: string) => `Reset “${section}” to the defaults?`,
    resetSectionText: (lines: string[]) =>
      `${lines.length === 1 ? 'This setting goes back' : 'These settings go back'}:\n${lines.join('\n')}`,
    resetSectionLine: (name: string, from: string, to: string) => `${name}: ${from} → ${to}`,
    quickSortName: 'Order of the quick list',
    themeColorsName: 'Customized colors',
    transferUnlock: 'Unlock',
    transferUnlockFirst: 'Unlock the access to the storage locations with its password first.',
    transferAccessOpened: (where: string, key: 'key' | 'none' | 'missing') =>
      `Access to the storage locations unlocked: ${where}${key === 'key' ? ', key included' : key === 'none' ? ', not encrypted' : ', without the key'}. Taking over asks for access to the addresses.`,
    transferInIntro: 'From a settings file or a setup code of another installation.',
    transferChooseFile: 'Choose file …',
    transferCode: 'Setup code',
    transferCheck: 'Check',
    transferNoChanges: 'The settings are the same as here.',
    waitingTitle: 'Settings from another device wait for you',
    waitingIntro:
      'Another device changed these settings in a way that is not taken over by itself: it drops a question, deletes sooner or more, or keeps the text of pages. Until you decide, this device keeps its own.',
    waitingFrom: (at: string) => `changed ${at}`,
    waitingFromDevice: (device: string, at: string) => `changed on ${device}, ${at}`,
    waitingTake: 'Take over',
    waitingKeep: 'Keep mine',
    waitingTakeOne: (key: string) => `Take over ${key}`,
    waitingKeepOne: (key: string) => `Keep mine for ${key}`,
    waitingTakeAll: 'Take over all',
    waitingKeepAll: 'Keep all of mine',
    waitingTaken: (count: number) =>
      count === 0
        ? 'Nothing taken over: the change no longer waits, or the setting was changed here since.'
        : count === 1
          ? 'Taken over.'
          : `${count} settings taken over.`,
    waitingKept: (count: number) =>
      count === 0
        ? 'Nothing kept: the change no longer waits.'
        : count === 1
          ? 'Kept. The same change is not offered again, but a later one is.'
          : `${count} settings kept. The same changes are not offered again, but later ones are.`,
    transferChanges: (count: number) =>
      count === 1 ? '1 setting changes:' : `${count} settings change:`,
    transferWarnings: {
      loses: 'smaller: what is beyond it is deleted',
      'asks-less': 'no question any more before this',
      'cleans-up-sooner': 'suggests deleting saved tabs sooner',
      'reads-pages': 'keeps the text of pages for the search',
    } as Record<ChangeWarning, string>,
    transferReplacesAccess: (where: string | undefined) =>
      where
        ? `This device then stops syncing with ${where} and uses the storage location and key from the file instead.`
        : 'The key of this device is then replaced by the one from the file.',
    transferKeyStays: (places: string) =>
      `The key of this device is then replaced by the one from the file. Staying here as they are: ${places}. One encrypted with the old key gets nothing more from this device and says the key was changed, until it is connected again with that key.`,
    transferReplacesServer: (url: string) =>
      `This device then stops using the Tab-Bat server ${url} and uses the one from the file instead.`,
    transferNeedOldKey: (places: string) =>
      `The key from the file replaces the one this device has now. Files in the storage locations it no longer uses still need the old key: ${places}. If you have not kept that key anywhere else, cancel and keep it first (“Show key”).`,
    transferEncryptsStaying: (places: string) =>
      `This device is set to “None”. It then encrypts with the key from the file. Staying here as they are, without encryption: ${places}. This device then writes encrypted files there that your devices without encryption cannot read, and no longer reads their files there. To use the key there too, connect each again in its section (your devices without encryption are then asked for the key). To keep them without encryption, cancel.`,
    transferNoneMeetsServer: (url: string) =>
      `The file sets this device to “None”. The Tab-Bat server ${url} stays here. If it is encrypted, it gets nothing more from this device. The key stays on this device. If the server is encrypted with it, the server’s section offers to use it again.`,
    transferSwitchesOnServer: (url: string) =>
      `The Tab-Bat server ${url} is set up here but switched off. Taking over switches it on.`,
    transferServerPlace: (url: string, on: boolean) =>
      `Tab-Bat server ${url}${on ? '' : ' (switched off)'}`,
    transferHasAccess: 'It contains the access to the storage locations. Enter its password:',
    transferApply: 'Take over',
    transferApplied: 'Taken over.',
    transferAppliedWithAccess:
      'Taken over, storage locations included. The sync starts in a moment.',
    transferAppliedNoKey:
      'Taken over. The key was not included: enter it under Storage location, or let this device join with a confirmation.',
    transferNewer: 'This comes from a newer Tab-Bat. Update Tab-Bat here first.',
    transferWrongPassword: 'Wrong password.',
    transferNotSettings:
      'This is not a Tab-Bat settings file or setup code. Choose the file made under “As a file or setup code”, or paste the whole setup code.',
    transferAsksAccess: (names: string[]) =>
      `When taking over, the browser asks for the access needed by ${names.map((name) => `“${name}”`).join(', ')}. If it is not given, ${names.length === 1 ? 'that setting stays as it is here.' : 'those settings stay as they are here.'}`,
    transferLeftOut: (names: string[]) =>
      `Left out, as the browser did not give the access it needs: ${names.map((name) => `“${name}”`).join(', ')}. Switch it on later in its section of the settings, and the browser asks then.`,
    transferAccessRefused: (names: string[]) =>
      `Nothing taken over: the browser did not give the access. It was asked for the storage locations together with the access for ${names.map((name) => `“${name}”`).join(', ')}. Take over again to ask only for the storage locations. ${names.length === 1 ? 'That setting then stays as it is here.' : 'Those settings then stay as they are here.'}`,
    backUp: 'Back up',
    everyMinutes: (minutes: number) => `every ${minutes} minutes`,
    hourly: 'hourly',
    daily: 'daily',
    everyHours: (hours: number) => `every ${hours} hours`,
    keepBackupsLabel: 'Backups to keep',
    keepBackupsHint:
      'The newest ones, and besides them one a day for the last 14 days and one a week for the last 8 weeks. Backups made before deleting (a list, everything) stay a month. If the newest backup has less than half as many entries as the biggest, the biggest stays too.',
    shortcuts: 'Keyboard shortcuts',

    startOver: 'Start over',
    startOverIntro:
      'Deletes all windows, tabs, notes and sections from Tab-Bat, for example to import again from Tabs Outliner. With a storage location, they go on your other devices too. Settings and automatic backups stay.',
    exportFirst: 'Export first …',
    deleteAll: 'Delete all windows and tabs …',
    confirmClear: (windows: number, tabs: number, shared: readonly string[]) =>
      `Delete ${windows === 1 ? 'the window' : `all ${windows} windows`} with ${plural(tabs, 'tab', 'tabs')}, plus notes, sections and the archive, from Tab-Bat?\n\n` +
      (shared.length > 0
        ? `They also go on your other devices, in ${shared.length === 1 ? 'the list' : 'these lists'}: ${shared.map((name) => `“${name}”`).join(', ')}.\n\n`
        : '') +
      'Open windows stay open in the browser and then appear as new entries. ' +
      'Tab-Bat first creates an automatic backup. Undo in the Tab-Bat window brings everything back.',
    deleting: 'Deleting …',
    deleted: 'Deleted. Undo in the Tab-Bat window (Ctrl+Z).',
    clearNoAnswer:
      'Tab-Bat’s background does not answer. Look in the Tab-Bat window whether your windows are still there. If they are, try again in a moment.',

    labs: 'Labs',
    labsIntro:
      'Experiments, each switched on or off on this device only. They may change or go away in a later version.',
    labsOnAtFirst: 'On at first.',
    // Per experiment: its name and a line on what it changes; per choice, its options.
    labsNames: {
      titlesParallel: 'Get titles: several pages at once',
      titlesPrivate: 'Get titles: in a private window',
      markFollowsFront: 'Tab by tab: the reading mark follows the active tab',
    } satisfies Record<LabId, string>,
    labsHints: {
      titlesParallel:
        '“Get missing titles” and “Get titles again” open up to three pages at once, each in a tab of its own. That is faster, but each page then stays in the browser’s list of recently closed tabs. Otherwise one tab goes through the pages one after another and leaves one entry there.',
      titlesPrivate:
        'The pages for titles open in a minimized private window. They do not go into the browser’s history or its recently closed tabs. A page that needs a login usually gives no title there. All private windows share one session, so no titles are fetched while you have a private window of your own open, and opening one ends it.',
      markFollowsFront:
        'In a window worked tab by tab, the tab you bring to the front takes the reading mark after a moment, also one opened beside the tab you are reading. Tabs opened in the background do not take it. When a pinned tab, a tab that opens with the window or an empty new tab is active, the mark stays where it was. When you close the window, its open tabs stay saved in it, except empty new tabs, and the tab with the mark opens first next time, then the queue. With only one tab open, closing the window still counts as done, and the next tab opens.',
    } satisfies Record<LabId, string>,
    labsPrivateNotAllowed:
      'Off: Tab-Bat is not allowed in private windows. Allow it in the browser’s extension details to use this.',
    labsOptions: {} satisfies LabOptionTexts,
  },
  de: {
    title: 'Tab-Bat – Einstellungen',
    saved: 'Gespeichert',

    moreInHelp: 'Mehr dazu in der Hilfe',
    clicking: 'Klicken und Öffnen',
    pages: {
      settings: 'Einstellungen',
      data: 'Daten und Geräte',
      advanced: 'Erweitert',
      shortcuts: 'Tastenkürzel',
      news: 'Neuigkeiten',
    },
    pagesLabel: 'Seiten der Einstellungen',
    pageProblem: 'Ein Speicherort meldet ein Problem',
    deviceOnly: 'nur dieses Gerät',
    deviceOnlyTitle:
      'Nur dieses Gerät: wird nicht abgeglichen, auf jedem Gerät für sich eingestellt.',
    defaultMark: 'Standard',
    defaultOn: 'an',
    defaultOff: 'aus',
    sectionSync: 'Die Einstellungen dieses Abschnitts abgleichen',
    sectionSyncedTitle: 'Mit deinen anderen Geräten abgeglichen. Klicken zum Abschalten.',
    sectionNotSyncedTitle: 'Nicht mit deinen anderen Geräten abgeglichen. Klicken zum Abgleichen.',
    thisDevice: 'Dieses Gerät',
    deviceName: 'Name dieses Geräts',
    otherDevices: 'Andere Geräte',
    alsoSync: 'Auch diese Einstellungen abgleichen',
    alsoSyncIntro:
      'Die gewählten Einstellungen gehen an deine anderen Installationen mit demselben Speicherort. Je Einstellung gewinnt die zuletzt geänderte. Manche Änderungen warten auf dich, bis du sie übernimmst oder deine behältst: solche, die eine Rückfrage abschalten, früher oder mehr löschen oder Seitentexte behalten. Passwörter und Schlüssel gehen nie mit. Das Abgleich-Symbol an der Überschrift jedes Abschnitts schaltet dieselben Einstellungen.',
    takeAlong: 'Als Datei mitnehmen',
    takeAlongIntro:
      'Ein anderes Gerät oder einen anderen Browser wie diesen einrichten, mit einer Datei oder einem Einrichtungscode. Nichts über dieses Gerät geht mit (Fensterpositionen, sein Gerätename).',
    exportHeading: 'Listen exportieren',
    exportIntro: 'Alle Listen als eine Datei, zum Aufheben oder um sie anderswo zu importieren.',
    backupOverview: 'Wo deine Backups liegen',
    backupOverviewHint:
      'Ein Backup in diesem Browser hilft gegen Versehen. Eine Datei im Download-Ordner oder ein Speicherort übersteht auch eine Neuinstallation des Browsers. Liegt der Speicherort auf einem anderen Gerät oder einem Server, übersteht er auch den Verlust dieses Geräts.',
    backupOverviewNotRead: 'Die Backups in diesem Browser ließen sich nicht lesen.',
    lineBrowser: 'In diesem Browser',
    lineDownload: 'Download-Ordner',
    lineWebdav: (name: string | undefined) => (name ? `WebDAV (${name})` : 'WebDAV'),
    lineLocal: (name: string | undefined) => (name ? `Lokaler Ordner (${name})` : 'Lokaler Ordner'),
    lineServer: (name: string | undefined) =>
      name ? `Tab-Bat-Server (${name})` : 'Tab-Bat-Server',
    forgetPlace: 'Diesen Speicherort vergessen …',
    forgetPlaceTitle: (name: string) => `${name} auf diesem Gerät vergessen?`,
    forgetPlaceText:
      'Dieses Gerät gleicht nicht mehr mit ihm ab und vergisst seine Adresse, Anmeldung oder seinen Ordner, seinen Stand und seine Zeiten und den Zugriff, den der Browser dafür gegeben hat. Im Speicherort selbst wird nichts gelöscht. Die Listen, Backups und Dateien anderer Geräte bleiben dort. Die Listen auf diesem Gerät bleiben, wie sie sind, und der Schlüssel auch. Verbindest du ihn später wieder, geht es wie auf einem neuen Gerät: Du gibst zuerst die Adresse ein (oder wählst den Ordner), dann den Schlüssel.',
    forgetPlaceAction: 'Vergessen',
    forgetPlaceDone: (name: string) =>
      `${name} ist auf diesem Gerät vergessen. Darin wurde nichts gelöscht.`,
    forgetFailed: (reason: string) => `Nicht vergessen: ${reason}`,
    forgetAllHeading: 'Speicherorte vergessen',
    forgetAllIntro:
      'Dieses Gerät vergisst alle Speicherorte, so wie „Diesen Speicherort vergessen …“ einen. In den Speicherorten wird nichts gelöscht, und die Listen auf diesem Gerät bleiben, wie sie sind.',
    forgetAllNone: 'Auf diesem Gerät ist kein Speicherort eingerichtet.',
    forgetAllKey: 'Auch den Schlüssel von diesem Gerät entfernen',
    forgetAllKeyShown: 'Heb den Schlüssel auf, bevor er von diesem Gerät entfernt wird:',
    forgetAllKeyPassphrase:
      'Dieses Gerät nutzt eine Passphrase. Um wieder zu verbinden, brauchst du diese Passphrase noch einmal.',
    forgetAllKeyNotShown:
      'Dieses Gerät kann seinen Schlüssel nicht zeigen (er wurde mit einem Tab-Bat vor 0.29 eingerichtet).',
    forgetAllKeyWarning:
      'Ohne den Schlüssel lassen sich die Listen und Backups in deinen Speicherorten von hier aus nicht mehr lesen. Heb ihn auf, oder sorge dafür, dass ein anderes Gerät ihn noch hat.',
    forgetAll: 'Alle Speicherorte vergessen …',
    forgetAllTitle: 'Alle Speicherorte auf diesem Gerät vergessen?',
    forgetAllText: (names: string, key: boolean) =>
      `Dieses Gerät vergisst ${names}. Es gleicht nicht mehr mit ihnen ab und vergisst ihre Adressen, Anmeldungen und Ordner, ihren Stand und ihre Zeiten und den Zugriff, den der Browser dafür gegeben hat. In den Speicherorten selbst wird nichts gelöscht, und die Listen auf diesem Gerät bleiben, wie sie sind. ${key ? 'Auch der Schlüssel wird von diesem Gerät entfernt. Ohne ihn lassen sich die Listen und Backups in den Speicherorten von hier aus nicht mehr lesen.' : 'Der Schlüssel bleibt auf diesem Gerät.'} Verbindest du später wieder, geht es wie auf einem neuen Gerät: Du gibst zuerst die Adresse ein (oder wählst den Ordner), dann den Schlüssel.`,
    forgetAllAction: 'Alle vergessen',
    forgetAllDone: (key: boolean): string =>
      key
        ? 'Alle Speicherorte und der Schlüssel sind auf diesem Gerät vergessen. In den Speicherorten wurde nichts gelöscht.'
        : 'Alle Speicherorte sind auf diesem Gerät vergessen, der Schlüssel bleibt. In den Speicherorten wurde nichts gelöscht.',
    forgetKeyOnly: 'Schlüssel von diesem Gerät entfernen …',
    forgetKeyTitle: 'Schlüssel von diesem Gerät entfernen?',
    forgetKeyText:
      'Auf diesem Gerät ist kein Speicherort mehr eingerichtet. Ohne den Schlüssel lassen sich die Listen und Backups in deinen Speicherorten von hier aus nicht mehr lesen, und ein Speicherort, den du wieder verbindest, fragt nach seinem Schlüssel. In den Speicherorten wird nichts gelöscht.',
    forgetKeyAction: 'Schlüssel entfernen',
    forgetKeyDone:
      'Der Schlüssel ist von diesem Gerät entfernt. In den Speicherorten wurde nichts gelöscht.',
    backupNever: 'noch kein Backup',
    backupFailed: 'beim letzten Mal fehlgeschlagen',
    backupToday: (time: string) => `heute ${time}`,
    backupYesterday: (time: string) => `gestern ${time}`,
    backupsKeptCount: (count: number) => `${count} aufbewahrt`,
    backupsKeptAtMost: (count: number) => `bis zu ${count} aufbewahrt`,
    shortcutsIntro:
      'Die Tasten im Baum und die Kürzel, die überall im Browser gelten. Hier gibt es nichts einzustellen. Diese Kürzel kannst du im Browser selbst ändern.',
    newsIntro:
      'Was jede Version gebracht hat, die neueste zuerst. Nach einem Update, das Neues bringt, weist auch eine Zeile oben im Baum darauf hin, einmal auf diesem Gerät.',
    newTabs: 'Neue und verschobene Tabs',
    tabBatWindow: 'Das Tab-Bat-Fenster',
    cleanupOld: 'Alte Tabs aufräumen',
    openLegend: 'Tabs und Fenster öffnen',
    doubleClick: 'Doppelklick',
    doubleClickHint:
      'Ein Doppelklick öffnet einen Tab oder ein Fenster oder holt es nach vorn. Ein einfacher Klick wählt aus, mit Strg oder Umschalt mehrere.',
    singleClick: 'Einfachklick',
    singleClickHint:
      'Ein Klick öffnet einen Tab oder ein Fenster oder holt es nach vorn, wie bei einem Link. Auswählen kannst du mit Strg oder Umschalt.',
    partialLegend: 'Ein Fenster, von dem nur einige Tabs offen sind',
    openAll: 'Übrige Tabs auch öffnen',
    openAllHint: 'Das Fenster im Browser entspricht danach wieder Tab-Bat.',
    focusOnly: 'Nur nach vorn holen',
    focusOnlyHint: '„Alle Tabs öffnen“ gibt es dann im Kontextmenü.',
    openLoadLegend: 'Wenn sich ein gespeichertes Fenster öffnet',
    openLoadAll: 'Alle Tabs laden',
    openLoadAllHint: '„Öffnen ohne zu laden“ gibt es dann im Kontextmenü.',
    openUnloaded: 'Nur den aktiven Tab laden',
    openUnloadedHint:
      'Die anderen Tabs zeigen ihren Titel, laden aber erst, wenn du zu ihnen gehst. Große Fenster öffnen sich dadurch schnell und brauchen wenig Arbeitsspeicher. „Öffnen und alle Tabs laden“ gibt es dann im Kontextmenü.',
    openUnloadedChrome:
      'In Chrome laden die Tabs trotzdem kurz an. Chrome kann keinen Tab entladen öffnen, deshalb entlädt Tab-Bat jeden, sobald er seine Adresse hat. Das spart Arbeitsspeicher, aber nicht das erste Laden.',
    openLoadMarked: 'Auch Tabs mit „Mit dem Fenster öffnen“ laden',
    openLoadMarkedHint:
      'Die Markierung wirkt in Fenstern, deren Tabs sich nur einzeln oder Tab für Tab öffnen. Angeheftete Tabs laden immer.',
    openLoadMarkedFixed:
      'Das kannst du ändern, sobald „Nur den aktiven Tab laden“ gewählt ist. Bis dahin laden alle Tabs.',
    moveIntoSavedLegend: 'Offene Tabs in ein geschlossenes Fenster verschieben',
    moveIntoSavedOpenMoved: 'Fenster mit diesen Tabs öffnen',
    moveIntoSavedOpenMovedHint:
      'Sie bleiben offen, und die übrigen Tabs des Fensters bleiben geschlossen.',
    moveIntoSavedOpenAll: 'Fenster mit allen Tabs öffnen',
    moveIntoSavedOpenAllHint: 'Die verschobenen Tabs bleiben offen, die übrigen gehen auch auf.',
    moveIntoSavedClose: 'Tabs schließen, Fenster bleibt geschlossen',
    moveIntoSavedCloseHint: 'Sie bleiben geschlossen im Fenster gespeichert.',

    appearance: 'Darstellung',
    language: 'Sprache',
    languageBrowser: (name: string) => `Wie der Browser (${name})`,
    languageHint: 'Der Name der Erweiterung in den Menüs des Browsers folgt dessen Sprache.',
    colors: 'Farben',
    likeSystem: 'Wie das System',
    moreColors: 'Weitere Farben',
    customized: (label: string) => `${label} (angepasst)`,
    customizeColors: (label: string) => `Farben von „${label}“ anpassen`,
    systemIsDark: (label: string) =>
      `Das System ist gerade dunkel, deshalb gelten die Änderungen für „${label}“.`,
    systemIsLight: (label: string) =>
      `Das System ist gerade hell, deshalb gelten die Änderungen für „${label}“.`,
    changed: 'geändert',
    resetTo: (label: string) => `Auf „${label}“ zurücksetzen`,
    mixedHint: 'Rahmen, Linien, Hover und die Farbe der Auswahl werden aus diesen Farben gemischt.',

    colorBg: 'Hintergrund',
    colorText: 'Text',
    colorSaved: 'Gespeicherte Einträge',
    colorOpen: 'Grüne Markierung (Abgleich läuft)',
    colorAccent: 'Auswahl und Hervorhebung',
    colorNamed: 'Benannte Fenster',
    colorNote: 'Notizen',
    colorNotice: 'Hinweise',

    presetLight: 'Hell',
    presetDark: 'Dunkel',
    presetContrastLight: 'Kontrastreich hell',
    presetContrastDark: 'Kontrastreich dunkel',
    presetSepia: 'Gedämpft',
    presetSlate: 'Schiefer',
    presetBlack: 'Nacht',

    autostart: 'Tab-Bat beim Start des Browsers öffnen',
    autostartHint:
      'Sonst öffnest du Tab-Bat über das Symbol in der Symbolleiste (in der Schnellwahl dort: „Im Tab-Bat-Fenster“).',
    closeStartWindow: 'Das leere Startfenster des Browsers schließen',
    closeStartWindowHint:
      'Startet der Browser mit einem Fenster, das nur einen neuen Tab zeigt, schließt Tab-Bat es, sobald sein eigenes Fenster oder ein mit „Beim Start öffnen“ markiertes Fenster offen ist. Nichts schließt sich, solange andere Fenster offen sind (etwa wenn der Browser die letzte Sitzung zurückholt). Ein Fenster mit mehr als dem neuen Tab bleibt offen, ebenso eines, das du später öffnest. Auch eine Startseite, die du in den Einstellungen des Browsers gewählt hast, bleibt offen. Der Browser zeigt sie, weil du es so eingestellt hast. Soll sich das Fenster schließen, lass den Browser mit der Seite „Neuer Tab“ starten.',
    windowLabel: 'Unbenannte Fenster zeigen',
    windowLabelChoices: {
      domains: 'Die Namen ihrer Seiten',
      favicons: 'Die Symbole ihrer Seiten',
      'active-tab': 'Den aktiven Tab',
    } as Record<'domains' | 'favicons' | 'active-tab', string>,
    windowLabelHint: 'Benannte Fenster zeigen immer ihren Namen.',
    dropPreview: 'Die Stelle, an der gezogene Einträge landen',
    dropPreviewChoices: {
      off: 'Nur die Markierung',
      preview: 'Mit einer Vorschau der Einträge',
      placeholder: 'Mit einem Platzhalter',
    },
    dropPreviewHints: {
      off: 'Eine Linie markiert die Stelle, ein Rahmen den Eintrag, in den sie kommen.',
      preview:
        'Eine blasse Kopie des ersten Eintrags steht dort, wo sie landen würden, und die Zeilen darunter rücken nach unten.',
      placeholder:
        'Eine leere Zeile in der Akzentfarbe steht dort, wo sie landen würden, und die Zeilen darunter rücken nach unten.',
    },
    dropBlock: 'Das Fenster oder der Eintrag, in dem gezogene Einträge landen',
    dropBlockChoices: {
      off: 'Nicht hervorgehoben',
      tint: 'Eingefärbt',
      bar: 'Mit einem Balken an seiner Einrückung',
      barTint: 'Mit Balken und leichter Färbung',
    },
    dropBlockHint:
      'Tab-Bat hebt es erst hervor, wenn der Zeiger einen Moment darauf bleibt, damit beim Weiterziehen nichts flackert.',
    motion: 'Animationen',
    motionChoices: {
      system: 'Wie das System',
      normal: 'Normal',
      short: 'Kurz',
      off: 'Aus',
    } as Record<'system' | 'normal' | 'short' | 'off', string>,
    setupAgain: 'Einrichtung …',
    storageHeading: 'Speicherort',
    storageListsShort: 'Listen',
    serverFillIn: 'Erst Adresse und Token des Servers eintragen.',
    storageIntro:
      'Ein Speicherort bewahrt deine Listen außerhalb dieses Browsers auf. Du brauchst ihn für mehrere Geräte, und mit ihm überstehen deine Listen eine Neuinstallation. Jeder Speicherort bekommt ein Backup pro Tag.',
    storageIntroKinds:
      'Welcher? Ein lokaler Ordner, wenn ein Cloud-Programm schon einen abgleicht (OneDrive, Dropbox, Google Drive; nicht in Firefox). WebDAV, wenn du Nextcloud, ownCloud oder ein NAS hast. Ein Tab-Bat-Server, wenn du selbst einen betreibst: Er sagt deinen Geräten sofort Bescheid. Mehrere nebeneinander gehen auch.',
    keyHeading: 'Schlüssel, der den Speicherort verschlüsselt',
    keyIntro:
      'Mit Schlüssel oder Passphrase sind deine Listen im Speicherort mit einem Schlüssel verschlüsselt, den nur deine Geräte haben. Der Speicherort sieht weiterhin die Namen deiner Geräte und wann sie geschrieben haben. Schreib dir den Schlüssel auf. Ohne ihn lassen sich die Listen dort nicht wieder lesen.',
    keyIntroOther:
      'Ein anderes Gerät bekommt den Schlüssel, indem du ihn dort eingibst oder das Gerät hier mit einem kurzen Vergleichscode bestätigst.',
    backupHeading: 'Backup',
    backupIntro:
      'Gegen Versehen und Fehler sichert Tab-Bat alle Listen automatisch in diesem Browser, beim Start und in einem festen Abstand. Die Backups liegen im Menü ⋯ unter „Automatische Backups“, und dort kannst du auch eine Datei importieren.',
    devicesNone: 'Andere Geräte erscheinen hier, sobald ein Speicherort eingerichtet ist.',
    syncUrl: 'WebDAV-Adresse',
    syncUrlHint:
      'Nextcloud: Dateien → Einstellungen (unten links) → WebDAV. Tab-Bat legt dort einen Ordner „Tab-Bat“ an.',
    syncUser: 'Benutzername',
    syncPassword: 'Passwort',
    syncPasswordHint:
      'Besser ein App-Passwort als dein eigenes (Nextcloud: Einstellungen → Sicherheit → Geräte & Sitzungen). Es bleibt auf diesem Gerät.',
    syncMachine: 'Name dieses Geräts',
    syncMachinePlaceholder: (fallback: string) =>
      fallback
        ? `leer: „${fallback}“; oder zum Beispiel „Büro“`
        : 'zum Beispiel „Büro“ oder „Laptop“',
    syncMachineHint:
      'Jeder Browser und jedes Profil gleicht für sich ab und zählt als eigenes Gerät. Mehrere dürfen denselben Namen haben, etwa alle Browser im Büro. Die anderen Geräte sehen dann den Browser neben dem Namen („Büro · Firefox“).',
    syncEncryption: 'Verschlüsselung',
    syncEncryptionModes: {
      key: 'Mit erzeugtem Schlüssel',
      passphrase: 'Mit Passphrase',
      none: 'Keine',
    },
    syncEncryptionHints: {
      key: 'Der Speicherort kann deine Tabs nicht lesen, nur die Namen deiner Geräte. Du bekommst einmal den Schlüssel und gibst ihn auf deinen anderen Geräten ein (am besten im Passwortmanager aufheben).',
      passphrase:
        'Wie der Schlüssel, aber aus einer selbst gewählten Passphrase: einem langen Passwort, am besten aus mehreren Wörtern. Das ist nur so stark wie die Passphrase, denn wer den Speicherort betreibt, kann beliebig oft Passphrasen ausprobieren.',
      none: 'Der Speicherort kann deine Tabs lesen (jede Adresse, die du offen hattest).',
    },
    syncCode: 'Schlüssel deiner anderen Geräte',
    syncCodeHint:
      'Lass das Feld zum Start leer. Wenn du verbindest, erzeugt Tab-Bat für einen leeren Speicherort einen neuen Schlüssel und fragt bei einem schon genutzten nach dessen Schlüssel. Ohne den Schlüssel kann niemand die Daten im Speicherort lesen.',
    syncPassphrase: 'Passphrase',
    syncPassphraseAgain: 'Passphrase wiederholen',
    syncPassphraseHint:
      'Mindestens 8 Zeichen. Nimm auf den anderen Geräten dieselbe. Ist sie vergessen, lassen sich die Daten im Speicherort nicht mehr lesen.',
    syncKeySet: 'Der Schlüssel ist auf diesem Gerät eingerichtet und gilt für alle Speicherorte.',
    syncNewCode:
      'Dein neuer Schlüssel. Heb ihn jetzt sicher auf (Passwortmanager) und gib ihn auf deinen anderen Geräten ein. „Schlüssel zeigen“ zeigt ihn wieder:',
    placeEmptyMade:
      'Dieser Speicherort war leer, also hat dieses Gerät seinen Schlüssel erzeugt. Heb ihn sicher auf (am besten im Passwortmanager). Deine anderen Geräte brauchen ihn, wenn sie sich verbinden. Später zeigt ihn jedes Gerät, das ihn hat, unter Einstellungen → Daten und Geräte → Speicherort → Schlüssel, der den Speicherort verschlüsselt → „Schlüssel zeigen“.',
    placeEmptyPassphrase:
      'Dieser Speicherort war leer, also ist er jetzt mit deiner Passphrase verschlüsselt. Deine anderen Geräte brauchen dieselbe Passphrase, wenn sie sich verbinden.',
    placeInUse: (passphrase: boolean, join: boolean) =>
      passphrase
        ? `Dieser Speicherort wird schon von anderen Geräten genutzt und ist mit ihrer Passphrase verschlüsselt. Gib diese Passphrase hier ein${join ? ' oder lass dieses Gerät von einem dieser Geräte bestätigen' : ''}.`
        : `Dieser Speicherort wird schon von anderen Geräten genutzt und ist verschlüsselt. Gib hier seinen Schlüssel ein (TBK-…)${join ? ' oder lass dieses Gerät von einem dieser Geräte bestätigen' : ''}. Du findest den Schlüssel auf einem dieser Geräte unter Einstellungen → Daten und Geräte → Speicherort → Schlüssel, der den Speicherort verschlüsselt → „Schlüssel zeigen“.`,
    placeOtherKey: (passphrase: boolean, join: boolean) =>
      passphrase
        ? `Dieser Speicherort wird von anderen Geräten genutzt und ist mit ihrer Passphrase verschlüsselt, nicht mit dem Schlüssel dieses Geräts. Um mit ihnen abzugleichen, gib diese Passphrase hier ein${join ? ' oder lass dieses Gerät von einem dieser Geräte bestätigen' : ''}. Dieses Gerät nutzt sie dann für alle Speicherorte.`
        : `Dieser Speicherort wird von anderen Geräten mit einem anderen Schlüssel als dem dieses Geräts genutzt. Um mit ihnen abzugleichen, gib hier seinen Schlüssel ein (TBK-…)${join ? ' oder lass dieses Gerät von einem dieser Geräte bestätigen' : ''}. Dieses Gerät nutzt ihn dann für alle Speicherorte. Du findest den Schlüssel auf einem dieser Geräte unter Einstellungen → Daten und Geräte → Speicherort → Schlüssel, der den Speicherort verschlüsselt → „Schlüssel zeigen“.`,
    keyWhere:
      'Du findest den Schlüssel auf einem Gerät, das ihn hat: Einstellungen → Daten und Geräte → Speicherort → Schlüssel, der den Speicherort verschlüsselt → „Schlüssel zeigen“.',
    placeCheckUnreadable:
      'Dieser Speicherort wird genutzt, aber diese Version von Tab-Bat kann die Datei nicht lesen, die sagt, mit welchem Schlüssel er verschlüsselt ist (keycheck.json). Deshalb wurde dort nichts geschrieben. Haben deine anderen Geräte ein neueres Tab-Bat, aktualisiere es zuerst auf diesem Gerät. Sonst ist die Datei vielleicht beschädigt. Auf einem Gerät, das dort abgleicht, schreibt „Neuen Schlüssel für alle Geräte erzeugen …“ sie neu.',
    placeCheckMissing:
      'In diesem Speicherort liegen Dateien anderer Geräte, aber die Datei fehlt, die sagt, mit welchem Schlüssel sie verschlüsselt sind (keycheck.json). Dieses Gerät weiß nicht, welcher das ist, und hat dort nichts geschrieben. Vielleicht ist die Datei noch unterwegs, etwa während ein Cloud-Programm den Ordner kopiert. Warte, bis es fertig ist, und versuch es dann erneut.',
    placeUnknownKeyHint:
      'Hast du den Schlüssel, gib ihn ein, bevor du es erneut versuchst. Öffnet er die Dateien dort, nutzt dieses Gerät ihn für alle Speicherorte.',
    placeUnknownHint:
      'Kommt die Datei nicht von selbst zurück, verbinde diesen Speicherort auf einem Gerät, das seinen Schlüssel hat, noch einmal. Dieses Gerät schreibt die Datei dann neu.',
    placeTryAgain: 'Erneut versuchen',
    placeTakeNew: 'Mit neuem Schlüssel nutzen …',
    placeTakePassphrase: 'Mit neuer Passphrase nutzen …',
    placeTakeOwn: 'Mit dem Schlüssel dieses Geräts nutzen …',
    placeTakeTitle: 'Diesen Speicherort mit einem anderen Schlüssel nutzen?',
    placeTakeText: (wanted: 'own' | 'new' | 'passphrase') =>
      `${{ own: 'Der Schlüssel dieses Geräts verschlüsselt dann diesen Speicherort, für alle Geräte.', new: 'Dieses Gerät erzeugt einen neuen Schlüssel. Er verschlüsselt dann diesen Speicherort, für alle Geräte.', passphrase: 'Die Passphrase, die du unter „Schlüssel, der den Speicherort verschlüsselt“ eingegeben hast, verschlüsselt dann diesen Speicherort, für alle Geräte.' }[wanted]} Deine anderen Geräte gleichen dort nicht mehr ab, bis du diesen Schlüssel auf ihnen eingibst. Gelöscht wird nichts, aber was sie dort vorher verschlüsselt haben, lässt sich mit diesem Schlüssel nicht öffnen. Tu das nur, wenn die fehlende Datei nicht zurückkommt und du den alten Schlüssel nicht findest.`,
    placeTakeAction: 'Diesen Schlüssel nutzen',
    replaceKeyTitle: 'Schlüssel dieses Geräts ersetzen?',
    replaceKeyText: (places: string) =>
      `Ein Gerät hat einen Schlüssel für alle seine Speicherorte. Diese nutzen den Schlüssel, den dieses Gerät jetzt hat: ${places}. Liegen dort nur Dateien dieses Geräts, wechseln sie zum anderen Schlüssel. Liegen dort Dateien deiner anderen Geräte, brauchen diese den jetzigen Schlüssel weiter, und dieses Gerät gleicht dort nicht mehr ab. Hast du ihn nirgends sonst aufgehoben, brich ab und heb ihn zuerst auf („Schlüssel zeigen“).`,
    replaceKeyOff:
      'Der ausgeschaltete wechselt nicht. Er behält den Schlüssel, den dieses Gerät jetzt hat.',
    replaceKeyAction: 'Schlüssel ersetzen',
    placeOff: (name: string) => `${name} (ausgeschaltet)`,
    otherServerTitle: 'Anderen Tab-Bat-Server nutzen?',
    otherServerText: (old: string) =>
      `Dieses Gerät gleicht dann nicht mehr mit ${old} ab und vergisst seine Adresse und sein Zugangstoken. Der Schlüssel, den dieses Gerät jetzt hat, passt nicht zum neuen Server. Gibst du den Schlüssel des neuen Servers ein, ersetzt er den jetzigen, aber die Dateien auf ${old} brauchen den jetzigen weiter. Hast du ihn nirgends sonst aufgehoben, brich ab und heb ihn zuerst auf („Schlüssel zeigen“).`,
    otherServerAction: 'Neuen Server nutzen',
    syncKeyIncomplete:
      'Dieses Gerät hat einen Schlüssel, aber die Angaben, an denen ihn deine anderen Geräte erkennen, fehlen oder passen nicht. Neue Geräte lassen sich von hier aus dann nicht einrichten. Wähle „Neuen Schlüssel für alle Geräte erzeugen …“ unter „Schlüssel, der den Speicherort verschlüsselt“, schreib dir den neuen Schlüssel auf und gib ihn auf deinen anderen Geräten ein. Gelöscht wurde nichts.',
    keyUnseen:
      'Dieses Gerät hat einen neuen Schlüssel erzeugt, aber vielleicht hast du ihn nicht gesehen, weil die Einstellungen geschlossen wurden oder das Verbinden fehlschlug. Heb ihn jetzt sicher auf (Passwortmanager). Deine anderen Geräte brauchen ihn:',
    keyNoted: 'Ich habe ihn aufgeschrieben',
    newKeyStopped: (place: string, reason: string) =>
      `Es wurde kein neuer Schlüssel erzeugt und nichts geändert, denn dieser Speicherort lässt sich gerade nicht nutzen: ${place}. ${reason} Für einen neuen Schlüssel müssen alle Speicherorte erreichbar sein. Sorg dafür oder vergiss diesen hier, dann versuch es erneut.`,
    newKeyLater: (places: string) =>
      `Nicht mehr erreicht: ${places}. Dieses Gerät bringt den neuen Schlüssel beim nächsten Abgleich dorthin, der durchkommt. Bis dahin gilt dort der alte Schlüssel.`,
    newKeyNewer: (places: string) =>
      `Ein anderes Gerät hat den Schlüssel im selben Moment gewechselt, und sein Schlüssel gilt hier: ${places}. Gib ihn dort ein oder erzeuge noch einmal einen neuen Schlüssel für alle Geräte.`,
    syncShowKey: 'Schlüssel zeigen',
    syncShownKey:
      'Der Schlüssel des Speicherorts. Gib ihn auf deinen anderen Geräten ein, wenn sie sich verbinden:',
    syncKeyNotShown:
      'Dieser Schlüssel wurde mit einem Tab-Bat vor 0.29 eingerichtet und lässt sich nicht zeigen. Gib ihn hier einmal neu ein („Schlüssel deiner anderen Geräte eingeben“). Danach lässt er sich zeigen.',
    syncCopy: 'Kopieren',
    syncConnect: 'Speichern und verbinden',
    syncNow: 'Jetzt abgleichen',
    syncWebdav: 'WebDAV (Nextcloud, ownCloud, NAS …)',
    syncStateOff: 'aus',
    syncStateNotConnected: 'noch nicht verbunden',
    syncStateConnected: 'verbunden',
    syncStateError: 'Fehler, siehe unten',
    syncStateLastSynced: (time: string) => `zuletzt abgeglichen ${time}`,
    syncStateSyncing: 'wird abgeglichen …',
    syncStateRetrying: 'neuer Versuch …',
    syncSyncedAt: (time: string) => `Zuletzt abgeglichen ${time}`,
    syncNotYet: 'Noch nicht abgeglichen',
    syncRunning: 'Wird abgeglichen …',
    syncRetrying: 'Neuer Versuch …',
    syncFailedAt: (time: string | undefined, what: string, again: boolean) =>
      `${time ? `Letzter Versuch um ${time} fehlgeschlagen` : 'Letzter Versuch fehlgeschlagen'}: ${what}${again ? ' Tab-Bat versucht es von selbst erneut.' : ''}`,
    syncConnected: 'Verbunden. Der erste Abgleich läuft.',
    syncBadUrl: 'Das ist keine Webadresse. Prüfe sie auf Tippfehler.',
    syncNoAccess: 'Tab-Bat darf auf diese Adresse nicht zugreifen. Verbinde erneut und erlaube es.',
    syncNoAccessPort:
      'Firefox lässt keine Anfrage an diese Adresse durch. Eine frühere Version von Tab-Bat hat den Zugriff mit ihrem Port erbeten, und das nimmt Firefox nicht an. Verbinde erneut und erlaube den Zugriff auf die Adresse. Gelöscht wurde nichts.',
    syncNoAccessFirefox:
      'Nicht verbunden. Dieser Speicherort braucht Zugriff auf seine Adresse, und Firefox fragt nach „Surf-Aktivität“. Gemeint sind Adressen und Titel deiner Tabs. Sie gehen nur zu deinem Speicherort, standardmäßig verschlüsselt. Verbinde erneut und erlaube beides.',
    syncNoConsent:
      'Firefox erlaubt Tab-Bat nicht, „Surf-Aktivität“ zu teilen. Gemeint sind Adressen und Titel deiner Tabs, die nur zu deinem Speicherort gingen, standardmäßig verschlüsselt. Daher geht nichts dorthin. Verbinde erneut und erlaube es, oder erlaube es bei den Berechtigungen von Tab-Bat unter about:addons. Gelöscht wurde nichts.',
    syncNoKey: 'Der Schlüssel fehlt auf diesem Gerät. Gib ihn ein und verbinde erneut.',
    syncWrongKey: 'Dieser Schlüssel passt nicht zu den Daten im Speicherort.',
    syncUsesCode:
      'Der Speicherort ist mit einem erzeugten Schlüssel verschlüsselt. Wähle das und gib den Schlüssel ein.',
    syncUsesPassphrase:
      'Der Speicherort ist mit einer Passphrase verschlüsselt. Wähle das und gib sie ein.',
    syncPassphraseShort: 'Die Passphrase braucht mindestens 8 Zeichen.',
    syncPassphraseDiffers: 'Die beiden Passphrasen unterscheiden sich.',
    syncNever: 'nie',
    placeTimes: (sync: string, backup: string) =>
      `Zuletzt abgeglichen: ${sync} · Backup: ${backup}`,
    syncFolderAccess:
      'Tab-Bat darf den Ordner gerade nicht benutzen. Der Browser gibt ihn frei, sobald die Einstellungen geschlossen werden oder nach einem Neustart. Erlaube ihn unter „Lokaler Ordner“ wieder, mit „Bei jedem Besuch erlauben“.',
    syncNoFolder: 'Noch kein Ordner gewählt.',
    syncLocalShort: 'Lokaler Ordner',
    syncKeyChanged:
      'Der Schlüssel im Speicherort wurde auf einem anderen Gerät gewechselt. Gib den neuen ein oder lass dieses Gerät mit Bestätigung beitreten.',
    syncPlaceEncrypted:
      'Dieser Speicherort ist verschlüsselt, aber dieses Gerät ist auf keine Verschlüsselung („Keine“) eingestellt, daher geht nichts dorthin. Wähle unter „Schlüssel, der den Speicherort verschlüsselt“ die Art von Schlüssel, die er nutzt, und gib diesen Schlüssel ein. Ein Gerät, das ihn verschlüsselt, zeigt den Schlüssel dort mit „Schlüssel zeigen“.',
    syncListLocked:
      'Eine Liste ist auf diesem Gerät gesperrt. Sie wird erst wieder abgeglichen, wenn du ihren Schlüssel unter Einstellungen → Listen eingibst. Brauchst du sie hier nicht, stell sie dort stattdessen auf „Nicht geladen“.',
    placeEncryptedNone:
      'Dieser Speicherort ist verschlüsselt, daher kann dieses Gerät ihn nicht ohne Verschlüsselung nutzen.',
    noEncryptionTitle: 'Auf diesem Gerät nicht mehr verschlüsseln?',
    noEncryptionText:
      'Dieses Gerät schreibt seine Listen und Backups dann als Klartext in den Speicherort, lesbar für jeden, der ihn öffnen kann, und der Schlüssel wird von diesem Gerät entfernt. Deine anderen Geräte und die Dateien, die schon in deinen Speicherorten liegen, brauchen den Schlüssel weiter. Hast du ihn nirgends sonst aufgehoben, brich ab und heb ihn zuerst auf („Schlüssel zeigen“). Ein verschlüsselter Speicherort bekommt von diesem Gerät ohne seinen Schlüssel nichts.',
    noEncryptionAction: 'Nicht mehr verschlüsseln',
    serverKeyHereUnused:
      'Dieser Tab-Bat-Server ist mit dem Schlüssel verschlüsselt, der noch auf diesem Gerät liegt, aber dieses Gerät ist auf „Keine“ eingestellt, daher geht nichts dorthin. Nutzt du diesen Schlüssel wieder, verschlüsselt dieses Gerät damit, auch für seine anderen Speicherorte.',
    serverUseKeyHere: 'Schlüssel dieses Geräts nutzen',
    placeEncryptedKeyKept:
      'Verbunden. Dieser Speicherort ist mit dem Schlüssel dieses Geräts verschlüsselt, daher verschlüsselt dieses Gerät weiter damit („Keine“ wurde nicht gespeichert). Der erste Abgleich läuft.',
    plainAgainHint:
      'Dieses Gerät hat den Schlüssel dieses Speicherorts nicht. Verschlüsselt ihn kein Gerät mehr (etwa nachdem in Tab-Bat 1.0.0 „Keine“ gewählt wurde), kann er wieder ohne Verschlüsselung genutzt werden.',
    plainAgain: 'Speicherort wieder ohne Verschlüsselung nutzen …',
    plainAgainTitle: 'Diesen Speicherort wieder ohne Verschlüsselung nutzen?',
    plainAgainText:
      'Damit wird die Datei, die sagt, mit welchem Schlüssel dieser Speicherort verschlüsselt ist (keycheck.json), für alle Geräte entfernt. Sie und die verschlüsselten Einstellungen, die deine Geräte dort teilen, bleiben dort 30 Tage beiseitegelegt. Listen, Backups und alles andere darin bleiben, wie sie sind. Danach gleichen dieses Gerät und deine anderen Geräte mit „Keine“ ohne Verschlüsselung mit ihm ab, als Klartext, lesbar für jeden, der ihn öffnen kann. Tu das nur, wenn kein Gerät ihn mehr verschlüsselt. Geräte, die noch mit seinem Schlüssel verschlüsseln, gleichen dort nicht mehr mit den anderen ab, bis sie auch auf „Keine“ stehen. Auf einem Tab-Bat-Server legen sie die Datei wieder an, sodass die Geräte ohne Verschlüsselung wieder anhalten. Hast du den Schlüssel noch, brich ab und gib ihn stattdessen ein.',
    plainAgainAction: 'Ohne Verschlüsselung nutzen',
    plainAgainDone:
      'Der Speicherort wird wieder ohne Verschlüsselung genutzt. Der erste Abgleich läuft.',
    plainAgainServerOld:
      'Dieser Tab-Bat-Server kann diese Datei (keycheck.json) noch nicht entfernen. Aktualisiere den Server und versuch es dann erneut.',
    syncKeyChangedHere:
      'Neuer Schlüssel eingerichtet. Schreib ihn dir auf. Deine anderen Geräte brauchen ihn, oder sie treten mit Bestätigung bei.',
    syncChangeKey: 'Neuen Schlüssel für alle Geräte erzeugen …',
    syncChangeKeyConfirm:
      'Einen neuen Schlüssel für alle Geräte erzeugen? Deine anderen Geräte können dann nicht mehr lesen oder schreiben, bis sie ihn bekommen (neuen Schlüssel eingeben oder mit Bestätigung beitreten). Das ist für den Fall gedacht, dass du ein Gerät entfernt hast, das nicht mehr mitlesen soll.',
    changeKeyLeaves: (name: string) =>
      `${name} ist ausgeschaltet und bekommt den neuen Schlüssel nicht. Seine Dateien brauchen weiter den Schlüssel, den dieses Gerät jetzt hat und danach nicht mehr hat. Soll der Server den neuen Schlüssel auch bekommen, brich ab und schalte ihn zuerst ein.`,
    joinAsk: 'Stattdessen von einem anderen Gerät bestätigen lassen',
    joinAskHint:
      'Öffne dann die Tab-Bat-Einstellungen auf einem Gerät, das den Schlüssel hat. Dort erscheint eine Anfrage, beide Geräte zeigen denselben Vergleichscode, und du bestätigst auf beiden.',
    joinWaiting:
      'Warte auf ein anderes Gerät … Öffne dort die Tab-Bat-Einstellungen unter Speicherort.',
    joinCompare: (name: string) =>
      `„${name}“ hat geantwortet. Prüfe, ob dort derselbe Vergleichscode steht wie hier. Nur wenn ja, bestätige auf beiden Geräten:`,
    joinConfirm: 'Vergleichscode gleich: bestätigen',
    joinConfirmed: 'Hier bestätigt. Bestätige jetzt auch auf dem anderen Gerät …',
    joinDone: (name: string) =>
      `Beigetreten: Der Schlüssel kam von „${name}“. Der erste Abgleich läuft.`,
    joinTimeout:
      'Keine Antwort innerhalb von 30 Minuten. Frag erneut, wenn das andere Gerät bereit ist.',
    joinRequests: 'Beitrittsanfragen',
    joinCheck: 'Vergleichscode zeigen',
    joinCompareHere:
      'Bestätige es hier nur, wenn das andere Gerät genau diesen Vergleichscode zeigt.',
    joinApprove: 'Vergleichscode gleich: bestätigen',
    joinReject: 'Ablehnen',
    joinApproved: (name: string) => `„${name}“ bekommt jetzt den Schlüssel.`,
    joinKeyOld:
      'Der Schlüssel lässt sich hier nicht weitergeben. Gib ihn hier einmal neu ein („Schlüssel deiner anderen Geräte eingeben“) und bestätige dann erneut.',
    syncOtherKeyElsewhere: (target: string) =>
      `Hier liegen Dateien anderer Geräte mit einem anderen Schlüssel: ${target}. Dieses Gerät gleicht dort vorerst nicht ab. Stelle diese Geräte auf diesen Schlüssel um oder verbinde dort erneut mit dem anderen Schlüssel.`,
    syncOtherKeyServer:
      'Der Tab-Bat-Server behält seinen anderen Schlüssel, denn er enthält Listen oder Dateien anderer Geräte, die damit geschrieben sind. Willst du überall einen Schlüssel nutzen, wähle hier „Neuen Schlüssel für alle Geräte erzeugen …“. Deine anderen Geräte brauchen dann diesen Schlüssel.',
    syncKeyOther: 'Schlüssel deiner anderen Geräte eingeben',
    syncKeySave: 'Schlüssel speichern',
    syncKeySaved: 'Schlüssel gespeichert. Der Abgleich nutzt ihn ab jetzt.',
    syncKeyNeedsTarget:
      'Verbinde zuerst einen Speicherort (WebDAV oder lokaler Ordner): Dort wird der Schlüssel geprüft.',
    syncKeyNeeded:
      'Der Speicherort nutzt einen anderen Schlüssel als dieses Gerät. Gib den Schlüssel oder die Passphrase deiner anderen Geräte ein und speichere ihn.',
    syncLocal: 'Lokaler Ordner (OneDrive, Dropbox, Google Drive, Syncthing …)',
    syncLocalUnsupportedShort: 'nicht in diesem Browser',
    syncLocalIntro:
      'Tab-Bat schreibt in einen Ordner auf diesem Gerät, und das Sync-Programm deiner Cloud (OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing …) bringt ihn zu deinen anderen Geräten. Wähle dort jeweils denselben Ordner der Cloud. Fragt der Browser nach, nimm „Bei jedem Besuch erlauben“. Sonst gilt der Zugriff nur, solange diese Seite offen ist.',
    syncLocalChosen: (name: string, folder: string) =>
      `Ordner: „${name}“, Tab-Bat schreibt darin nach „${folder}“.`,
    syncLocalChoose: 'Ordner wählen und verbinden …',
    syncLocalOther: 'Anderen Ordner wählen …',
    syncLocalAllow: 'Ordner wieder erlauben',
    syncLocalUnsupported:
      'Ein lokaler Ordner geht nur in Chrome und anderen Chromium-Browsern. Firefox kann nicht in Ordner schreiben, nimm dort WebDAV.',
    syncNotRunning: 'Der Hintergrund von Tab-Bat antwortet nicht. Versuch es gleich noch einmal.',
    dockHeading: 'Andocken',
    dockIntro:
      'Andocken stellt Tab-Bat an den linken Rand seines Bildschirms, in voller Höhe. Das geschieht, wenn Tab-Bat aufgeht, wenn sich die Bildschirme ändern und nachdem du es verschoben oder in der Größe geändert hast. Die Breite, die du ihm gibst, merkt es sich je Bildschirmgröße. Unter Wayland (Linux) geht Andocken nicht.',
    dockModes: { off: 'Aus', tree: 'Nur Tab-Bat', all: 'Tab-Bat und Browserfenster' },
    dockHints: {
      off: '',
      tree: 'Browserfenster bleiben, wo sie sind.',
      all: 'Browserfenster auf demselben Bildschirm füllen den Rest neben Tab-Bat, wenn sie aufgehen oder Tab-Bat sie nach vorn holt. Fenster auf anderen Bildschirmen bleiben, wo sie sind.',
    },
    searchHeading: 'Suche',
    searchIntro:
      'Die Suche findet Tabs über Titel, Adresse, Notiz und Fensternamen. Diese Optionen machen sie klüger. Jede schaltest du einzeln ein oder aus, und alles bleibt auf diesem Gerät.',
    searchWords: 'Suche in eigenen Worten',
    searchWordsHint:
      'Füllwörter wie „der Tab, wo ich … gelesen habe“ fallen weg, kleine Tippfehler zählen (in Wörtern ab fünf Buchstaben), und nicht jedes Wort muss passen. Die besten Treffer kommen zuerst, und Enter geht sie durch.',
    searchPageText: 'Auch im Text der Seiten suchen',
    searchPageTextHint:
      'Tab-Bat liest die Seiten, die beim Einschalten offen sind, und danach jede Seite beim Laden. Es behält auf diesem Gerät, was sie über sich selbst sagen (Beschreibung, Überschriften), sonst ihren Anfang. Dafür braucht es Zugriff auf alle Seiten, und der Browser fragt jetzt danach. Gefunden werden nur diese Seiten. Schaltest du es aus, wird der Text gelöscht und der Zugriff zurückgegeben.',
    searchPageTextUse: (pages: number, megabytes: number) =>
      `Derzeit: ${plural(pages, 'Seite', 'Seiten')}, etwa ${megabytes} MB.`,
    searchPageTextBlocked:
      'Der Browser erlaubt Tab-Bat gerade nicht, Seiten zu lesen (nach einem Update, oder im Browser zurückgenommen). Bis du es wieder erlaubst, kommt kein neuer Seitentext dazu. Was schon gelesen ist, bleibt.',
    searchPageTextAllow: 'Wieder erlauben',
    privateHeading: 'Private Fenster',
    privateIntro:
      'Tab-Bat zeigt offene private Fenster am Ende des Baums unter „Private Fenster“ und speichert sie dort nicht: nicht in einer Liste, nicht in Backups, nicht im Diagnose-Protokoll. Gespeichert wird nur, was du in eine Liste übernimmst, auch in eine private Liste, die ihre Fenster privat öffnet (Listen), und ein Link oder eine Seite, die du nach der Nachfrage von Tab-Bat aus einem privaten Fenster hinzufügst.',
    privateNotAllowed:
      'Private Fenster stehen in Tab-Bat unter „Private Fenster“, mit allem, was eine Liste kann. Gespeichert werden sie nicht, außer du übernimmst eines in eine Liste oder fügst einen Link oder eine Seite daraus hinzu. Erlaube Tab-Bat dafür in den Details der Erweiterung im Browser für private Fenster.',
    privateMoveAsk: 'Fragen, bevor ein Fenster zwischen privat und normal wechselt',
    privateMoveAskHint:
      'Wenn ein Fenster aus einer privaten Liste in eine normale kommt oder umgekehrt. Aus nach „Verstanden, nicht mehr fragen“.',
    privateLeaveAsk: 'Fragen, bevor Einträge eine private Liste verlassen',
    privateLeaveAskHint:
      'Wenn Einträge aus einer privaten Liste oder den privaten Fenstern in eine andere Liste verschoben oder kopiert werden, wo sie ohne den Schlüssel dieser Liste gespeichert werden. Aus nach „Verstanden, nicht mehr fragen“.',
    privateAsk: 'Beim Schließen eines privaten Fensters anbieten, es zu übernehmen',
    privateAskHint:
      'Nützlich für eine frische Sitzung ohne Cookies, deren Tabs bleiben sollen. Schließt ein privates Fenster, bietet ein Hinweis an, seine Adressen als gespeichertes Fenster zu übernehmen. Sonst ist ein geschlossenes privates Fenster weg.',
    openWarningLabel: 'Vor dem Öffnen vieler Tabs auf einmal nachfragen',
    openWarningBefore: 'ab',
    openWarningUnit: 'Tabs',
    openWarningHint:
      '0 fragt nie. Sehr große Fenster kannst du auch auf „Nur einzeln öffnen“ stellen (Rechtsklick).',
    newTabLegend: 'Strg+T setzt den neuen Tab',
    containers: 'Gespeicherte Tabs in ihrer Tab-Umgebung öffnen',
    containersHint:
      'Ein Tab in einer Tab-Umgebung (Arbeit, Bank) öffnet wieder dort, mit seinen Anmeldungen. Das gilt nur auf diesem Gerät, andere Geräte öffnen ihn ohne Tab-Umgebung. Firefox fragt nach dem Recht, Tab-Umgebungen zu übergeben (Cookies liest Tab-Bat nicht).',
    newTabBelowChoice: 'Unter den aktuellen Tab',
    newTabBelowHint: 'Im Baum, und in der Tab-Leiste direkt daneben.',
    newTabEndChoice: 'Ans Ende des Fensters',
    newTabEndHint: 'Wie der Browser es macht. Links kommen immer unter ihre Seite.',
    newTabOtherKey: (key: string) =>
      `Das Kürzel „Neuer Tab, Alternativverhalten“ (${key}) macht das jeweils andere: darunter, wenn Strg+T ans Ende setzt, und umgekehrt.`,
    newTabOtherUnset: (firefox: boolean) =>
      `Das Kürzel „Neuer Tab, Alternativverhalten“ macht das jeweils andere: darunter, wenn Strg+T ans Ende setzt, und umgekehrt. Es ist noch nicht belegt: wähle eine Taste unter ${firefox ? 'about:addons → Zahnrad-Menü → „Tastenkombinationen für Erweiterungen verwalten“' : 'chrome://extensions/shortcuts (Adresse in die Adressleiste kopieren)'}.`,
    newTabCopyAddress: 'Adresse kopieren',
    arrangeTabStrip: 'Unter-Tabs ziehen in der Tab-Leiste mit',
    arrangeTabStripHint:
      'Ziehst du einen Tab in der Tab-Leiste, folgen ihm seine Unter-Tabs aus dem Baum. Sonst bleiben sie, wo sie sind, und rücken im Baum an seinen Platz.',
    quickListPopup: 'Schnellwahl am Symbol in der Symbolleiste zeigen',
    quickListPopupOn: (quick: string, tree: string) =>
      `An: Ein Klick auf das Symbol in der Symbolleiste${quick ? ` und ${quick} öffnen` : ' öffnet'} die Schnellwahl der offenen und benannten Fenster und Favoriten als kleines Fenster am Symbol.${tree ? ` Tab-Bat selbst öffnet ${tree}.` : ''}`,
    quickListPopupOff: (quick: string) =>
      `Aus: Ein Klick auf das Symbol in der Symbolleiste öffnet Tab-Bat.${quick ? ` ${quick} öffnet Tab-Bat mit der Schnellwahl darin.` : ''}`,
    badgeSync: '„!“ am Symbol in der Symbolleiste zeigen, wenn beim Abgleich etwas schiefging',
    badgeSyncHint:
      'Das „!“ erscheint, wenn ein Speicherort nicht abgeglichen werden konnte, auch während Tab-Bat es erneut versucht. So siehst du es auch bei geschlossenem Tab-Bat-Fenster. Zeigst du mit der Maus auf das Symbol, sagt es dasselbe wie das Abgleich-Symbol in Tab-Bat: den Speicherort, was schiefging und seit wann. Ein fehlgeschlagenes Speichern zeigt „!“ in jedem Fall.',
    badgeTabs: 'Anzahl der offenen Tabs am Symbol in der Symbolleiste zeigen',
    badgeTabsHint:
      'Tabs privater Fenster zählen nur, wenn Tab-Bat sie zeigt. Gibt es ein „!“ zu zeigen, geht es vor.',
    profileHeading: 'Dieses Profil',
    profileShow: 'Name und Farbe für dieses Profil zeigen',
    profileShowHint:
      'Für mehrere Browser-Profile mit Tab-Bat, damit du ihre Tab-Bat-Fenster auseinanderhältst. Schaltest du es ohne Namen ein, trägt Tab-Bat den Namen dieses Geräts ein, falls es einen hat. Der Name steht im Titel des Tab-Bat-Fensters. Ein Streifen in der Farbe mit dem Namen steht oben im Tab-Bat-Fenster und in der Seitenleiste, und der erste Buchstabe in der Farbe markiert das Symbol in der Symbolleiste und das Symbol der Tab-Bat-Seite. Name und Farbe werden nicht abgeglichen. Schaltest du es aus, bleiben sie erhalten.',
    profileName: 'Name',
    profileNameHint:
      'Ohne Namen zeigt Tab-Bat nichts davon. Auf den Symbolen liest sich ein Name am besten, der mit einem Buchstaben anfängt. Ein Emoji ist dort kaum zu erkennen.',
    profileColor: 'Farbe',
    profileColorHint:
      'Die Symbole haben die Farbe so wie hier. Der Streifen ist dunkler, wenn Tab-Bat helle Farben hat, und heller, wenn es dunkle hat.',
    profileColors: {
      blue: 'Blau',
      green: 'Grün',
      red: 'Rot',
      orange: 'Orange',
      purple: 'Lila',
      pink: 'Pink',
      teal: 'Petrol',
      gray: 'Grau',
    },
    shortcutsLink: 'Tastenkürzel',

    archive: 'Archiv',
    archiveIntro:
      'Fenster ohne Namen, die du im Browser schließt, kommen ins Archiv der Liste. Benannte Fenster und Favoriten bleiben in der Liste, ebenso Notizen, gespeicherte Tabs und Tabs mit Notiz oder Favoritenmarke in anderen Fenstern. Die Größe gilt auf allen Geräten.',
    keepLastBefore: 'Die letzten',
    keepLastAfter: 'Fenster behalten',
    archiveCount: 'Anzahl Fenster im Archiv',
    keepAll: 'Alle Fenster behalten',
    noArchive: 'Kein Archiv',
    noArchiveHint:
      'Geschlossene Fenster ohne Namen verschwinden aus der Liste, bis auf das, was darin gespeichert oder markiert war.',
    confirmArchiveOff: (archived: number) =>
      archived === 1
        ? 'Das Archiv enthält 1 Fenster. Es wird gelöscht.'
        : `Das Archiv enthält ${archived} Fenster. Sie werden alle gelöscht.`,
    confirmArchiveShrink: (archived: number, dropped: number) =>
      `Das Archiv enthält ${archived} Fenster. ${dropped === 1 ? 'Das älteste wird' : `Die ${dropped} ältesten werden`} gelöscht.`,

    cleanupIntro:
      'Tab-Bat schlägt ab und zu vor, gespeicherte Tabs zu löschen, die du lange nicht benutzt hast. Ohne dich wird nichts gelöscht. „Aufräumen …“ im Menü ⋯ geht jederzeit.',
    cleanupSuggest: 'Vorschlagen',
    cleanupInterval: (days: number) =>
      days === 0
        ? 'nie'
        : days === 7
          ? 'jede Woche'
          : days === 30
            ? 'jeden Monat'
            : days === 90
              ? 'alle drei Monate'
              : 'jedes Jahr',
    cleanupOldAfter: 'Tabs gelten als alt nach',
    cleanupAge: (days: number) =>
      days < 365
        ? `${Math.round(days / 30)} Monaten`
        : days === 365
          ? '1 Jahr'
          : `${days / 365} Jahren`,
    exportNow: 'Als Datei exportieren …',
    downloadBackup: 'Auch in den Download-Ordner',
    downloadBackupChoices: { off: 'Nie', daily: 'Täglich', weekly: 'Wöchentlich' } as Record<
      'off' | 'daily' | 'weekly',
      string
    >,
    downloadBackupLast: (at: string) => `Zuletzt: ${at}`,
    downloadBackupNone: 'Noch keines. Das nächste kommt mit dem nächsten Backup.',
    downloadBackupError: (why: string) => `Das letzte ist nicht fertig geworden: ${why}`,
    downloadBackupHint:
      'Tab-Bat legt eine Datei unter Downloads/Tab-Bat ab, ohne dass der Browser fragt. Sie liegt außerhalb des Browsers und bleibt deshalb, wenn Tab-Bat entfernt wird. Das ist praktisch, wo es keinen Speicherort gibt, vor allem in Firefox.',
    downloadBackupKeep: 'Dateien behalten',
    transferSyncOwn:
      'Über den Abgleich von Tab-Bat (WebDAV, Ordner, Tab-Bat-Server; auch zwischen Chrome und Firefox)',
    transferSyncGroups: 'Diese Bereiche:',
    transferOut: 'Als Datei oder Einrichtungscode',
    transferOutIntro:
      'Alle Einstellungen, als Datei oder als eine Zeile Text, die du auf dem anderen Gerät einfügst.',
    transferWithAccess:
      'Zugang zu den Speicherorten mitnehmen (Adresse, Anmeldung oder Token, Schlüssel), mit einem Passwort verschlüsselt',
    transferPassword: 'Passwort für diesen Zugang',
    transferPasswordHint: 'Wird auf dem anderen Gerät abgefragt. Mindestens 8 Zeichen.',
    transferPasswordShort: 'Das Passwort braucht mindestens 8 Zeichen.',
    transferSaveFile: 'Als Datei speichern …',
    transferCopyCode: 'Einrichtungscode kopieren',
    transferSaved: 'Gespeichert.',
    transferCopied:
      'Einrichtungscode kopiert. Füge ihn auf dem anderen Gerät unter „Von einem anderen Gerät übernehmen“ ein.',
    transferIn: 'Von einem anderen Gerät übernehmen',
    lists: 'Listen',
    devicesHint:
      'Die Geräte, die die Speicherorte nutzen, mit ihren aktiven Listen. Ein Gerät, das seit einem Monat nicht gesehen wurde, ist ausgegraut. Ein entferntes Gerät verschwindet von hier und kommt wieder, wenn es wieder benutzt wird.',
    deviceRemoveConfirm: (name: string) =>
      `„${name}“ aus den Geräten entfernen? Seine Listen bleiben.`,
    server: 'Tab-Bat-Server',
    serverIntro:
      'Ein eigener Tab-Bat-Server ist ein Speicherort für die Listen wie WebDAV oder ein Ordner, und der schnellste: Er sagt den anderen Geräten sofort Bescheid. Er nutzt den Schlüssel unten wie die anderen Speicherorte, außer die Verschlüsselung ist aus.',
    serverKey: 'Der Schlüssel',
    serverKeyHint:
      'Deine Listen auf dem Server sind mit dem Schlüssel verschlüsselt. Leg auf dem ersten Gerät einen an und gib ihn auf den anderen ein.',
    serverKeyEnter: 'Diesen Schlüssel verwenden',
    serverKeyMake: 'Neuen Schlüssel anlegen (erstes Gerät)',
    syncListsHint:
      'Alle Listen kommen in die hier eingerichteten Speicherorte. Listen von anderen Geräten kommen auf diesem Gerät als „Nicht geladen“ an.',
    syncListsChoose: 'Unter Listen wählen, welche hier geladen werden',
    listsIntro:
      'Mehrere Listen von Fenstern, zum Beispiel Arbeit und Zuhause. Aktive Listen stehen auf diesem Gerät in Tab-Bat, jede unter ihrem Kopf. Lesende Listen stehen unten, nicht geladene bleiben gespeichert, aber aus dem Weg. Eine Liste von einem anderen Gerät kommt hier als „Nicht geladen“ an. Stell sie auf „Nur lesen“ oder „Aktiv“, um sie zu sehen. Backups und Exporte von diesem Gerät enthalten die Einträge einer Liste erst, wenn sie hier einmal aktiv war.',
    listsHint:
      'Der Punkt markiert die Liste, die neue Fenster bekommt, die der Browser von sich aus öffnet (beim Start, aus anderen Programmen). Fenster, die du aus einem Fenster einer Liste öffnest, bleiben in dieser Liste.',
    listMain: 'Meine Liste',
    listDefault: 'Neue Fenster kommen hierher',
    listActive: 'Aktiv',
    listPassive: 'Nur lesen',
    listUnloaded: 'Nicht geladen',
    listsArrived: (count: number) =>
      count === 1
        ? 'Eine Liste von einem anderen Gerät ist hier als „Nicht geladen“ angekommen. Die Zeile dieser Liste zeigt „Neu hier“.'
        : `${count} Listen von anderen Geräten sind hier als „Nicht geladen“ angekommen. Die Zeilen dieser Listen zeigen „Neu hier“.`,
    listsArrivedHide: 'Hinweis ausblenden',
    listNewHere: 'Neu hier',
    listRename: 'Umbenennen …',
    listPrivate: 'Privat: nur Geräte mit ihrem Schlüssel sehen diese Liste',
    listPrivateMore: 'Privat …',
    listPrivateOff:
      'Privat machen: Die Liste bekommt einen eigenen Schlüssel. Nur Geräte mit diesem Schlüssel sehen sie, andere nicht einmal ihren Namen. Backups enthalten sie verschlüsselt mit diesem Schlüssel.',
    listPrivateOn:
      'Privat: Nur Geräte mit ihrem Schlüssel sehen diese Liste. Ein anderes Gerät tritt mit dem Einladungscode (hier bestätigt) oder dem Schlüssel bei. Vor jemandem an deinem entsperrten Gerät schützt die Verschlüsselung nicht.',
    listMakePrivate: 'Privat machen',
    listOpenPrivately: 'Im Browser privat öffnen',
    listOpenPrivatelyHint:
      'Die Fenster der Liste gehen als private Fenster auf. Nichts davon kommt in den Verlauf, und Anmeldungen und Cookies enden mit dem Fenster. Die Liste selbst wird gespeichert (verschlüsselt) und kommt auf deine Geräte mit, die ihren Schlüssel haben. Schaltest du es aus, schließen sich ihre offenen privaten Fenster und bleiben in der Liste gespeichert.',
    listDefaultPrivate: 'Neue private Fenster kommen in',
    listDefaultPrivateNone: 'Private Fenster (nie gespeichert)',
    listMakePublic: 'Wieder öffentlich machen',
    listShowKey: 'Schlüssel zeigen',
    listNewKey: 'Neuer Schlüssel',
    listKeyLockedHint:
      'Solange diese Liste gesperrt ist, lässt sich ihr Schlüssel hier nicht ändern: „Privat machen“, „Neuer Schlüssel“ und „Wieder öffentlich machen“ gibt es wieder, sobald ihr aktueller Schlüssel eingegeben ist.',
    listKeyChangeWaits:
      'Der Schlüsselwechsel dieser Liste ist nicht hinausgegangen: Dieses Gerät hatte die Liste noch nicht gelesen. Deshalb hat sich in deinen Speicherorten nichts geändert, und die Liste wird hier nicht abgeglichen. „Schlüsselwechsel abbrechen“ macht die Liste hier zu dem, was sie in deinen Speicherorten ist. Nach „Privat machen“ ist sie wieder öffentlich. Nach „Wieder öffentlich machen“ ist sie wieder privat, mit ihrem Schlüssel. Nach „Neuer Schlüssel“ bleibt sie privat und ist hier gesperrt, bis du unter „Einer privaten Liste beitreten“ den Schlüssel eingibst, den sie vorher hatte. Lade sie dann, warte den nächsten Abgleich ab und wechsle ihren Schlüssel noch einmal, wenn du das weiterhin willst.',
    listKeyChangeCancel: 'Schlüsselwechsel abbrechen',
    listKeyChangeCancelled: (name: string) =>
      `Der Schlüsselwechsel von „${name}“ ist abgebrochen. Die Liste ist hier so, wie sie in deinen Speicherorten ist.`,
    listKeyNeedsLoaded:
      'Um diese Liste privat zu machen, ihr einen neuen Schlüssel zu geben oder sie wieder öffentlich zu machen, stell sie zuerst auf „Aktiv“ oder „Nur lesen“. Ein Schlüsselwechsel ersetzt die Liste in deinen Speicherorten durch das, was dieses Gerät von ihr gelesen hat, und von einer nicht geladenen Liste ist hier nichts gelesen.',
    listHide: 'Auf diesem Gerät ausblenden',
    listLeave: 'Verlassen …',
    listKeyWrong:
      'Dieser Schlüssel öffnet keine der privaten Listen in deinen Speicherorten. Prüf ihn auf Tippfehler und gib ihn noch einmal ein.',
    listHidePrivateHint:
      'Eine ausgeblendete Liste bleibt mit ihrem Schlüssel auf diesem Gerät, nur nicht sichtbar. Um beide von hier zu entfernen, nimm „Verlassen …“.',
    listLocked:
      'Gesperrt: Der Schlüssel dieser Liste wurde auf einem anderen Gerät gewechselt. Die Einträge der Liste bleiben hier, aber es wird nichts abgeglichen. Gib unten unter „Einer privaten Liste beitreten“ den neuen Schlüssel ein, oder entferne die Liste hier mit „Verlassen …“. Ein Schlüssel wird nur in einem Speicherort gefunden, der die private Liste enthält. Richte diesen also auch hier ein. Ohne Schlüssel kannst du die Fenster einer Liste, die hier aktiv ist, trotzdem in eine andere aktive Liste kopieren (Rechtsklick auf ihren Kopf, dann „Alle Fenster kopieren nach ›“; ihr Archiv bleibt zurück). Eine nur gelesene Liste bleibt so angezeigt, wie sie hier zuletzt abgeglichen wurde. Auf „Nicht geladen“ gestellt (oder ausgeblendet), bleibt sie hier, und der Abgleich warnt nicht mehr wegen ihr.',
    listLockedBackups:
      'Backups und Exporte von diesem Gerät behalten sie mit dem bisherigen Schlüssel versiegelt: Den brauchst du, um sie zu öffnen, der neue öffnet sie nicht.',
    listLockedMadePrivate:
      'Gesperrt: Diese Liste wurde auf einem anderen Gerät privat gemacht, und ihr Schlüssel ist nicht auf diesem Gerät. Die Einträge der Liste bleiben hier, aber es wird nichts abgeglichen. Gib unten unter „Einer privaten Liste beitreten“ ihren Schlüssel ein. Ein Schlüssel wird nur in einem Speicherort gefunden, der die private Liste enthält. Richte diesen also auch hier ein. Ohne Schlüssel kannst du die Fenster einer Liste, die hier aktiv ist, trotzdem in eine andere aktive Liste kopieren (Rechtsklick auf ihren Kopf, dann „Alle Fenster kopieren nach ›“; ihr Archiv bleibt zurück). Eine nur gelesene Liste bleibt so angezeigt, wie sie hier zuletzt abgeglichen wurde, und „In meine Liste übernehmen“ an einem ihrer Fenster kopiert dieses Fenster. Brauchst du die Liste auf diesem Gerät nicht, stell sie auf „Nicht geladen“ (oder blende sie aus). Sie bleibt hier, wie sie ist, und der Abgleich warnt nicht mehr wegen ihr.',
    listLockedMadePrivateBackups:
      'Backups und Exporte von diesem Gerät enthalten sie lesbar ohne ihren Schlüssel, so wie sie hier ist, denn hier war sie öffentlich. Sobald ihr Schlüssel hier eingegeben ist, nimmt sie ein Entfernen aus älteren Backups, um das ein anderes Gerät gebeten hat („Privat machen und aus älteren Backups entfernen“), auch aus den Backups dieses Geräts.',
    listWithoutKey:
      'Der Schlüssel dieser Liste ist nicht auf diesem Gerät, deshalb lassen Backups und Exporte von hier die Liste aus (nie unverschlüsselt). Gib ihren Schlüssel unten unter „Einer privaten Liste beitreten“ ein.',
    listLeaveConfirm: (name: string) =>
      `„${name}“ auf diesem Gerät verlassen? Die Liste verschwindet hier samt Schlüssel, und deine anderen Geräte, die sie haben, behalten sie. Zurück kommt sie nur mit neuer Einladung oder dem Schlüssel. Hat kein anderes Gerät die Liste und ist der Schlüssel nicht notiert, ist sie verloren.`,
    listLeft: (name: string) => `Du hast „${name}“ auf diesem Gerät verlassen.`,
    listLeaveKept: (name: string) => `„${name}“ bleibt auf diesem Gerät.`,
    leaveSavedTitle: 'Ist die Kopie gespeichert?',
    leaveSavedText: (name: string) =>
      `Prüf, ob die Datei in deinem Download-Ordner liegt oder dort, wo du sie gespeichert hast. Verlass „${name}“ erst dann. Ohne die Datei, ihren Schlüssel oder ein anderes Gerät, das sie hat, kommt die Liste nicht zurück.`,
    leaveSavedAction: 'Datei gespeichert, jetzt verlassen',
    listUnhide: 'Wieder einblenden',
    listsHidden: (count: number) => `Auf diesem Gerät ausgeblendet (${count})`,
    listCopyKey: 'Kopieren',
    listKeyWriteDown:
      'Schreib dir diesen Schlüssel auf und bewahre ihn sicher auf. Ohne ihn ist die Liste verloren, sobald kein Gerät sie mehr hat.',
    listPrivateConfirm: (name: string) =>
      `„${name}“ privat machen? Sie bekommt einen eigenen Schlüssel. Auf deinen anderen Geräten ist sie gesperrt, bis du dort den Schlüssel eingibst.\n\n„Privat machen“: Ältere Backups (hier und in den Speicherorten) enthalten sie noch so, wie sie bisher war.\n\n„Privat machen und aus älteren Backups entfernen“: Das Entfernen lässt sich nicht rückgängig machen. Die Liste wird zusätzlich aus den automatischen Backups dieses Geräts (auch denen vor dem Löschen) und aus den täglichen Backups dieses Geräts in den Speicherorten entfernt. Der Rest jedes Backups bleibt. Ein Speicherort, der gerade nicht erreichbar oder ausgeschaltet ist, wird bereinigt, sobald ein Abgleich ihn wieder erreicht. Deine anderen Geräte mit dieser Liste tun dasselbe mit ihren eigenen Backups bei ihrem nächsten Abgleich. Ein Gerät ohne ihren Schlüssel tut es erst, wenn dort ihr Schlüssel eingegeben ist, und Geräte mit einem älteren Tab-Bat behalten sie in ihren Backups, bis diese ersetzt werden. Backup-Dateien in deinem Download-Ordner und die eigenen Backups eines Tab-Bat-Servers von seiner Datenbank bleiben, wie sie sind.`,
    listMakePrivateClean: 'Privat machen und aus älteren Backups entfernen',
    listCleaning: (name: string) =>
      `„${name}“ wird aus den älteren Backups dieses Geräts entfernt …`,
    listCleanBrowser: 'die automatischen Backups im Browser',
    listCleanLocations: 'die Speicherorte',
    listCleanWaiting: (places: string[]) =>
      `Entfernen aus älteren Backups: wartet auf ${places.join(', ')}.`,
    listCleanWaitingGone: (count: number, places: string[]) =>
      `${count === 1 ? 'Eine hier gelöschte oder verlassene Liste wird' : `${count} hier gelöschte oder verlassene Listen werden`} noch aus älteren Backups entfernt: wartet auf ${places.join(', ')}.`,
    listCleaned: (name: string, changed: number, failed: number, notReached: string[]) =>
      [
        changed === 0
          ? notReached.length > 0
            ? `Keines der bisher geprüften Backups enthielt „${name}“.`
            : `Kein älteres Backup dieses Geräts enthielt „${name}“ mehr.`
          : changed === 1
            ? `„${name}“ aus einem älteren Backup entfernt.`
            : `„${name}“ aus ${changed} älteren Backups entfernt.`,
        failed === 1
          ? 'Ein Backup ließ sich nicht ändern und enthält sie noch.'
          : failed > 1
            ? `${failed} Backups ließen sich nicht ändern und enthalten sie noch.`
            : '',
        notReached.length > 0
          ? `Wartet noch auf: ${notReached.join(', ')}. Jeder wird bereinigt, sobald ein Abgleich ihn erreicht. Mit Verschlüsselung geht das nur, solange der Schlüssel der Speicherorte auf diesem Gerät ist, und ein ausgeschalteter wird erst bereinigt, wenn er wieder eingeschaltet ist.`
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    listNewKeyConfirm: (name: string) =>
      `„${name}“ einen neuen Schlüssel geben? Auf Geräten ohne den neuen Schlüssel ist sie gesperrt. Die Kopie dort bleibt, aber nichts Neues kommt mehr an. Ältere Backups enthalten sie noch mit dem alten Schlüssel, und dieses Gerät vergisst ihn. Um sie später zu öffnen, schreib ihn vorher auf („Schlüssel zeigen“).`,
    listPublicConfirm: (name: string, openPrivately: boolean) =>
      `„${name}“ wieder öffentlich machen? Dann sieht sie jedes Gerät mit Zugang zu deinem Speicherort.${openPrivately ? ' Die offenen privaten Fenster der Liste werden geschlossen und bleiben in ihr gespeichert.' : ''}`,
    listEnterKey: 'Einer privaten Liste beitreten: Einladungscode oder Schlüssel',
    listEnterKeyHint:
      'Mit einem Einladungscode (TBL-…) bestätigt ein Gerät, das die Liste hat. Mit dem Schlüssel (TBK-…) geht es sofort. Die Liste erscheint nach dem nächsten Abgleich als „Nicht geladen“. Stell sie oben auf „Nur lesen“ oder „Aktiv“.',
    listEnterKeyButton: 'Beitreten',
    listInviteHint:
      'Einladungscode: Gib ihn auf dem anderen Gerät unter „Einer privaten Liste beitreten“ ein und bestätige dann auf beiden Geräten. Er enthält nicht den Schlüssel.',
    listJoinWaiting: 'Warte auf Antwort eines Geräts, das die Liste hat …',
    listJoinOwnCode: (from: string) => `Mit ${from} vergleichen:`,
    listJoinConfirmHint:
      'Bestätige hier und dort nur, wenn das andere Gerät genau diesen Vergleichscode zeigt.',
    listJoinConfirm: 'Vergleichscode gleich: bestätigen',
    listJoinConfirmed: 'Hier bestätigt. Bestätige jetzt auch auf dem anderen Gerät …',
    listJoinCancel: 'Abbrechen',
    listJoinAsks: (device: string, list: string) => `${device} möchte „${list}“ beitreten.`,
    listJoinCompare: 'Zeigt das andere Gerät denselben Vergleichscode?',
    listJoinCheck: 'Vergleichscode zeigen',
    listJoinWaitCode: 'Warte, bis das andere Gerät seinen Vergleichscode zeigt …',
    listJoinApprove: 'Gleicher Vergleichscode: Schlüssel übergeben',
    listJoinReject: 'Ablehnen',
    listKeyEntered: 'Schlüssel gespeichert. Die Liste erscheint mit dem nächsten Abgleich.',
    listMore: 'Mehr …',
    listMoveUp: 'Nach oben',
    listStatusSearch: 'Wie jede Liste auf diesem Gerät geladen ist',
    listStatusLabel: (name: string) => `Wie „${name}“ auf diesem Gerät geladen ist`,
    listRenameAction: 'Umbenennen',
    listArchiveLegend: 'Archiv: wie viele geschlossene Fenster diese Liste behält',
    listArchiveConfirmTitle: (name: string) => `Archiv von „${name}“ verkleinern?`,
    listArchiveConfirmAction: 'Älteste Fenster löschen',
    listLeaveTitle: (name: string) => `„${name}“ verlassen?`,
    listLeaveAction: 'Liste verlassen',
    leaveCopyLegend: 'Eine Kopie mitnehmen',
    leaveCopyPassphrase: 'Als Datei, mit einer Passphrase versiegelt (empfohlen)',
    leaveCopyPassphraseHint:
      'Für einen späteren Import brauchst du nur diese Passphrase, nicht den Schlüssel der Liste. Tab-Bat merkt sich die Passphrase nicht. Ohne sie lässt sich die Datei nicht öffnen.',
    leavePassphrase: 'Passphrase',
    leavePassphraseAgain: 'Passphrase wiederholen',
    leavePassphraseMismatch: 'Die beiden stimmen nicht überein.',
    leavePassphraseMin: (min: number) => `Mindestens ${min} Zeichen.`,
    leaveCopyPlain: 'Als Datei, unverschlüsselt',
    leaveCopyPlainWarning:
      'Nicht empfohlen: Die Einträge dieser privaten Liste liegen dann im Klartext auf der Platte, lesbar für jeden, der an die Datei kommt.',
    leaveCopyNone: 'Keine Kopie',
    leaveKeyHint:
      'Die automatischen Backups dieser Liste lassen sich nur mit ihrem Schlüssel öffnen.',
    leaveKeyCopy: 'Kopieren',
    leaveKeyCopied: 'Kopiert',
    listDeleteTitle: (name: string) => `„${name}“ löschen?`,
    listDeleteAction: 'Liste löschen',
    confirmClearTitle: 'Alle Fenster und Tabs löschen?',
    confirmClearAction: 'Alles löschen',
    listRenamePrompt: 'Neuer Name der Liste:',
    listDelete: 'Löschen …',
    listDeleteConfirm: (name: string) =>
      `Die Liste „${name}“ mit allen Einträgen löschen? Vorher wird ein Backup angelegt. Die offenen Fenster der Liste bleiben offen und kommen in eine andere Liste.`,
    listDeletePrivateConfirm: (name: string) =>
      `Die private Liste „${name}“ mit allen Einträgen löschen, auf allen Geräten? Vorher wird ein Backup angelegt (versiegelt).`,
    listDeleteNotHereConfirm: (name: string) =>
      `Die Liste „${name}“ mit allen Einträgen löschen, auf allen Geräten? Backups dieses Geräts enthalten keinen ihrer Einträge, deshalb behält auch das Backup, das vorher angelegt wird, keinen davon.`,
    listDeletePrivateNotHereConfirm: (name: string) =>
      `Die private Liste „${name}“ mit allen Einträgen löschen, auf allen Geräten? Backups dieses Geräts enthalten keinen ihrer Einträge, deshalb behält auch das Backup, das vorher angelegt wird, keinen davon.`,
    listNothingHere: (locations: boolean) =>
      `Backups und Exporte dieses Geräts enthalten keinen der Einträge dieser Liste.${locations ? ' Deine Speicherorte enthalten sie.' : ''} Damit sie in die Backups dieses Geräts kommen, stell die Liste auf „Aktiv“.`,
    listLeaveDamaged:
      'Was dieses Gerät von dieser Liste hat, lässt sich nicht lesen, deshalb kann von hier keine Kopie mitgenommen werden. Um die Liste zu behalten, brich ab und nimm stattdessen „Auf diesem Gerät ausblenden“.',
    listLeaveNothingHere:
      'Dieses Gerät hat keinen Eintrag dieser Liste, deshalb wäre eine Kopie von hier leer. Um ihre Einträge mitzunehmen, stell die Liste zuerst auf „Aktiv“. Um die Liste auf diesem Gerät zu behalten, nur nicht sichtbar, nimm stattdessen „Auf diesem Gerät ausblenden“.',
    listDeleteMoveFirst:
      'Um ihre Fenster zu behalten, verschiebe sie vorher: Rechtsklick auf den Kopf der Liste im Baum, „Alle Fenster verschieben nach ›“.',
    listDeleted: (name: string) => `„${name}“ ist gelöscht.`,
    listOneActive: 'Mindestens eine Liste bleibt aktiv.',
    listOpenQuestion: (name: string, count: number) =>
      `${count === 1 ? 'Ein Fenster' : `${count} Fenster`} von „${name}“ ${count === 1 ? 'ist' : 'sind'} noch offen. Was soll damit passieren?`,
    listCloseOpen: 'Schließen (bleiben in der Liste gespeichert)',
    listKeepOpen: (name: string) => `Offen lassen und in „${name}“ verschieben`,
    listNew: 'Neue Liste',
    listNewPlaceholder: 'Arbeit, Zuhause …',
    listTakeOpen: 'Die offenen Fenster hineinnehmen',
    listCreate: 'Liste anlegen',
    listCreated: (name: string) => `„${name}“ ist angelegt.`,
    serverUrl: 'Adresse des Servers',
    serverToken: 'Zugangs-Token des Servers',
    serverTokenHint: 'Beim Start des Servers festgelegt (TAB_BAT_TOKEN).',
    serverLiveRefused:
      'Live-Updates funktionieren gerade nicht. Der Abgleich läuft weiter alle paar Minuten. Prüfe, ob der Server mindestens Version 0.43 hat und ob ein Proxy davor WebSocket-Verbindungen durchlässt.',
    deviceRemoveTitle: (name: string) => `${name} entfernen?`,
    deviceRemoveAction: 'Gerät entfernen',
    resetAction: 'Zurücksetzen',
    syncChangeKeyTitle: 'Neuer Schlüssel für alle Geräte?',
    syncChangeKeyAction: 'Neuen Schlüssel erstellen',
    insecureTitle: 'Ohne Verschlüsselung verbinden?',
    insecureAction: 'Trotzdem verbinden',
    insecureConfirm:
      'Diese Adresse ist nicht verschlüsselt (http://). Passwort oder Token gehen im Klartext über das Netz, ohne Schlüssel auch deine Tabs. ',
    insecureHint:
      'Nicht verschlüsselt: Passwort oder Token gehen im Klartext über das Netz. Nimm https://, wenn es geht.',
    serverOlder: 'Der Server ist älter als dieses Tab-Bat. Ein Update des Servers wird empfohlen.',
    serverConnected: 'Mit dem Server verbunden.',
    serverFailed: (reason: string) => `Der Server antwortet nicht wie erwartet: ${reason}`,
    serverKeyLabel: 'Schlüssel',
    serverKeyText: 'Der Schlüssel, für deine anderen Geräte:',
    deviceThisOne: 'dieses Gerät',
    listUsedBy: (devices: string) => `Aktiv auf: ${devices}`,
    listUsedByNoneSeen: 'Kein von hier sichtbares Gerät hat sie aktiv',
    listChanged: (ago: string, device: string) => `Geändert ${ago} auf ${device}`,
    listChangedElsewhere: 'einem anderen Gerät',
    listDeleteInUse: (usage: string) => `Sie wird vielleicht noch genutzt: ${usage}.`,
    listDeleteEverywhere: 'Auf allen Geräten löschen',
    listDeleteAsked: (name: string) =>
      `„${name}“ auch hier löschen? Sie wurde auf einem anderen Gerät gelöscht. Vorher wird ein Backup angelegt.`,
    listPrivateWindowsGo: (openPrivately: boolean): string =>
      openPrivately
        ? 'Die offenen privaten Fenster der Liste bleiben offen unter „Private Fenster“ und werden nirgends gespeichert. Andere offene Fenster der Liste werden geschlossen.'
        : 'Die offenen Fenster der Liste werden geschlossen.',
    listDeletedThere: (name: string, device: string, ago: string) =>
      `„${name}“ wurde auf ${device} gelöscht (${ago}), du nutzt sie aber hier. Behältst du sie, kommt sie auf allen Geräten zurück. Oder du löschst sie auch hier.`,
    listKeepDeleted: 'Behalten (für alle Geräte)',
    listDeleteHereToo: 'Auch hier löschen',
    listKeptDeleted: (name: string) => `„${name}“ bleibt und kommt auf den anderen Geräten zurück.`,
    devicePlaces: (names: string) => `über ${names}`,
    deviceSeen: (time: string) => `zuletzt gesehen ${time}`,
    deviceRemove: 'Entfernen …',
    followHint:
      'Ein Fenster, das auf mehreren deiner Geräte offen ist, zieht mit: Tabs, die anderswo aufgehen, zugehen, verschoben werden oder eine andere Adresse bekommen, tun das hier auch.',
    followActiveTab: 'Auch zum Tab wechseln, der auf dem anderen Gerät aktiv ist',
    followActiveTabHint: 'Schalte es auf jedem Gerät ein, das mitmachen soll.',
    resetSettings: 'Einstellungen zurücksetzen',
    resetIntro:
      'Setzt die gewählten Bereiche auf den Stand zurück, mit dem Tab-Bat startet. Die Listen, die Speicherorte (Zugang und Schlüssel), die Fensterpositionen sowie Name und Farbe dieses Profils und ob sie sich zeigen bleiben.',
    resetAll: 'Alle wählen',
    resetChosen: 'Ausgewählte zurücksetzen …',
    resetConfirm: (sections: string) => `Auf die Standardwerte zurücksetzen: ${sections}?`,
    resetDone: 'Auf die Standardwerte zurückgesetzt.',
    resetSection: 'Auf die Standardwerte zurücksetzen …',
    resetSectionTitle: (section: string) => `„${section}“ auf die Standardwerte zurücksetzen?`,
    resetSectionText: (lines: string[]) =>
      `${lines.length === 1 ? 'Diese Einstellung geht zurück' : 'Diese Einstellungen gehen zurück'}:\n${lines.join('\n')}`,
    resetSectionLine: (name: string, from: string, to: string) => `${name}: ${from} → ${to}`,
    quickSortName: 'Reihenfolge der Schnellwahl',
    themeColorsName: 'Angepasste Farben',
    transferUnlock: 'Entsperren',
    transferUnlockFirst: 'Entsperre den Zugang zu den Speicherorten zuerst mit seinem Passwort.',
    transferAccessOpened: (where: string, key: 'key' | 'none' | 'missing') =>
      `Zugang zu den Speicherorten entsperrt: ${where}${key === 'key' ? ', mit Schlüssel' : key === 'none' ? ', unverschlüsselt' : ', ohne Schlüssel'}. Beim Übernehmen fragt der Browser nach dem Zugriff auf die Adressen.`,
    transferInIntro:
      'Aus einer Einstellungsdatei oder einem Einrichtungscode einer anderen Installation.',
    transferChooseFile: 'Datei wählen …',
    transferCode: 'Einrichtungscode',
    transferCheck: 'Prüfen',
    transferNoChanges: 'Die Einstellungen sind dieselben wie hier.',
    waitingTitle: 'Einstellungen von einem anderen Gerät warten auf dich',
    waitingIntro:
      'Ein anderes Gerät hat diese Einstellungen so geändert, dass sie nicht von selbst übernommen werden: Eine Nachfrage fällt weg, es wird früher oder mehr gelöscht, oder der Text von Seiten wird gespeichert. Bis du entscheidest, behält dieses Gerät seine eigenen.',
    waitingFrom: (at: string) => `geändert ${at}`,
    waitingFromDevice: (device: string, at: string) => `geändert auf ${device}, ${at}`,
    waitingTake: 'Übernehmen',
    waitingKeep: 'Meine behalten',
    waitingTakeOne: (key: string) => `${key} übernehmen`,
    waitingKeepOne: (key: string) => `Meine behalten für ${key}`,
    waitingTakeAll: 'Alle übernehmen',
    waitingKeepAll: 'Alle meine behalten',
    waitingTaken: (count: number) =>
      count === 0
        ? 'Nichts übernommen: Die Änderung wartet nicht mehr, oder die Einstellung wurde hier inzwischen geändert.'
        : count === 1
          ? 'Übernommen.'
          : `${count} Einstellungen übernommen.`,
    waitingKept: (count: number) =>
      count === 0
        ? 'Nichts behalten: Die Änderung wartet nicht mehr.'
        : count === 1
          ? 'Behalten. Dieselbe Änderung wird nicht noch einmal angeboten, eine spätere schon.'
          : `${count} Einstellungen behalten. Dieselben Änderungen werden nicht noch einmal angeboten, spätere schon.`,
    transferChanges: (count: number) =>
      count === 1 ? '1 Einstellung ändert sich:' : `${count} Einstellungen ändern sich:`,
    transferWarnings: {
      loses: 'kleiner: was darüber hinausgeht, wird gelöscht',
      'asks-less': 'fragt vorher nicht mehr nach',
      'cleans-up-sooner': 'schlägt früher vor, gespeicherte Tabs zu löschen',
      'reads-pages': 'speichert den Text der Seiten für die Suche',
    },
    transferReplacesAccess: (where: string | undefined) =>
      where
        ? `Dieses Gerät gleicht dann nicht mehr mit ${where} ab, sondern mit dem Speicherort und Schlüssel aus der Datei.`
        : 'Der Schlüssel dieses Geräts wird dann durch den aus der Datei ersetzt.',
    transferKeyStays: (places: string) =>
      `Der Schlüssel dieses Geräts wird dann durch den aus der Datei ersetzt. Hier bleiben, wie sie sind: ${places}. Ein Speicherort, der mit dem alten Schlüssel verschlüsselt ist, bekommt von diesem Gerät nichts mehr und meldet einen gewechselten Schlüssel, bis er wieder mit diesem Schlüssel verbunden wird.`,
    transferReplacesServer: (url: string) =>
      `Dieses Gerät nutzt dann nicht mehr den Tab-Bat-Server ${url}, sondern den aus der Datei.`,
    transferNeedOldKey: (places: string) =>
      `Der Schlüssel aus der Datei ersetzt den, den dieses Gerät jetzt hat. Dateien in den Speicherorten, die es dann nicht mehr nutzt, brauchen den alten Schlüssel weiter: ${places}. Hast du ihn nirgends sonst aufgehoben, brich ab und heb ihn zuerst auf („Schlüssel zeigen“).`,
    transferEncryptsStaying: (places: string) =>
      `Dieses Gerät ist auf „Keine“ eingestellt. Es verschlüsselt dann mit dem Schlüssel aus der Datei. Hier bleiben, wie sie sind, ohne Verschlüsselung: ${places}. Dieses Gerät schreibt dann verschlüsselte Dateien dorthin, die deine Geräte ohne Verschlüsselung nicht lesen können, und liest ihre Dateien dort nicht mehr. Um den Schlüssel auch dort zu nutzen, verbinde jeden in seinem Abschnitt neu (deine Geräte ohne Verschlüsselung werden dann nach dem Schlüssel gefragt). Um sie ohne Verschlüsselung zu lassen, brich ab.`,
    transferNoneMeetsServer: (url: string) =>
      `Die Datei stellt dieses Gerät auf „Keine“. Der Tab-Bat-Server ${url} bleibt hier. Ist er verschlüsselt, bekommt er von diesem Gerät nichts mehr. Der Schlüssel bleibt auf diesem Gerät. Ist der Server damit verschlüsselt, bietet sein Abschnitt an, ihn wieder zu nutzen.`,
    transferSwitchesOnServer: (url: string) =>
      `Der Tab-Bat-Server ${url} ist hier eingerichtet, aber ausgeschaltet. Beim Übernehmen wird er eingeschaltet.`,
    transferServerPlace: (url: string, on: boolean) =>
      `Tab-Bat-Server ${url}${on ? '' : ' (ausgeschaltet)'}`,
    transferHasAccess: 'Darin ist der Zugang zu den Speicherorten. Gib sein Passwort ein:',
    transferApply: 'Übernehmen',
    transferApplied: 'Übernommen.',
    transferAppliedWithAccess: 'Übernommen, samt Speicherorten. Der Abgleich startet gleich.',
    transferAppliedNoKey:
      'Übernommen. Der Schlüssel war nicht dabei: Gib ihn unter Speicherort ein oder lass dieses Gerät mit Bestätigung beitreten.',
    transferNewer: 'Das stammt von einem neueren Tab-Bat. Aktualisiere Tab-Bat hier zuerst.',
    transferWrongPassword: 'Falsches Passwort.',
    transferNotSettings:
      'Das ist keine Einstellungsdatei und kein Einrichtungscode von Tab-Bat. Wähle die Datei, die unter „Als Datei oder Einrichtungscode“ entstanden ist, oder füge den ganzen Einrichtungscode ein.',
    transferAsksAccess: (names: string[]) =>
      `Beim Übernehmen fragt der Browser nach dem Zugriff für ${names.map((name) => `„${name}“`).join(', ')}. Gibt er ihn nicht, ${names.length === 1 ? 'bleibt diese Einstellung hier, wie sie ist.' : 'bleiben diese Einstellungen hier, wie sie sind.'}`,
    transferLeftOut: (names: string[]) =>
      `Ausgelassen, weil der Browser den nötigen Zugriff nicht gegeben hat: ${names.map((name) => `„${name}“`).join(', ')}. Schalte es später in seinem Abschnitt der Einstellungen ein, dann fragt der Browser.`,
    transferAccessRefused: (names: string[]) =>
      `Nichts übernommen: Der Browser hat den Zugriff nicht gegeben. Gefragt wurde für die Speicherorte zusammen mit dem Zugriff für ${names.map((name) => `„${name}“`).join(', ')}. Übernimm noch einmal, um nur für die Speicherorte zu fragen. ${names.length === 1 ? 'Diese Einstellung bleibt dann hier, wie sie ist.' : 'Diese Einstellungen bleiben dann hier, wie sie sind.'}`,
    backUp: 'Sichern',
    everyMinutes: (minutes: number) => `alle ${minutes} Minuten`,
    hourly: 'stündlich',
    daily: 'täglich',
    everyHours: (hours: number) => `alle ${hours} Stunden`,
    keepBackupsLabel: 'Backups behalten',
    keepBackupsHint:
      'Die neuesten, dazu je eines pro Tag der letzten 14 Tage und je eines pro Woche der letzten 8 Wochen. Backups vor dem Löschen (einer Liste, von allem) bleiben einen Monat. Hat das neueste Backup weniger als halb so viele Einträge wie das größte, bleibt auch das größte.',
    shortcuts: 'Tastenkürzel',

    startOver: 'Neu anfangen',
    startOverIntro:
      'Löscht alle Fenster, Tabs, Notizen und Abschnitte aus Tab-Bat, zum Beispiel um danach neu aus Tabs Outliner zu importieren. Mit einem Speicherort verschwinden sie auch auf deinen anderen Geräten. Einstellungen und automatische Backups bleiben.',
    exportFirst: 'Vorher exportieren …',
    deleteAll: 'Alle Fenster und Tabs löschen …',
    confirmClear: (windows: number, tabs: number, shared: readonly string[]) =>
      `${windows === 1 ? 'Das Fenster' : `Alle ${windows} Fenster`} mit ${plural(tabs, 'Tab', 'Tabs')}, dazu Notizen, Abschnitte und das Archiv aus Tab-Bat löschen?\n\n` +
      (shared.length > 0
        ? `Sie verschwinden auch auf deinen anderen Geräten, in ${shared.length === 1 ? 'der Liste' : 'diesen Listen'}: ${shared.map((name) => `„${name}“`).join(', ')}.\n\n`
        : '') +
      'Offene Fenster bleiben im Browser offen und erscheinen danach als neue Einträge. ' +
      'Vorher legt Tab-Bat ein automatisches Backup an. Rückgängig im Tab-Bat-Fenster holt alles zurück.',
    deleting: 'Lösche …',
    deleted: 'Gelöscht. Rückgängig geht im Tab-Bat-Fenster (Strg+Z).',
    clearNoAnswer:
      'Der Hintergrund von Tab-Bat antwortet nicht. Sieh im Tab-Bat-Fenster nach, ob deine Fenster noch da sind. Wenn ja, versuch es gleich noch einmal.',

    labs: 'Labor',
    labsIntro:
      'Experimente, jedes nur auf diesem Gerät ein- oder ausgeschaltet. Sie können sich in einer späteren Version ändern oder wegfallen.',
    labsOnAtFirst: 'Anfangs an.',
    labsNames: {
      titlesParallel: 'Titel holen: mehrere Seiten gleichzeitig',
      titlesPrivate: 'Titel holen: in einem privaten Fenster',
      markFollowsFront: 'Tab für Tab: Die Lesemarke folgt dem aktiven Tab',
    },
    labsHints: {
      titlesParallel:
        '„Fehlende Titel holen“ und „Titel neu holen“ öffnen bis zu drei Seiten gleichzeitig, jede in einem eigenen Tab. Das geht schneller, dafür bleibt jede Seite in der Liste der zuletzt geschlossenen Tabs des Browsers. Sonst geht ein einziger Tab die Seiten nacheinander durch und hinterlässt dort einen Eintrag.',
      titlesPrivate:
        'Die Seiten für die Titel öffnen sich in einem minimierten privaten Fenster. Sie kommen nicht in die Chronik des Browsers und nicht in seine zuletzt geschlossenen Tabs. Eine Seite, die eine Anmeldung braucht, liefert dort meist keinen Titel. Alle privaten Fenster teilen sich eine Sitzung. Solange du ein eigenes privates Fenster offen hast, werden deshalb keine Titel geholt, und öffnest du eines, endet das Holen.',
      markFollowsFront:
        'In einem Fenster, das du Tab für Tab abarbeitest, bekommt der Tab, den du nach vorn holst, nach einem Moment die Lesemarke, auch einer, der neben dem gerade gelesenen aufging. Im Hintergrund geöffnete Tabs bekommen sie nicht. Ist ein angehefteter Tab, einer, der mit dem Fenster aufgeht, oder ein leerer neuer Tab aktiv, bleibt sie, wo sie war. Schließt du das Fenster, bleiben seine offenen Tabs darin gespeichert, außer leeren neuen Tabs, und beim nächsten Mal geht zuerst der Tab mit der Lesemarke auf, danach die Warteschlange. Ist nur ein Tab offen, gilt das Schließen des Fensters weiterhin als erledigt, und der nächste Tab geht auf.',
    },
    labsPrivateNotAllowed:
      'Aus: Tab-Bat ist in privaten Fenstern nicht erlaubt. Erlaube es dafür in den Details der Erweiterung im Browser.',
    labsOptions: {},
  },
});
