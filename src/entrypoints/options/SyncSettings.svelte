<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { explainError } from '@/lib/errors';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import CopyText from '@/lib/ui/CopyText.svelte';
  import { focusIfLost } from '@/lib/ui/focus';
  import { followStored } from '@/lib/ui/follow-stored';
  import { intlLocale, t } from '@/lib/i18n';
  import {
    connectedTargets,
    machineIdSetting,
    serverSetting,
    syncActive,
    syncSetting,
    syncStatusSetting,
    type ServerConfig,
    type SyncSettings,
    type SyncStatus,
    type SyncTarget,
  } from '@/lib/settings';
  import { TabBatServer } from '@/lib/shared/server-client';
  import { codeFromBytes, exportRaw, keyMatches, toBase64, type KeyCheck } from '@/lib/sync/format';
  import {
    clearSyncKey,
    keyFollowed,
    keySeen,
    loadKeptKey,
    loadKeyCheck,
    loadSyncFolder,
    loadSyncKey,
    saveKeyCheck,
    saveSyncFolder,
    saveSameKey,
    saveSyncKey,
    takeBackKey,
    type FollowPlace,
    type KeyFollow,
    type KeptKey,
  } from '@/lib/sync/keystore';
  import {
    folderAccess,
    LocalFolder,
    localFoldersSupported,
    requestFolderAccess,
  } from '@/lib/sync/local-folder';
  import { newKeyForAll } from '@/lib/sync/new-key';
  import { PLACE_UNKNOWN, syncErrorText } from '@/lib/sync/badge';
  import { browserName, defaultMachineName } from '@/lib/sync/machine-label';
  import {
    approveStorageJoin,
    cancelStorageJoin,
    confirmStorageJoin,
    findStorageJoins,
    followStorageJoin,
    offerStorageJoin,
    rejectStorageJoin,
    requestStorageJoin,
    type IncomingStorageJoin,
    type OutgoingStorageJoin,
  } from '@/lib/sync/storage-join';
  import {
    checkFromPlaces,
    connectTarget,
    encryptionOf,
    kindOf,
    mayUseKey,
    parseKeyCheck,
    plainConnectMeets,
    rekeyTargets,
    setKeyCheckAside,
    type OtherPlace,
  } from '@/lib/sync/connect';
  import { sealedThere } from '@/lib/sync/place-sealed';
  import type { SyncStore } from '@/lib/sync/store';
  import { WebDav } from '@/lib/sync/webdav';
  import { insecureUrl } from '@/lib/sync/insecure';
  import { accessOriginOf, sendingAccess } from '@/lib/permissions';
  import { isFirefox } from '@/lib/platform';
  import Section from './Section.svelte';
  import { ago, when } from './time';
  import ServerSettings from './ServerSettings.svelte';
  import ListsArriveHint from './parts/ListsArriveHint.svelte';
  import { forgetName, onForgotten, sendForget } from './forget-place';
  import { knownPlaces } from '@/lib/sync/forget';

  import DefaultChoice from './marks/DefaultChoice.svelte';
  import {
    syncAnnouncement,
    syncState,
    syncStateLine,
    syncStateShort,
    type StateOf,
    type SyncState,
  } from '@/lib/sync/sync-state';
  import { follow } from './follow';

  let {
    level = 2,
    mark,
  }: {
    level?: 2 | 3;
    /** A mark after the heading, where the page shows marks. */
    mark?: Snippet;
  } = $props();

  /**
   * Sync: where the tree goes (WebDAV or a local folder), how this computer is
   * called, and whether the files are encrypted. Connecting asks the browser for access and
   * sets up or checks the key. Below, the other computers in the target: take
   * their windows over, take over the place of one after a reinstall, or remove old ones.
   */
  let settings = $state<SyncSettings>(syncSetting.fallback);
  /** The settings as last read from the storage: what the fields showed before editing. */
  let stored = $state.raw<SyncSettings>(syncSetting.fallback);
  let status = $state<SyncStatus>({});
  void syncSetting.getValue().then((value) => {
    settings = followStored($state.snapshot(settings), stored, value);
    stored = value;
  });
  // Changed elsewhere (taking settings over, another page): the fields follow, except one
  // being edited; the key and the folder may have changed with it.
  follow(syncSetting, (value) => {
    settings = followStored($state.snapshot(settings), stored, value);
    stored = value;
    loadKeyState();
  });
  /** Whether the status was read once: the first read is not news for the live region. */
  let statusRead = $state(false);
  /** Ticks now and then: a round marked as running is not believed for ever. */
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });
  void syncStatusSetting.getValue().then((value) => {
    status = value;
    statusRead = true;
  });
  follow(syncStatusSetting, (value) => {
    status = value;
    statusRead = true;
    now = Date.now();
  });

  /** What an empty name stands for: the operating system. */
  let defaultName = $state('');
  void browser.runtime
    .getPlatformInfo()
    .then((info) => (defaultName = defaultMachineName(info.os, '')))
    // ignore: unknown system: the default name stays empty.
    .catch(() => undefined);

  let hasKey = $state(false);
  /** How the key on this computer was made: a recovery code or a passphrase. */
  let storedKind = $state<KeyCheck['kind'] | undefined>();
  /** The fields for a key are shown although one is set up: it did not fit, or asked for. */
  let keyEntry = $state(false);
  /** Whether to ask for a key: none here yet, another kind chosen, or it did not fit. */
  const askKey = $derived(
    settings.encryption !== 'none' &&
      (!hasKey ||
        keyEntry ||
        Object.values(status.errors ?? {}).includes('key-changed') ||
        (storedKind !== undefined && storedKind !== kindOf(settings.encryption))),
  );
  let folderName = $state<string | undefined>();
  /** The key check of a key nobody has seen that the settings followed from here: once each. */
  let healed: string | undefined;
  /** The key and the chosen folder of this device, read again when the settings change. */
  function loadKeyState() {
    void loadKeptKey().then(async (kept) => {
      hasKey = kept.key !== undefined;
      storedKind = parseKeyCheck(kept.check)?.kind;
      // Made here, and the settings were closed (or a step failed) before it was shown.
      const raw = kept.unseen && !busy && kept.key ? await exportRaw(kept.key) : undefined;
      unseenCode = raw ? codeFromBytes(raw) : undefined;
      // Stopped right after the key was kept: the settings follow it, and the background then
      // writes everything with it.
      // Once for a key: that change of the settings leads back here.
      if (!raw || healed === kept.check) return;
      healed = kept.check;
      const now = await syncSetting.getValue();
      if (now.encryption === 'none') return;
      settings.encryption = 'key';
      await syncSetting.setValue({ ...now, encryption: 'key', keyChangedAt: Date.now() });
    });
    void loadSyncFolder().then((handle) => (folderName = handle?.name));
  }

  /** Entered by the user: a recovery code or a passphrase (twice for a new one). */
  let code = $state('');
  let passphrase = $state('');
  let passphraseAgain = $state('');
  /** A key to copy: new, made for an empty place, or asked for with "Show key". */
  let newCode = $state<string | undefined>();
  /** What the key is shown with. */
  let newCodeText = $state('');
  /** A key made here before that nobody has seen yet: shown until it is noted. */
  let unseenCode = $state<string | undefined>();
  let busy = $state(false);
  loadKeyState();
  /** `setUp`: a storage location was set up; the hint on lists from other devices follows. */
  let message = $state<{ text: string; error?: boolean; setUp?: boolean } | undefined>();
  /** Which box the message shows in: the place it is about, or the key (0.37.3). */
  let messagePlace = $state<SyncTarget | 'key'>('key');

  const folder = () => settings.folder.replace(/^\/+|\/+$/g, '') || 'Tab-Bat';

  /** The Tab-Bat server as set up: a place the key follows too, while it is on. */
  let server = $state<ServerConfig['server']>();
  void serverSetting.getValue().then((value) => (server = value.server));
  follow(serverSetting, (value) => (server = value.server));

  /** The other places, to follow a key taken for one of them (kept with that key). */
  const followRule = (except: SyncTarget | 'server'): KeyFollow =>
    Object.fromEntries(otherPlaces(except).map(({ target }) => [target, 'rule']));
  /**
   * The other places set up before, the server too, opened when needed; a server that is
   * switched off only with `off`: nothing is written there.
   */
  const otherPlaces = (
    except?: SyncTarget | 'server',
    off = false,
  ): OtherPlace<SyncTarget | 'server'>[] => {
    const places: OtherPlace<SyncTarget | 'server'>[] = connectedTargets(settings)
      .filter((other) => other !== except)
      .map((other) => ({ target: other, store: () => storeOf(other) }));
    if (server && (off || server.enabled !== false) && except !== 'server') {
      const { url, token } = server;
      // Its files lie at its root. First: a new key for all stops there before any other
      // place has it, if the server cannot be reached.
      places.unshift({
        target: 'server',
        folder: '',
        store: async () => new TabBatServer(url, token),
      });
    }
    return places;
  };

  /** The folder just picked behind a store: kept as the local folder once it is connected. */
  const picked = new WeakMap<SyncStore, FileSystemDirectoryHandle>();

  /** Which key connecting uses: this device's, a new one, or the one typed. */
  type KeyUse = 'own' | 'new' | 'typed';

  /**
   * Another key for this device: asked first while its storage locations use the one it has,
   * as other devices' files there open only with that one. `store`: where `at` is connected
   * now, if it is not the place it was (another folder, another address).
   */
  async function mayReplaceKey(at: SyncTarget | 'server', store?: SyncStore): Promise<boolean> {
    const targets = await usersOfKey(at, store);
    if (targets.length === 0) return true;
    return confirmAction({
      title: t.options.replaceKeyTitle,
      text: [
        t.options.replaceKeyText(targets.map(namedPlace).join(', ')),
        // Not looked at while it is off: it does not change to the other key.
        ...(targets.includes('server') && server?.enabled === false
          ? [t.options.replaceKeyOff]
          : []),
      ].join(' '),
      action: t.options.replaceKeyAction,
      danger: true,
    });
  }

  /** A storage location by its address or folder, and whether it is switched off. */
  function namedPlace(target: SyncTarget | 'server'): string {
    const known = { webdavUrl: stored.url, folderName, serverUrl: server?.url };
    const name = forgetName(target, known);
    return target === 'server' && server?.enabled === false ? t.options.placeOff(name) : name;
  }

  /**
   * The storage locations besides `at` that use the key here, a switched-off server too, and
   * where `at` was until now. A device set to "None" may have kept a key (settings taken
   * over): there only those count whose key check fits it, or cannot be read.
   */
  async function usersOfKey(
    at: SyncTarget | 'server',
    store?: SyncStore,
  ): Promise<(SyncTarget | 'server')[]> {
    const places = otherPlaces(at, true);
    if (at !== 'server' && connectedTargets(stored).includes(at) && (await leaves(at, store))) {
      places.push({ target: at, store: () => storeOf(at, stored) });
    }
    if (stored.encryption !== 'none') return places.map(({ target }) => target);
    const key = await loadSyncKey();
    if (!key) return [];
    const users = await Promise.all(places.map((place) => mayUseKey(key, place, folder())));
    return places.filter((_, index) => users[index]).map(({ target }) => target);
  }

  /** Whether connecting there leaves the folder or address used before. */
  async function leaves(at: SyncTarget, store: SyncStore | undefined): Promise<boolean> {
    if (at === 'webdav') return settings.url !== stored.url;
    const handle = store && picked.get(store);
    const before = await loadSyncFolder();
    return handle !== undefined && before !== undefined && !(await before.isSameEntry(handle));
  }

  /** A key as kept here: with the check that belongs to it, and how to take it back. */
  interface KeptNow {
    checkText: string;
    /** Storage locations that still wait for this very key: no rule decides about them. */
    pending: FollowPlace[];
    takeBack: () => Promise<void>;
  }

  /**
   * The one way a key is kept on this device, however it came. The key here once more (typed
   * again, or read from it) changes nothing that belongs to it: its check, what is still to
   * be done for it. Undefined when the user keeps the key there is (`asked`: asked before).
   */
  async function keepKey(
    key: CryptoKey,
    checkText: string,
    at: SyncTarget | 'server',
    { made = false, asked = false, store }: { made?: boolean; asked?: boolean; store?: SyncStore },
  ): Promise<KeptNow | undefined> {
    const same = await saveSameKey(key);
    if (same) {
      const { follow: open, check } = same;
      const pending = (Object.keys(open) as FollowPlace[]).filter((each) => open[each] !== 'rule');
      return { checkText: check, pending, takeBack: () => Promise.resolve() };
    }
    const before: KeptKey = await loadKeptKey();
    if (before.key && !asked && !(await mayReplaceKey(at, store))) return undefined;
    await saveSyncKey(key, checkText, { follow: followRule(at), unseen: made });
    // With other storage locations it is not useless: they follow it.
    const alone = otherPlaces(at).length === 0;
    const takeBack = () => (alone ? takeBackKey(checkText, before) : Promise.resolve());
    return { checkText, pending: [], takeBack };
  }

  /**
   * Sets up a target with the one key of this computer (0.28.1); what counts is decided in
   * `connectTarget` (lib/sync/connect.ts). Here the key is kept and the page updated. `done`:
   * what to say once it is connected; `takeUnknown`: the user chose to go on where encrypted
   * files lack their key check. `use`: which key; left out, the one typed where another was
   * asked for, else this device's, if it has one. Nothing typed never costs the key here.
   */
  async function connectTo(
    store: SyncStore,
    target: SyncTarget,
    {
      done = t.options.syncConnected,
      takeUnknown = false,
      use,
    }: { done?: string; takeUnknown?: boolean; use?: KeyUse | undefined } = {},
  ): Promise<boolean> {
    const plainWanted = settings.encryption === 'none';
    const keyHere = plainWanted ? await loadSyncKey() : undefined;
    // Going on there without encryption was asked before, the key here with it.
    if (keyHere && !takeUnknown) {
      // "None" chosen while a key is here. The place is looked at first (only read): the key
      // goes only where connecting really goes without encryption, and that is asked first,
      // as the other devices and the files in the storage locations still need it.
      const meets = await plainConnectMeets(store, folder(), await machineIdSetting.getValue());
      const kindHere = parseKeyCheck(await loadKeyCheck())?.kind;
      if (meets === 'plain') {
        if (!(await mayDropKey())) return false;
      } else if (typeof meets === 'object' && (await keyMatches(keyHere, meets))) {
        // Encrypted there with the key here: "None" cannot be used there, and the key need
        // not be typed again. Connected with it, of the kind the place uses; nothing removed.
        settings.encryption = encryptionOf(meets.kind);
        keyEntry = false;
        done = t.options.placeEncryptedKeyKept;
      } else if (
        meets === 'unknown' &&
        kindHere &&
        (await sealedThere(store, folder(), keyHere)) === 'fits'
      ) {
        // The same where its key check is missing: the key here opens what is there.
        settings.encryption = encryptionOf(kindHere);
        keyEntry = false;
        done = t.options.placeEncryptedKeyKept;
      }
    }
    const typed = settings.encryption === 'key' ? code.trim() : passphrase;
    const keyUse = use ?? (keyEntry && typed ? 'typed' : 'own');
    const ownKey =
      settings.encryption !== 'none' && keyUse === 'own' ? await loadSyncKey() : undefined;
    let storedCheck: string | undefined;
    if (ownKey) {
      storedCheck = await loadKeyCheck();
      if (!storedCheck) {
        // Set up before 0.28.1, the key check was not kept on this computer.
        const here = { target, store: () => Promise.resolve(store) };
        storedCheck = await checkFromPlaces(ownKey, [...otherPlaces(target), here], folder());
        if (storedCheck) await saveKeyCheck(storedCheck);
      }
    }
    let kept: KeptNow | undefined;
    const result = await connectTarget(store, {
      folder: folder(),
      encryption: settings.encryption,
      machineId: await machineIdSetting.getValue(),
      ...(ownKey ? { stored: ownKey } : {}),
      storedCheck,
      entered: { code, passphrase, passphraseAgain },
      // A passphrase was typed by the user, so only a generated key is still to be shown.
      keep: async (key, checkText, made) => {
        kept = await keepKey(key, checkText, target, {
          made: made && settings.encryption === 'key',
          store,
        });
        return kept !== undefined;
      },
      takeBack: async () => kept?.takeBack(),
      takeUnknown,
    });
    // The user keeps the key there is: all stays as it was, also what was asked for there.
    if (result.status === 'declined') return false;
    unknownAt = undefined;
    if (result.status === 'unknown') {
      // Encrypted files without what says which key: nothing written there, nothing kept here.
      message = { text: result.error, error: true };
      unknownAt = { store, target };
      joinable = undefined;
      // What was typed did not open it: the key here counts again.
      keyEntry = false;
      // "None": the way to use it without encryption is offered at the place.
      plainAsked = plainWanted ? target : undefined;
      return false;
    }
    if (result.status === 'unreadable' || result.status === 'incomplete') {
      // Not known which key it needs, or how the one here was made: nothing written there.
      message = { text: result.error, error: true };
      keyIncomplete = result.status === 'incomplete';
      return false;
    }
    if (result.status === 'needs-key') {
      if (result.error) message = { text: result.error, error: true };
      // "None" and no key here: the way back to no encryption is offered at the place.
      plainAsked = plainWanted && (await loadSyncKey()) === undefined ? target : undefined;
      keyEntry = true;
      // The place decides how its key is made: the field asks for that kind.
      if (result.placeKind) settings.encryption = encryptionOf(result.placeKind);
      // Instead of typing the key: another computer can confirm this one.
      if (result.placeCheck) joinable = { store, target, checkText: result.placeCheck };
      return false;
    }
    if (result.status === 'plain') {
      await finishConnecting(store, target, undefined, done);
      return true;
    }
    if (result.made && !result.newCode) done = t.options.placeEmptyPassphrase;
    try {
      await finishConnecting(store, target, { ...result, pending: kept?.pending }, done);
    } finally {
      // Also when something after it failed: the key is kept here, and the storage location
      // has its key check already.
      if (result.newCode) {
        await showMade(
          result.newCode,
          result.made ? t.options.placeEmptyMade : t.options.syncNewCode,
        );
      }
    }
    return true;
  }

  /** Shows a key made here, and notes that it was: until then the next start shows it. */
  async function showMade(made: string, text: string) {
    newCode = made;
    newCodeText = text;
    await tick();
    await keySeen();
  }

  /**
   * The one end of connecting, whichever way the key came (typed, made here, here already, or
   * from another device after comparing the code): the key is kept here already, the other
   * places follow it (`followKeyHere`), then the target counts as set up, last and switched
   * on, and the first round starts. Says `done`, and which places keep another key.
   * `key` undefined: without encryption; the key here goes last, once nothing uses it.
   */
  async function finishConnecting(
    store: SyncStore,
    target: SyncTarget,
    taken: TakenKey | undefined,
    done: string,
  ): Promise<void> {
    const elsewhere = taken ? await followKeyHere(taken, target) : undefined;
    if (plainAsked === target) plainAsked = undefined;
    // The targets set up before, then this one (before 0.28.1 there was only `target`).
    settings.connected = [...new Set([...connectedTargets(settings), target])];
    settings.target = target;
    // Connecting switches the place on (0.37.2).
    if (target === 'webdav') settings.webdav = true;
    else settings.local = true;
    // Until now the folder before is the one in use, also when connecting stopped or failed.
    // With a key the folder comes first, without one the settings: stopped in between, a round
    // then meets "None" or the old key at an encrypted folder, which it leaves alone, and never
    // writes sealed files into a folder without a key check.
    const takeFolder = async () => {
      const handle = picked.get(store);
      if (target !== 'local' || !handle) return;
      await saveSyncFolder(handle);
      folderName = handle.name;
    };
    if (taken) await takeFolder();
    await syncSetting.setValue($state.snapshot(settings));
    if (!taken) await takeFolder();
    if (!taken) {
      await clearSyncKey();
      hasKey = false;
      storedKind = undefined;
    }
    // Also when nothing in the settings changed (the same place, a key typed again): the
    // round's result replaces the old message.
    syncNow();
    messagePlace = target;
    message = elsewhere
      ? { text: `${done} ${elsewhere}`, error: true }
      : { text: done, setUp: true };
  }

  /** A key kept here, for the places that follow it. */
  interface TakenKey {
    key: CryptoKey;
    checkText: string | undefined;
    changed: boolean;
    /** Places that still wait for this very key (`KeptNow`): left to the round. */
    pending?: FollowPlace[] | undefined;
  }

  /**
   * A key that fits a place is kept on this device; if it differs from the one before
   * (`changed`), the other places follow (`rekeyTargets`): one with only this device's files
   * takes it, they go aside; one with other devices' files keeps its key. One not reachable
   * follows with the next round that reaches it. Returns what to say about those that keep
   * another key, if any.
   */
  async function followKeyHere(
    { key, checkText, changed, pending = [] }: TakenKey,
    from: SyncTarget | 'server',
  ): Promise<string | undefined> {
    let said: string | undefined;
    if (changed && checkText) {
      const others = otherPlaces(from).filter(({ target }) => !pending.includes(target));
      const elsewhere = await rekeyTargets(key, checkText, others, {
        folder: folder(),
        machineId: await machineIdSetting.getValue(),
        settled: (target) => keyFollowed(target, checkText),
      });
      const named = elsewhere.filter((target) => target !== 'server').map(placeName);
      said = [
        ...(named.length > 0 ? [t.options.syncOtherKeyElsewhere(named.join(', '))] : []),
        ...(elsewhere.includes('server') ? [t.options.syncOtherKeyServer] : []),
      ].join(' ');
    }
    hasKey = true;
    storedKind = parseKeyCheck(checkText)?.kind ?? kindOf(settings.encryption);
    keyEntry = false;
    keyIncomplete = false;
    code = passphrase = passphraseAgain = '';
    return said || undefined;
  }

  /**
   * The key of the Tab-Bat server, typed in its section and checked against its key check
   * (#167): this device takes it, and its encryption the kind the server uses; the other
   * places follow as when a folder's or WebDAV's key is taken. The server's key check stays
   * as it is. `show`: this device made the key, and its section shows it. `write`: puts the
   * key check there, false if another device's is there; a key made for it is then taken back
   * (`'other'`). `'declined'`: the user keeps the key this device has.
   */
  async function takeServerKey(
    key: CryptoKey,
    checkText: string,
    encryption: 'key' | 'passphrase',
    { show, write }: { show?: () => Promise<void>; write?: () => Promise<boolean> } = {},
  ): Promise<{ said?: string | undefined } | 'declined' | 'other'> {
    const kept = await keepKey(key, checkText, 'server', { made: show !== undefined });
    if (!kept) return 'declined';
    try {
      if (write && !(await write())) {
        await kept.takeBack();
        return 'other';
      }
    } finally {
      // Kept and not shown (writing failed): shown at the top of the section.
      loadKeyState();
    }
    await show?.();
    settings.encryption = encryption;
    const taken = { key, checkText: kept.checkText, changed: true, pending: kept.pending };
    const said = await followKeyHere(taken, 'server');
    // Only the encryption, once the key is kept: what is typed into the other fields stays
    // until it is saved.
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption });
    loadKeyState();
    syncNow();
    return { said };
  }

  /**
   * A place with encrypted files whose key check is missing (`unknown`): nothing was written.
   * Offered there: trying again, its key, or going on with a new key (this device's, if it
   * has one), only after a question.
   */
  let unknownAt = $state.raw<{ store: SyncStore; target: SyncTarget } | undefined>();
  /** With what going on there would encrypt it, for the kind chosen now. */
  const takeWith = $derived(takenWith(hasKey, storedKind));
  /** This device's key only for its own kind; one whose kind is not known is never replaced. */
  function takenWith(here: boolean, kind: KeyCheck['kind'] | undefined) {
    if (here && (!kind || kind === kindOf(settings.encryption))) return 'own' as const;
    return settings.encryption === 'passphrase' ? ('passphrase' as const) : ('new' as const);
  }
  /** The key here lacks its key check: "Create a new key for all devices …" is offered. */
  let keyIncomplete = $state(false);

  async function tryUnknown(takeUnknown = false) {
    if (!unknownAt) return;
    const { store, target } = unknownAt;
    messagePlace = target;
    let use: KeyUse | undefined =
      settings.encryption === 'key' && code.trim() ? 'typed' : undefined;
    if (takeUnknown) {
      // From the key as it is kept now, not as the page last read it.
      const kept = await loadKeptKey();
      const wanted = takenWith(kept.key !== undefined, parseKeyCheck(kept.check)?.kind);
      const yes = await confirmAction({
        title: t.options.placeTakeTitle,
        text: t.options.placeTakeText(wanted),
        action: t.options.placeTakeAction,
        danger: true,
      });
      if (!yes) return;
      // What was typed did not open it: it is not the new key.
      code = '';
      use = wanted === 'own' ? 'own' : 'new';
    }
    message = undefined;
    busy = true;
    try {
      await connectTo(store, target, { takeUnknown, use });
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
      loadKeyState();
    }
  }

  /**
   * Where "None" met a key check and this device has no key: "Use this storage location
   * unencrypted again …" is offered there (#198). Also where a round says so for a device set
   * to "None" (a key check left by 1.0.0, which removed the key and kept the check). With a
   * key here only where the key check is missing: one that is there may need that very key.
   */
  let plainAsked = $state<SyncTarget | undefined>();
  const offerPlain = (target: SyncTarget) =>
    hasKey
      ? settings.encryption === 'none' &&
        (unknownAt?.target === target ||
          (stored.encryption === 'none' && status.errors?.[target] === PLACE_UNKNOWN))
      : plainAsked === target ||
        (stored.encryption === 'none' &&
          ['place-encrypted', PLACE_UNKNOWN].includes(status.errors?.[target] ?? ''));

  /** Whether the key here may go for using a place without encryption; yes without one. */
  async function mayDropKey(): Promise<boolean> {
    if ((await loadSyncKey()) === undefined) return true;
    return confirmAction({
      title: t.options.noEncryptionTitle,
      text: t.options.noEncryptionText,
      action: t.options.noEncryptionAction,
      danger: true,
    });
  }

  /** The key here goes, after `mayDropKey`, once nothing here uses it. */
  async function dropKey() {
    await clearSyncKey();
    loadKeyState();
  }

  /**
   * "Use this storage location unencrypted again …": after a red question, only the place's
   * key check goes (aside, for 30 days), then the place is connected without encryption.
   * Never done without the question: a key check binds the devices without encryption.
   */
  async function useWithoutEncryption(target: SyncTarget) {
    messagePlace = target;
    if (!(await mayDropKey())) return;
    const yes = await confirmAction({
      title: t.options.plainAgainTitle,
      text: t.options.plainAgainText,
      action: t.options.plainAgainAction,
      danger: true,
    });
    if (!yes) return;
    message = undefined;
    busy = true;
    try {
      const opened = [joinable, unknownAt].find((each) => each?.target === target);
      const store = opened?.store ?? (await storeOf(target));
      if (!store) throw new Error(t.options.syncKeyNeedsTarget);
      await setKeyCheckAside(store, folder(), await machineIdSetting.getValue(), Date.now());
      // Asking for its key or joining there ends: there is no key any more.
      if (joinable?.target === target) await cancelJoin();
      joinable = undefined;
      keyEntry = false;
      plainAsked = undefined;
      settings.encryption = 'none';
      await connectTo(store, target, { done: t.options.plainAgainDone, takeUnknown: true });
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
    }
  }

  /** A connected target's store, from the settings (the fields, or as stored). */
  async function storeOf(
    target: SyncTarget,
    from: SyncSettings = settings,
  ): Promise<SyncStore | undefined> {
    if (target === 'webdav') {
      return from.url ? new WebDav(from.url, from.user, from.password) : undefined;
    }
    const handle = await loadSyncFolder();
    return handle ? new LocalFolder(handle) : undefined;
  }

  // --- Joining with a confirmation -----------------------------------------------

  /** A target this computer could join, as it has no fitting key. */
  let joinable = $state<{ store: SyncStore; target: SyncTarget; checkText: string } | undefined>();
  /**
   * This computer's request, while it waits; with the code once the other one offered. The
   * steps live in `lib/sync/storage-join.ts`; here they are timed and shown.
   */
  let joining = $state.raw<OutgoingStorageJoin | undefined>();
  let joinTimer: ReturnType<typeof setInterval> | undefined;

  async function startJoin() {
    if (!joinable) return;
    messagePlace = joinable.target;
    const { store, target, checkText } = joinable;
    // Before the other device sends its key: that is kept without another question.
    const here = await loadSyncKey();
    if (here && !(await mayReplaceKey(target, store))) return;
    let current = await requestStorageJoin(store, folder(), {
      name: settings.machineName || defaultName,
      browser: browserName(),
    });
    joining = current;
    message = { text: t.options.joinWaiting };
    clearInterval(joinTimer);
    /** A round still running is not started again: two at once could pin two offers. */
    let running = false;
    joinTimer = setInterval(() => {
      if (running) return;
      running = true;
      void step().finally(() => (running = false));
    }, 2000);

    async function step() {
      // Cancelled, or another request started in the meantime.
      if (joining?.path !== current.path) return;
      // Confirmed here meanwhile: from now on an answer is taken.
      current = joining;
      try {
        let taken: CryptoKey | undefined;
        let kept: KeptNow | undefined;
        const next = await followStorageJoin(store, current, checkText, async (key) => {
          clearInterval(joinTimer);
          kept = await keepKey(key, checkText, target, { asked: true });
          taken = key;
        });
        if (next.state === 'expired') {
          await cancelJoin();
          message = { text: t.options.joinTimeout, error: true };
          return;
        }
        if (next.state === 'waiting') {
          if (joining?.path !== current.path) return;
          // A confirmation clicked while this step ran is kept.
          current = joining.confirmed ? confirmStorageJoin(next.join) : next.join;
          joining = current;
          return;
        }
        settings.encryption = encryptionOf(
          parseKeyCheck(checkText)?.kind ?? kindOf(next.encryption),
        );
        joining = undefined;
        joinable = undefined;
        // As after a typed key.
        await finishConnecting(
          store,
          target,
          { key: taken!, checkText, changed: true, pending: kept?.pending },
          t.options.joinDone(next.from),
        );
      } catch (error) {
        clearInterval(joinTimer);
        joining = undefined;
        message = { text: explainError(error), error: true };
      }
    }
  }

  /** Both show the same code: confirmed here, so the key is kept once the other side sends it. */
  function confirmJoin() {
    if (joining) joining = confirmStorageJoin(joining);
  }

  async function cancelJoin() {
    clearInterval(joinTimer);
    if (joining && joinable) await cancelStorageJoin(joinable.store, joining);
    joining = undefined;
  }

  /** Requests of other computers to join, while this page is open. */
  let joins = $state<IncomingStorageJoin[]>([]);
  let joinMessage = $state<{ text: string; error?: boolean } | undefined>();

  async function loadJoins() {
    const stores: SyncStore[] = [];
    for (const target of connectedTargets(settings)) {
      // ignore: not reachable now: its requests are kept as known (see `findStorageJoins`).
      const store = await storeOf(target).catch(() => undefined);
      if (store) stores.push(store);
    }
    joins = await findStorageJoins(stores, folder(), joins);
  }
  $effect(() => {
    if (!active || !hasKey) return;
    void loadJoins();
    const timer = setInterval(() => void loadJoins(), 4000);
    return () => clearInterval(timer);
  });

  /** "Check": this computer's key goes next to the request; the code follows with the reveal. */
  async function checkJoin(join: IncomingStorageJoin) {
    joinMessage = undefined;
    try {
      await offerStorageJoin(join, settings.machineName || defaultName);
    } catch (error) {
      joinMessage = { text: explainError(error), error: true };
    }
    joins = [...joins];
  }

  async function approveJoin(join: IncomingStorageJoin) {
    joinMessage = undefined;
    try {
      const key = await loadSyncKey();
      const raw = key ? await exportRaw(key) : undefined;
      const keyCheck = await loadKeyCheck();
      const result = await approveStorageJoin(
        join,
        raw && keyCheck
          ? {
              key: toBase64(raw),
              keyCheck,
              encryption: settings.encryption === 'passphrase' ? 'passphrase' : 'key',
            }
          : undefined,
      );
      if (result === 'not-ready') {
        joinMessage = { text: t.options.joinKeyOld, error: true };
        return;
      }
      joins = joins.filter((j) => j !== join);
      joinMessage =
        result === 'sent'
          ? { text: t.options.joinApproved(join.request.name) }
          : { text: explainError(new Error('gone')), error: true };
    } catch (error) {
      joinMessage = { text: explainError(error), error: true };
    }
  }

  async function rejectJoin(join: IncomingStorageJoin) {
    await rejectStorageJoin(join);
    joins = joins.filter((j) => j !== join);
  }

  /**
   * A new key for all targets, after removing a computer that should not read on:
   * the other computers have to get it again (code or confirmation).
   */
  async function changeKey() {
    messagePlace = 'key';
    const yes = await confirmAction({
      title: t.options.syncChangeKeyTitle,
      text: [
        t.options.syncChangeKeyConfirm,
        ...(server?.enabled === false
          ? [t.options.changeKeyLeaves(forgetName('server', { serverUrl: server.url }))]
          : []),
      ].join(' '),
      action: t.options.syncChangeKeyAction,
      danger: true,
    });
    if (!yes) return;
    message = undefined;
    busy = true;
    try {
      const result = await newKeyForAll(otherPlaces().map(writable), {
        folder: folder(),
        machineId: await machineIdSetting.getValue(),
        now: Date.now(),
        keep: async ({ key, code: made, checkText, follow }) => {
          await saveSyncKey(key, checkText, { follow, unseen: true });
          hasKey = true;
          storedKind = 'code';
          keyIncomplete = false;
          keyEntry = false;
          unseenCode = undefined;
          settings.encryption = 'key';
          await showMade(made, t.options.syncNewCode);
          // A change of the settings makes the background write everything with the new key.
          const now = await syncSetting.getValue();
          await syncSetting.setValue({ ...now, encryption: 'key', keyChangedAt: Date.now() });
        },
        settled: keyFollowed,
      });
      if (result.status === 'stopped') {
        const reason = result.error instanceof Error ? result.error.message : '';
        const why = syncErrorText(reason) ?? explainError(result.error);
        message = { text: t.options.newKeyStopped(placeName(result.target), why), error: true };
        return;
      }
      const names = (targets: string[]) => targets.map(placeName).join(', ');
      const { later, newer } = result;
      const left = [
        ...(later.length > 0 ? [t.options.newKeyLater(names(later))] : []),
        ...(newer.length > 0 ? [t.options.newKeyNewer(names(newer))] : []),
      ];
      message = {
        text: [t.options.syncKeyChangedHere, ...left].join(' '),
        ...(left.length > 0 ? { error: true } : {}),
      };
      syncNow();
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
      loadKeyState();
    }
  }

  /** A place for a new key: the folder says so itself when the browser wants it allowed again. */
  const writable = (
    place: OtherPlace<SyncTarget | 'server'>,
  ): OtherPlace<SyncTarget | 'server'> => ({
    ...place,
    store: async () => {
      if (place.target === 'local') {
        const handle = await loadSyncFolder();
        if (!handle) throw new Error('no-folder');
        if ((await folderAccess(handle)) !== 'granted') throw new Error('folder-access');
      }
      return place.store();
    },
  });

  /**
   * The key here, to write down or enter on another device: only a generated one, and only
   * one that can be read back (made or entered since 0.29.0).
   */
  async function showKey() {
    messagePlace = 'key';
    message = undefined;
    try {
      const key = await loadSyncKey();
      const raw = key ? await exportRaw(key) : undefined;
      if (!raw) {
        message = { text: t.options.syncKeyNotShown, error: true };
        return;
      }
      newCodeText = t.options.syncShownKey;
      newCode = codeFromBytes(raw);
    } catch (error) {
      message = { text: explainError(error), error: true };
    }
  }

  /** The key made here before was noted: it is not shown by itself any more. */
  async function noted() {
    await keySeen();
    unseenCode = undefined;
  }

  /** Saves the key typed in, checked against a connected storage (it has to fit there). */
  async function saveKey() {
    // Asked for at the place that needs it: the answer shows there too.
    messagePlace = joinable?.target ?? 'key';
    message = undefined;
    const targets = connectedTargets(settings);
    if (targets.length === 0 && !joinable) {
      message = { text: t.options.syncKeyNeedsTarget, error: true };
      return;
    }
    busy = true;
    try {
      // A storage that was just tried and needs the key comes first.
      if (joinable) {
        const { store, target } = joinable;
        if (await connectTo(store, target, { done: t.options.syncKeySaved })) joinable = undefined;
        return;
      }
      for (const target of targets) {
        const store = await storeOf(target);
        if (!store) continue;
        await connectTo(store, target, { done: t.options.syncKeySaved });
        return;
      }
      message = { text: t.options.syncKeyNeedsTarget, error: true };
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
      loadKeyState();
    }
  }

  async function connectWebdav() {
    messagePlace = 'webdav';
    message = undefined;
    newCode = undefined;
    if (!settings.url) return;
    let origin: string;
    try {
      origin = accessOriginOf(settings.url);
    } catch {
      // ignore: not an address: said to the user right here.
      message = { text: t.options.syncBadUrl, error: true };
      return;
    }
    // Password (and without a key the data) in plain text over the network.
    // The click on the dialog's button lets the browser ask for access right after.
    if (
      insecureUrl(settings.url) &&
      !(await confirmAction({
        title: t.options.insecureTitle,
        text: t.options.insecureConfirm,
        action: t.options.insecureAction,
        danger: true,
      }))
    ) {
      return;
    }
    // Asked right in the click, as browsers want it; Firefox also asks for the consent to
    // send browsing activity, in the same prompt (decision 0015).
    const granted = await browser.permissions
      .request(sendingAccess(origin, isFirefox))
      // ignore: refused counts as not granted: said to the user right below.
      .catch(() => false);
    if (!granted) {
      message = {
        text: isFirefox ? t.options.syncNoAccessFirefox : t.options.syncNoAccess,
        error: true,
      };
      return;
    }
    busy = true;
    try {
      const dav = new WebDav(settings.url, settings.user, settings.password);
      await dav.check();
      await connectTo(dav, 'webdav');
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
      loadKeyState();
    }
  }

  /** Picks the local folder and connects to it. */
  async function chooseFolder() {
    messagePlace = 'local';
    message = undefined;
    newCode = undefined;
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await (
        window as unknown as {
          showDirectoryPicker(options: object): Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker({ id: 'tab-bat-sync', mode: 'readwrite', startIn: 'documents' });
    } catch {
      // ignore: no folder chosen (cancelled): nothing changes.
      return;
    }
    busy = true;
    try {
      const store = new LocalFolder(handle);
      picked.set(store, handle);
      await connectTo(store, 'local');
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
      loadKeyState();
    }
  }

  /** After a browser restart, Chrome may want the folder allowed again; only from a click. */
  async function allowFolder() {
    messagePlace = 'local';
    const handle = await loadSyncFolder();
    // ignore: not allowed: the hint to allow it stays.
    if (handle && (await requestFolderAccess(handle).catch(() => false))) syncNow();
  }

  /** Storage locations this device knows something of: each can be forgotten (#172). */
  const known = $derived(knownPlaces(stored, { server }, folderName !== undefined));

  /**
   * "Forget this storage location …": after the question, the background forgets it (its
   * settings, status, folder and access); the section shows it as never set up, the fields
   * included. Nothing in the storage location changes.
   */
  async function forgetPlace(target: SyncTarget) {
    const name = forgetName(target, { webdavUrl: stored.url, folderName });
    const yes = await confirmAction({
      title: t.options.forgetPlaceTitle(name),
      text: t.options.forgetPlaceText,
      action: t.options.forgetPlaceAction,
      danger: true,
    });
    if (!yes) return;
    messagePlace = target;
    message = undefined;
    busy = true;
    try {
      await sendForget([target]);
    } catch (error) {
      message = { text: t.options.forgetFailed(explainError(error)), error: true };
      await focusSaid(target);
      return;
    } finally {
      busy = false;
    }
    // Asking or joining there ends; nothing more goes to it from this page.
    if (joinable?.target === target) {
      clearInterval(joinTimer);
      joining = undefined;
      joinable = undefined;
    }
    if (unknownAt?.target === target) unknownAt = undefined;
    newCode = undefined;
    if (target === 'local') folderName = undefined;
    // The fields as stored now, also what was typed and not saved.
    const value = await syncSetting.getValue();
    settings = value;
    stored = value;
    loadKeyState();
    message = { text: t.options.forgetPlaceDone(name) };
    await focusSaid(target);
  }

  /** After forgetting, the focus goes to what was said: the button it was on is gone. */
  async function focusSaid(target: SyncTarget) {
    await tick();
    focusIfLost(document.getElementById(`${target}-message`) ?? undefined);
  }

  /**
   * Forgotten anywhere on the page ("Forget all" too, #183): the key and the folder are read
   * again once the background removed them, a key shown or typed goes with the key, and
   * asking or joining at a forgotten place ends.
   */
  $effect(() =>
    onForgotten((places, key) => {
      if (joinable && places.includes(joinable.target)) {
        clearInterval(joinTimer);
        joining = undefined;
        joinable = undefined;
      }
      if (unknownAt && places.includes(unknownAt.target)) unknownAt = undefined;
      // What a forgotten place said ("Waiting for another device …") goes with it.
      if ((places as readonly string[]).includes(messagePlace)) message = undefined;
      if (places.includes('local')) folderName = undefined;
      if (key) {
        newCode = undefined;
        keyEntry = false;
        code = passphrase = passphraseAgain = '';
      }
      loadKeyState();
    }),
  );

  /** Each place has a switch of its own; what was entered stays. */
  // Off until switched on or connected: no switch for sync as a whole any more.
  const webdavOn = $derived(settings.webdav ?? connectedTargets(settings).includes('webdav'));
  const localOn = $derived(settings.local ?? connectedTargets(settings).includes('local'));
  const active = $derived(syncActive(settings));

  async function switchSetting(change: Partial<SyncSettings>) {
    Object.assign(settings, change);
    // Only the switch: what is typed into the fields is kept until “Save and connect”.
    await syncSetting.setValue({ ...(await syncSetting.getValue()), ...change });
    message = undefined;
  }

  /** The state of a place, of the lists or of all, as the status says it now. */
  const stateOf = (of: StateOf) => syncState(status, of, now);
  /** That state as a line: "Last synced 10:45", "Last attempt failed at 10:42: …". */
  const lineOf = (of: StateOf) => syncStateLine(stateOf(of), now, intlLocale());
  const allState = $derived(stateOf('all'));

  const headStatus = $derived(active ? syncStateShort(allState, now, intlLocale()) : undefined);
  const connected = $derived(connectedTargets(settings));
  const targetStatus = (on: boolean, target: SyncTarget) =>
    !on
      ? { text: t.options.syncStateOff }
      : connected.includes(target)
        ? syncStateShort(stateOf(target), now, intlLocale())
        : { text: t.options.syncStateNotConnected };

  /** The line next to "Sync now": syncing, or when it last went through. */
  const allLine = $derived(
    allState.kind === 'syncing' || allState.kind === 'retrying'
      ? t.options.syncRunning
      : syncStateLine({ kind: 'idle', lastSync: allState.lastSync }, now, intlLocale()),
  );

  /**
   * What the live region says: a problem that came or went; after "Sync now" also that it
   * runs and how it ended. Rounds that only ran say nothing.
   */
  let said = $state('');
  let asked = false;
  let before: SyncState | undefined;
  $effect(() => {
    if (!statusRead) return;
    const news = syncAnnouncement(before, allState, asked);
    before = allState;
    if (!news) return;
    said = syncStateLine(news, Date.now(), intlLocale());
    if (news.kind === 'idle' || news.kind === 'failed') asked = false;
  });

  /** Whether the server is a place now (0.37.2): for the common line below. */
  let serverOn = $state(false);
  void serverSetting
    .getValue()
    .then((value) => (serverOn = Boolean(value.server) && value.server?.enabled !== false));
  follow(
    serverSetting,
    (value) => (serverOn = Boolean(value.server) && value.server?.enabled !== false),
  );

  /** Which place a problem is about, as the page calls it. */
  const placeName = (target: string) =>
    target === 'local'
      ? t.options.syncLocalShort
      : target === 'server'
        ? t.options.server
        : target === 'lists'
          ? t.options.storageListsShort
          : 'WebDAV';

  function syncNow() {
    asked = true;
    // ignore: the background syncs on its own schedule anyway.
    void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
  }

  /** The field for a key asked for at a place takes the focus as it appears. */
  const focusNow = (input: HTMLInputElement) => input.focus();

  // The other computers are lists now: see the section Lists; each device is shown with its list.
</script>

{#snippet shownKey()}
  <div class="code">
    <p>{newCodeText}</p>
    <code>{newCode}</code>
    <CopyText text={newCode ?? ''} label={t.options.syncCopy} />
  </div>
{/snippet}

<!--
  Below a place's button: what connecting said and, for a place in use by other devices, its
  key asked for right there (#158), with joining by a comparison code beside it; or the key
  this device made for an empty place.
-->
{#snippet placeKey(target: SyncTarget)}
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p
    class="message"
    class:error={messagePlace === target && message?.error}
    id="{target}-message"
    role="status"
    tabindex="-1"
  >
    {messagePlace === target ? (message?.text ?? '') : ''}
  </p>
  {#if messagePlace === target && message?.setUp}
    <ListsArriveHint />
  {/if}
  {#if joinable?.target === target && askKey}
    <div class="place-key">
      <label class="field">
        {settings.encryption === 'passphrase' ? t.options.syncPassphrase : t.options.syncCode}
        {#if settings.encryption === 'passphrase'}
          <input
            type="password"
            autocomplete="current-password"
            aria-describedby={message ? `${target}-message` : undefined}
            bind:value={passphrase}
            {@attach focusNow}
          />
        {:else}
          <input
            type="text"
            placeholder="TBK-…"
            aria-describedby={message ? `${target}-message` : undefined}
            bind:value={code}
            {@attach focusNow}
          />
        {/if}
      </label>
      <div class="buttons">
        <button
          class="btn btn-primary"
          type="button"
          disabled={busy || (settings.encryption === 'passphrase' ? !passphrase : !code.trim())}
          onclick={() => void saveKey()}
        >
          {t.options.syncKeySave}
        </button>
      </div>
      {#if !joining}
        <div class="buttons">
          <button class="btn" type="button" onclick={() => void startJoin()}>
            {t.options.joinAsk}
          </button>
        </div>
        <p class="hint">{t.options.joinAskHint}</p>
      {:else}
        <div class="code">
          {#if joining.code}
            <p data-no-search>{t.options.joinCompare(joining.offer?.name ?? '')}</p>
            <code>{joining.code}</code>
            {#if joining.confirmed}
              <p>{t.options.joinConfirmed}</p>
            {/if}
          {:else}
            <p>{t.options.joinWaiting}</p>
          {/if}
          <div class="buttons">
            <button class="btn" type="button" onclick={() => void cancelJoin()}>
              {t.common.cancel}
            </button>
            {#if joining.code && !joining.confirmed}
              <button class="btn btn-primary" type="button" onclick={confirmJoin}>
                {t.options.joinConfirm}
              </button>
            {/if}
          </div>
        </div>
      {/if}
    </div>
  {/if}
  {#if unknownAt?.target === target}
    <div class="place-key">
      {#if settings.encryption === 'key'}
        <label class="field">
          {t.options.syncCode}
          <input
            type="text"
            placeholder="TBK-…"
            aria-describedby={message ? `${target}-message` : undefined}
            bind:value={code}
          />
          <span class="hint">{t.options.placeUnknownKeyHint}</span>
        </label>
      {/if}
      <p class="hint">{t.options.placeUnknownHint}</p>
      <div class="buttons">
        <button
          class="btn btn-primary"
          type="button"
          disabled={busy}
          onclick={() => void tryUnknown()}
        >
          {t.options.placeTryAgain}
        </button>
        {#if settings.encryption !== 'none'}
          <button
            class="btn btn-danger"
            type="button"
            disabled={busy}
            onclick={() => void tryUnknown(true)}
          >
            {takeWith === 'own'
              ? t.options.placeTakeOwn
              : takeWith === 'passphrase'
                ? t.options.placeTakePassphrase
                : t.options.placeTakeNew}
          </button>
        {/if}
      </div>
    </div>
  {/if}
  {#if newCode && messagePlace === target}
    {@render shownKey()}
  {/if}
  {#if offerPlain(target)}
    <p class="hint">{t.options.plainAgainHint}</p>
    <div class="buttons">
      <button
        class="btn btn-danger"
        type="button"
        disabled={busy}
        onclick={() => void useWithoutEncryption(target)}
      >
        {t.options.plainAgain}
      </button>
    </div>
  {/if}
{/snippet}

<Section
  id="sync"
  {level}
  contains={['sync-webdav', 'sync-local', 'server', 'sync-key']}
  title={t.options.storageHeading}
  status={headStatus}
  {mark}
>
  <p class="intro">{t.options.storageIntro}</p>
  <p class="intro">{t.options.storageIntroKinds}</p>
  <ListsArriveHint />
  {#if unseenCode}
    <div class="code" data-no-search>
      <p>{t.options.keyUnseen}</p>
      <code>{unseenCode}</code>
      <div class="buttons">
        <CopyText text={unseenCode} label={t.options.syncCopy} />
        <button class="btn" type="button" onclick={() => void noted()}>
          {t.options.keyNoted}
        </button>
      </div>
    </div>
  {/if}

  <Section
    id="sync-webdav"
    initiallyOpen={connected.length === 0}
    title={t.options.syncWebdav}
    level={3}
    enabled={webdavOn}
    openable
    onToggle={(on) => void switchSetting({ webdav: on })}
    status={targetStatus(webdavOn, 'webdav')}
  >
    <label class="field">
      {t.options.syncUrl}
      <input
        type="url"
        placeholder="https://cloud.example.com/remote.php/dav/files/name/"
        bind:value={settings.url}
      />
      <span class="hint">{t.options.syncUrlHint}</span>
      {#if insecureUrl(settings.url)}
        <span class="hint insecure">{t.options.insecureHint}</span>
      {/if}
    </label>
    <label class="field">
      {t.options.syncUser}
      <input type="text" autocomplete="username" bind:value={settings.user} />
    </label>
    <label class="field">
      {t.options.syncPassword}
      <input type="password" autocomplete="current-password" bind:value={settings.password} />
      <span class="hint">{t.options.syncPasswordHint}</span>
    </label>
    <div class="buttons">
      <button class="btn" type="button" disabled={busy || !settings.url} onclick={connectWebdav}>
        {t.options.syncConnect}
      </button>
    </div>
    {@render placeKey('webdav')}
    {#if webdavOn && connected.includes('webdav')}
      <p class="hint">
        {t.options.placeTimes(
          when(status.places?.webdav?.lastSync),
          when(status.places?.webdav?.lastBackup ?? status.lastBackup),
        )}
      </p>
    {/if}
    {#if webdavOn && status.errors?.webdav}
      <p class="message error">{lineOf('webdav')}</p>
    {/if}
    {#if known.includes('webdav')}
      <div class="buttons">
        <button
          class="btn btn-danger"
          type="button"
          disabled={busy}
          onclick={() => void forgetPlace('webdav')}
        >
          {t.options.forgetPlace}
        </button>
      </div>
    {/if}
  </Section>

  <Section
    id="sync-local"
    title={t.options.syncLocal}
    level={3}
    enabled={localFoldersSupported() ? localOn : false}
    unavailable={!localFoldersSupported()}
    openable
    onToggle={(on) => void switchSetting({ local: on })}
    status={localFoldersSupported()
      ? targetStatus(localOn, 'local')
      : { text: t.options.syncLocalUnsupportedShort }}
  >
    {#if !localFoldersSupported()}
      <!-- In the section itself, so that it is not missed (0.37.1). -->
      <p class="intro">{t.options.syncLocalUnsupported}</p>
    {:else}
      <p class="intro">{t.options.syncLocalIntro}</p>
      {#if connected.includes('local') && folderName}
        <p class="hint" data-no-search>{t.options.syncLocalChosen(folderName, folder())}</p>
      {/if}
      <div class="buttons">
        <button class="btn" type="button" disabled={busy} onclick={chooseFolder}>
          {connected.includes('local') ? t.options.syncLocalOther : t.options.syncLocalChoose}
        </button>
        {#if status.errors?.local === 'folder-access'}
          <button class="btn" type="button" onclick={allowFolder}>
            {t.options.syncLocalAllow}
          </button>
        {/if}
      </div>
      {@render placeKey('local')}
      {#if localOn && connected.includes('local')}
        <p class="hint">
          {t.options.placeTimes(
            when(status.places?.local?.lastSync),
            when(status.places?.local?.lastBackup ?? status.lastBackup),
          )}
        </p>
      {/if}
      {#if localOn && status.errors?.local}
        <p class="message error">{lineOf('local')}</p>
      {/if}
      {#if known.includes('local')}
        <div class="buttons">
          <button
            class="btn btn-danger"
            type="button"
            disabled={busy}
            onclick={() => void forgetPlace('local')}
          >
            {t.options.forgetPlace}
          </button>
        </div>
      {/if}
    {/if}
  </Section>

  <ServerSettings level={3} takeKey={takeServerKey} {mayDropKey} {dropKey} />
  <Section id="sync-key" level={3} title={t.options.keyHeading}>
    <p class="intro">{t.options.keyIntro}</p>
    <p class="intro">{t.options.keyIntroOther}</p>
    <fieldset>
      <legend>{t.options.syncEncryption}</legend>
      {#each ['key', 'passphrase', 'none'] as const as value (value)}
        <label>
          <input
            type="radio"
            name="encryption"
            checked={settings.encryption === value}
            onchange={() => {
              settings.encryption = value;
            }}
          />
          <span>
            {t.options.syncEncryptionModes[value]}<DefaultChoice setting="encryption" {value} />
          </span>
          <span class="hint">{t.options.syncEncryptionHints[value]}</span>
        </label>
      {/each}
      {#if joinable}
        <!-- Asked for at the place that needs it, above. -->
      {:else if settings.encryption === 'key' && askKey}
        <label class="field">
          {t.options.syncCode}
          <input type="text" placeholder="TBK-…" bind:value={code} />
          <span class="hint">{t.options.syncCodeHint}</span>
        </label>
      {:else if settings.encryption === 'passphrase' && askKey}
        <label class="field">
          {t.options.syncPassphrase}
          <input type="password" autocomplete="new-password" bind:value={passphrase} />
        </label>
        <label class="field">
          {t.options.syncPassphraseAgain}
          <input type="password" autocomplete="new-password" bind:value={passphraseAgain} />
          <span class="hint">{t.options.syncPassphraseHint}</span>
        </label>
      {/if}
      {#if joinable}
        <!-- The button is at the place too. -->
      {:else if askKey && connected.length > 0}
        <div class="buttons">
          <button
            class="btn"
            type="button"
            disabled={busy || (settings.encryption === 'key' ? !code.trim() : !passphrase)}
            onclick={() => void saveKey()}
          >
            {t.options.syncKeySave}
          </button>
          {#if hasKey && keyEntry}
            <button class="btn" type="button" onclick={() => (keyEntry = false)}>
              {t.common.cancel}
            </button>
          {/if}
        </div>
      {:else if settings.encryption !== 'none' && !askKey}
        <p class="hint">
          {t.options.syncKeySet}
          <button type="button" class="link" onclick={() => (keyEntry = true)}>
            {t.options.syncKeyOther}
          </button>
        </p>
        {#if settings.encryption === 'key'}
          <div class="buttons">
            <button class="btn" type="button" onclick={() => void showKey()}>
              {t.options.syncShowKey}
            </button>
          </div>
        {/if}
      {:else if settings.encryption === 'none' && hasKey && storedKind === 'code'}
        <!-- "None" chosen, not saved yet: the key here can still be noted before it goes. -->
        <div class="buttons">
          <button class="btn" type="button" onclick={() => void showKey()}>
            {t.options.syncShowKey}
          </button>
        </div>
      {/if}
    </fieldset>

    {#if newCode && messagePlace === 'key'}
      {@render shownKey()}
    {/if}
    {#if active}
      {#if joins.length > 0}
        <h4>{t.options.joinRequests}</h4>
        <ul class="machines" data-no-search>
          {#each joins as join (join.path)}
            <li>
              <div class="machine">
                <strong>{join.request.name} · {join.request.browser}</strong>
                <span class="hint">{ago(join.request.createdAt)}</span>
              </div>
              {#if join.code}
                <p>{t.options.joinCompareHere}</p>
                <code class="join-code">{join.code}</code>
              {:else if join.keys}
                <p>{t.options.listJoinWaitCode}</p>
              {/if}
              <div class="buttons">
                {#if join.code}
                  <button class="btn" type="button" onclick={() => void approveJoin(join)}>
                    {t.options.joinApprove}
                  </button>
                {:else if !join.keys}
                  <button class="btn" type="button" onclick={() => void checkJoin(join)}>
                    {t.options.joinCheck}
                  </button>
                {/if}
                <button type="button" class="btn btn-danger" onclick={() => void rejectJoin(join)}>
                  {t.options.joinReject}
                </button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      <p class="message" class:error={joinMessage?.error} role="status">
        {joinMessage?.text ?? ''}
      </p>
    {/if}
    <!-- Without a storage location too, where the key here lacks its key information. -->
    {#if (active || serverOn || keyIncomplete) && settings.encryption !== 'none' && hasKey}
      <div class="buttons">
        <button class="btn" type="button" disabled={busy} onclick={() => void changeKey()}>
          {t.options.syncChangeKey}
        </button>
      </div>
    {/if}
    <p class="message" class:error={messagePlace === 'key' && message?.error} role="status">
      {messagePlace === 'key' ? (message?.text ?? '') : ''}
    </p>
    {#if messagePlace === 'key' && message?.setUp}
      <ListsArriveHint />
    {/if}
  </Section>
  {#if active || serverOn}
    <!-- For all places together, the server too; each place shows its own problems. -->
    <div class="sync-row">
      <span class="hint">{allLine}</span>
      <button class="btn" type="button" onclick={syncNow}>{t.options.syncNow}</button>
    </div>
    {#if status.errors?.key}
      <p class="message error">{lineOf('key')}</p>
    {/if}
    {#if status.errors?.locked || status.errors?.lists}
      <!-- A locked list and the lists' other problems each on a line: one never hides the other. -->
      {#if status.errors?.locked}
        <p class="message error">{placeName('lists')}: {lineOf('locked')}</p>
      {/if}
      {#if status.errors?.lists}
        <p class="message error">{placeName('lists')}: {lineOf('lists')}</p>
      {/if}
    {:else if status.error && Object.keys(status.errors ?? {}).length === 0}
      <p class="message error">{lineOf('all')}</p>
    {/if}
  {/if}
  <span class="sr-only" role="status">{said}</span>
</Section>

<style>
  .insecure {
    color: var(--danger);
  }

  /* As in the rest of the settings page (its styles do not reach into this component). */
  .intro {
    margin: 0 0 0.6rem;
  }

  .sync-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
    justify-content: space-between;
    margin: 0.75rem 0 0.25rem;
  }

  h4 {
    margin: 1rem 0 0.2rem;
    font-size: 1em;
  }

  button.link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font-size: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  button.link:hover {
    background: none;
  }

  .code {
    margin: 0.75rem 0;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--accent);
    border-radius: 6px;
  }

  .join-code {
    display: block;
    margin: 0.3rem 0;
    font-size: 1.4em;
    letter-spacing: 0.1em;
  }

  .place-key {
    margin: 0.5rem 0;
  }

  .code code {
    display: block;
    margin: 0.4rem 0;
    font-size: 1.05em;
    word-break: break-all;
    user-select: all;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .machines {
    margin: 0.4rem 0;
    padding: 0;
    list-style: none;
  }

  .machines li {
    padding: 0.5rem 0;
    border-top: 1px solid var(--border);
  }

  .machines .buttons {
    margin-top: 0.35rem;
  }

  .message.error,
  .error {
    color: var(--danger);
  }
</style>
