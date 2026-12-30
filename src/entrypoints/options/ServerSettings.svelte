<script lang="ts">
  import { tick } from 'svelte';
  import { explainError } from '@/lib/errors';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import CopyText from '@/lib/ui/CopyText.svelte';
  import { focusIfLost } from '@/lib/ui/focus';
  import { followStored } from '@/lib/ui/follow-stored';
  import { intlLocale, t } from '@/lib/i18n';
  import { TabBatServer } from '@/lib/shared/server-client';
  import { insecureUrl } from '@/lib/sync/insecure';
  import { accessOriginOf, sendingAccess } from '@/lib/permissions';
  import { isFirefox } from '@/lib/platform';
  import {
    machineIdSetting,
    serverSetting,
    syncSetting,
    syncStatusSetting,
    type ServerConfig,
    type SyncStatus,
  } from '@/lib/settings';
  import {
    generateKey,
    keyFromCode,
    keyMatches,
    makeKeyCheck,
    type KeyCheck,
  } from '@/lib/sync/format';
  import {
    encryptionOf,
    keyCheckThere,
    leavePlain,
    mayUseKey,
    parseKeyCheck,
    placeKeyFromEntry,
    setKeyCheckAside,
    tryWriting,
  } from '@/lib/sync/connect';
  import { keySeen, loadKeptKey, loadKeyCheck, loadSyncKey } from '@/lib/sync/keystore';
  import { PLACE_UNKNOWN } from '@/lib/sync/badge';
  import { isUnknown, sealedThere } from '@/lib/sync/place-sealed';
  import { placeKeyState, placeKeyText, type PlaceKeyState } from '@/lib/sync/place-key';
  import { syncState, syncStateLine, syncStateShort } from '@/lib/sync/sync-state';
  import Section from './Section.svelte';
  import ListsArriveHint from './parts/ListsArriveHint.svelte';
  import { when } from './time';
  import { forgetName, onForgotten, sendForget } from './forget-place';
  import { follow } from './follow';
  import { whenShown } from './shown.svelte';

  let {
    level = 3,
    takeKey,
    mayDropKey,
    dropKey,
  }: {
    level?: 2 | 3;
    /**
     * Keeps the server's key on this device, checked against its key check, with the kind it
     * is made of; the other storage locations follow (the storage section, #167). Returns
     * what to say about one that keeps its own key, if any. `show`: this section made the key
     * and shows it, called once it is kept.
     */
    takeKey: (
      key: CryptoKey,
      checkText: string,
      encryption: 'key' | 'passphrase',
      how?: { show?: () => Promise<void>; write?: () => Promise<boolean> },
    ) => Promise<{ said?: string | undefined } | 'declined' | 'other'>;
    /** Asks before this device's key goes, as nothing is encrypted here any more; then it goes. */
    mayDropKey: () => Promise<boolean>;
    dropKey: () => Promise<void>;
  } = $props();

  /**
   * The Tab-Bat server: a place for the lists like WebDAV or a folder, and the
   * fastest one, as it tells the devices right away. The lists, their key and the devices
   * are those of the sync; here is only the connection.
   */
  let settings = $state<ServerConfig>({});
  let status = $state<SyncStatus>({});
  let encryption = $state<'none' | 'key' | 'passphrase'>('key');
  let hasKey = $state(false);
  /** The fields show what is set up, to change it; changed elsewhere, they follow it. */
  function showStored(value: ServerConfig) {
    const fields = followStored(
      { url, token },
      { url: settings.server?.url ?? '', token: settings.server?.token ?? '' },
      { url: value.server?.url ?? '', token: value.server?.token ?? '' },
    );
    url = fields.url;
    token = fields.token;
    settings = value;
  }
  void serverSetting.getValue().then(showStored);
  follow(serverSetting, showStored);
  /** Switched on: set up and not switched off (0.37.2). */
  const on = $derived(Boolean(settings.server) && settings.server?.enabled !== false);
  /** Ticks now and then: a round marked as running is not believed for ever. */
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });
  void syncStatusSetting.getValue().then((value) => (status = value));
  follow(syncStatusSetting, (value) => {
    status = value;
    now = Date.now();
  });
  /**
   * Whether the encryption and the key here have been read once: until then the key box is
   * not decided, so it does not show for a moment on a device that has its key.
   */
  let localRead = $state(false);
  /**
   * Whether the section is open: the search across the settings has it in the page while it is
   * shut, which reads no key and asks no server.
   */
  let isOpen = $state(false);
  const readLocal = () =>
    void Promise.all([syncSetting.getValue(), loadSyncKey()]).then(([value, key]) => {
      encryption = value.encryption;
      hasKey = Boolean(key);
      localRead = true;
    });
  whenShown(() => {
    isOpen = true;
    readLocal();
    return () => (isOpen = false);
  });
  follow(syncSetting, (value) => (encryption = value.encryption));
  const loadHasKey = () => void loadSyncKey().then((key) => (hasKey = Boolean(key)));
  // Taking settings over may bring a key; it is saved before the settings are.
  follow(syncSetting, () => {
    if (isOpen) loadHasKey();
  });

  let url = $state('');
  let token = $state('');
  let busy = $state(false);
  /** `setUp`: the server was set up; the hint on lists from other devices follows. */
  let message = $state<{ text: string; error?: boolean; setUp?: boolean } | undefined>();
  let code = $state('');
  let passphrase = $state('');
  let newCode = $state<string | undefined>();
  /** What the new key is shown with: made for an empty server, or by the button. */
  let newCodeText = $state('');

  const fail = (error: unknown) => (message = { text: explainError(error), error: true });

  /** Asks for access right in the click (browsers want that), then checks the server. */
  function connect() {
    message = undefined;
    let origin: string;
    try {
      origin = accessOriginOf(url);
    } catch {
      // ignore: not an address: said to the user right here.
      message = { text: t.options.syncBadUrl, error: true };
      return;
    }
    void (async () => {
      // The click on the dialog's button lets the browser ask for access right after.
      if (
        insecureUrl(url) &&
        !(await confirmAction({
          title: t.options.insecureTitle,
          text: t.options.insecureConfirm,
          action: t.options.insecureAction,
          danger: true,
        }))
      ) {
        return;
      }
      // Firefox also asks for the consent to send browsing activity, in the same prompt.
      const granted = browser.permissions
        .request(sendingAccess(origin, isFirefox))
        // ignore: refused counts as not granted: said to the user right below.
        .catch(() => false);
      if (!(await granted)) {
        const text = isFirefox ? t.options.syncNoAccessFirefox : t.options.syncNoAccess;
        return void (message = { text, error: true });
      }
      await connectNow();
    })();
  }

  /** Connects with the access given: what the server holds decides whether and with which key. */
  async function connectNow() {
    busy = true;
    try {
      const features = await new TabBatServer(url, token).check();
      // Empty, in use by other devices, or with this device's key: decided before the first
      // round, so that the key is asked for (or made) right here.
      // Not readable now: not connected, as what is there is not known.
      keyState = await readKeyState(url, token, true);
      if (!(await mayLeaveServer())) {
        // The one before stays: what it needs is shown again.
        keyState =
          settings.server && on
            ? await readKeyState(settings.server.url, settings.server.token)
            : undefined;
        return;
      }
      if (keyState?.state === 'unknown') {
        // Kept, but switched off: nothing goes there until the user decided.
        await serverSetting.setValue({ server: { url, token, enabled: false } });
        message = { text: t.options.placeCheckMissing, error: true };
        return;
      }
      const made = keyState?.state === 'empty' && encryption === 'key' && !hasKey;
      const said = made ? await makeKey({ url, token }, true) : undefined;
      await serverSetting.setValue({ server: { url, token, enabled: true } });
      // An older server works, but without what came since.
      const connected = features.includes('auth-message')
        ? t.options.serverConnected
        : `${t.options.serverConnected} ${t.options.serverOlder}`;
      const asks = unusedKeyFits ? undefined : askedFor(keyState);
      message = checkUnreadable
        ? { text: `${connected} ${t.options.placeCheckUnreadable}`, error: true }
        : {
            text: [
              connected,
              ...(asks ? [placeKeyText(asks.state, asks.kind, false)] : []),
              ...(said ? [said] : []),
            ].join(' '),
            setUp: true,
          };
      // ignore: the background syncs on its own schedule anyway.
      void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
    } catch (error) {
      message = { text: t.options.serverFailed(explainError(error)), error: true };
    } finally {
      busy = false;
    }
  }

  /**
   * Another server than the one set up here, which the key here does not open: taking its key
   * would cost this one, which the files on the server before may need. Asked before the
   * address of that one is written over.
   */
  async function mayLeaveServer(): Promise<boolean> {
    const before = settings.server;
    const bare = (address: string) => address.trim().replace(/\/+$/, '');
    if (!before || bare(before.url) === bare(url)) return true;
    if (unusedKeyFits || keyState?.state === 'fits' || keyState?.state === 'empty') return true;
    const key = await loadSyncKey();
    if (!key) return true;
    const store = () => Promise.resolve(new TabBatServer(before.url, before.token));
    if (!(await mayUseKey(key, { target: 'server', store }, ''))) return true;
    return confirmAction({
      title: t.options.otherServerTitle,
      text: t.options.otherServerText(forgetName('server', { serverUrl: before.url })),
      action: t.options.otherServerAction,
      danger: true,
    });
  }

  /**
   * The switch (0.37.2): on connects with what is in the fields (the click lets the browser
   * ask for access), off keeps address and token but stops using the server.
   */
  async function toggle(value: boolean) {
    message = undefined;
    if (!value) {
      if (settings.server) {
        await serverSetting.setValue({
          ...settings,
          server: { ...settings.server, enabled: false },
        });
      }
      return;
    }
    if (!url || !token) {
      message = { text: t.options.serverFillIn, error: true };
      return;
    }
    connect();
  }

  /**
   * What the server needs from the key here (#158), with how its key is made; undefined while
   * not known (not read yet, or not readable now: the key box stays as it was, and the round
   * says what is wrong). Only read, never written: the background puts this device's key
   * check there, and only where the server has none.
   */
  let keyState = $state<{ state: PlaceKeyState; kind: KeyCheck['kind'] } | undefined>();
  /**
   * The server has a key check this version cannot read (newer, damaged): which key it needs
   * is not known, so no key is made here for it (#190); a new key would replace this device's
   * key for all its storage locations and still not be one the server's files open with.
   */
  let checkUnreadable = $state(false);
  /** This device is set to "None", and the key still kept here fits the server's key check. */
  let unusedKeyFits = $state(false);
  /** The same where the server's key check is missing: the key kept here opens its files. */
  let unusedKeyOpens = $state(false);
  async function readKeyState(
    serverUrl: string,
    serverToken: string,
    strict = false,
  ): Promise<{ state: PlaceKeyState; kind: KeyCheck['kind'] } | undefined> {
    try {
      const api = new TabBatServer(serverUrl, serverToken);
      const there = keyCheckThere(await api.get('keycheck.json'));
      // There but not readable here (a newer Tab-Bat, damaged, empty): unknown, not an empty
      // server.
      checkUnreadable = there === 'unreadable';
      if (there === 'unreadable') return undefined;
      const check = there === 'none' ? undefined : there;
      // Without encryption here no key counts: a server encrypted by others asks for its key.
      // Read now: the page's copy may not be read yet when the page has just opened.
      const here = (await syncSetting.getValue()).encryption;
      const stored = await loadSyncKey();
      const key = here === 'none' ? undefined : stored;
      // "None" here, but the key kept here fits (a settings file with "None" taken over, say):
      // offered as it is, not asked for again.
      unusedKeyFits =
        here === 'none' &&
        stored !== undefined &&
        check !== undefined &&
        (await keyMatches(stored, check));
      const fits = key !== undefined && check !== undefined && (await keyMatches(key, check));
      // A server with only this device's files and another key is left to "Create a new key
      // for all devices …" (`rekeyTargets`): here it counts as in use with another key.
      const state = placeKeyState({
        check: check !== undefined,
        keyHere: key !== undefined,
        fits,
        onlyOwn: false,
        sealedOther:
          check === undefined &&
          isUnknown(
            await sealedThere(api, '', key, {
              // In use without encryption here already.
              plainCounts: here === 'none' && on,
              machineId: await machineIdSetting.getValue(),
            }),
          ),
      });
      unusedKeyOpens =
        here === 'none' &&
        state === 'unknown' &&
        stored !== undefined &&
        (await sealedThere(api, '', stored)) === 'fits';
      return { state, kind: check?.kind ?? 'code' };
    } catch (error) {
      if (strict) throw error;
      // ignore: not readable now: unknown, the key box stays as it was.
      return undefined;
    }
  }
  /** The server is in use with a key this device does not have: it is asked for. */
  const askedFor = (known: typeof keyState) =>
    known && (known.state === 'in-use' || known.state === 'other-key')
      ? { state: known.state, kind: known.kind }
      : undefined;
  /**
   * The server holds encrypted files without what says which key: nothing goes there until the
   * user decided.
   */
  const unknown = $derived(keyState?.state === 'unknown');
  /** Also without encryption here: the round sends nothing to a server encrypted by others. */
  const asking = $derived(askedFor(keyState));
  /** Read once the page knows the server is on, so that a reload asks the same. */
  let keyStateAsked = false;
  $effect(() => {
    if (!isOpen || !on || !localRead || keyStateAsked || !settings.server) return;
    keyStateAsked = true;
    void readKeyState(settings.server.url, settings.server.token).then(
      (known) => (keyState ??= known),
    );
  });

  /**
   * The first device: a new key for all places; it goes to the other devices. `connecting`:
   * made for an empty server while connecting, which syncs right after.
   */
  async function makeKey(
    server: { url: string; token: string },
    connecting = false,
  ): Promise<string | undefined> {
    // Asked now: another settings page may have made or taken one, which stays.
    hasKey = (await loadSyncKey()) !== undefined;
    if (hasKey) return undefined;
    const made = await generateKey();
    const check = JSON.stringify(await makeKeyCheck(made.key, 'code'));
    const text = connecting ? t.options.placeEmptyMade : t.options.serverKeyText;
    await tryServer(server);
    const taken = await takeKey(made.key, check, 'key', {
      show: () => showMade(made.code, text),
      write: () => putCheck(server, made.key, check),
    });
    if (typeof taken === 'string') {
      // Another device was faster: its key is asked for.
      keyState = await readKeyState(server.url, server.token, true);
      return undefined;
    }
    const { said } = taken;
    hasKey = true;
    if (keyState?.state === 'empty') keyState = { ...keyState, state: 'fits' };
    if (said && !connecting) message = { text: said, error: true };
    return said;
  }

  /** The button "Create a new key" at a server without one. */
  async function makeKeyAsked() {
    if (!settings.server) return;
    try {
      await makeKey(settings.server);
    } catch (error) {
      fail(error);
    }
  }

  /** Whether the server can be written, before the key here is replaced for it. */
  const tryServer = async (server: { url: string; token: string }) =>
    tryWriting(
      new TabBatServer(server.url, server.token),
      '',
      await machineIdSetting.getValue(),
      Date.now(),
    );

  /** Puts a key's check on the server, unless it has one; whether the one there is of this key. */
  async function putCheck(
    server: { url: string; token: string },
    key: CryptoKey,
    checkText: string,
  ): Promise<boolean> {
    const api = new TabBatServer(server.url, server.token);
    if ((await api.get('keycheck.json')) === undefined) await api.put('keycheck.json', checkText);
    // Read again: another device may have been faster, with another key.
    const there = keyCheckThere(await api.get('keycheck.json'));
    return there === 'none' || (typeof there === 'object' && (await keyMatches(key, there)));
  }

  /** Shows a key made here, and notes that it was: until then the next start shows it. */
  async function showMade(made: string, text: string) {
    newCode = made;
    newCodeText = text;
    await tick();
    await keySeen();
  }

  /** The server switched on, once it is known with which key. */
  async function switchOn(server: { url: string; token: string }) {
    await serverSetting.setValue({ server: { ...server, enabled: true } });
    // ignore: the background syncs on its own schedule anyway.
    void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
  }

  /**
   * Trying again at a server whose key information is missing: with the key typed, if there is
   * one, which has to open what is there; else as connecting does.
   */
  async function tryUnknown() {
    const typed = encryption === 'key' ? code.trim() : '';
    if (!typed || !settings.server) return connect();
    message = undefined;
    busy = true;
    try {
      const { url: serverUrl, token: serverToken } = settings.server;
      const known = await readKeyState(serverUrl, serverToken, true);
      // The file is back meanwhile: as when connecting.
      if (known?.state !== 'unknown') return await connectNow();
      const key = await keyFromCode(typed);
      const api = new TabBatServer(serverUrl, serverToken);
      if (!key || (await sealedThere(api, '', key)) !== 'fits') {
        const text = `${t.options.syncWrongKey} ${t.options.placeCheckMissing}`;
        return void (message = { text, error: true });
      }
      await useKey(settings.server, key, JSON.stringify(await makeKeyCheck(key, 'code')), 'key');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  /**
   * Going on without the missing key information, after a red question: with this device's
   * key, or a new one made now. The server gets its key check, and is switched on.
   */
  async function takeUnknown() {
    message = undefined;
    const kept = await loadKeptKey();
    const yes = await confirmAction({
      title: t.options.placeTakeTitle,
      text: t.options.placeTakeText(kept.key ? 'own' : 'new'),
      action: t.options.placeTakeAction,
      danger: true,
    });
    if (!yes || !settings.server) return;
    busy = true;
    try {
      if (!kept.key) {
        const { key, code: made } = await generateKey();
        const text = JSON.stringify(await makeKeyCheck(key, 'code'));
        await useKey(settings.server, key, text, 'key', () =>
          showMade(made, t.options.syncNewCode),
        );
        return;
      }
      const check = parseKeyCheck(kept.check);
      if (!kept.check || !check || !(await keyMatches(kept.key, check))) {
        return void (message = { text: t.options.syncKeyIncomplete, error: true });
      }
      await useKey(settings.server, kept.key, kept.check, encryptionOf(check.kind));
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  /**
   * The server is tried, the key kept here, then the server gets its key check, unless it has
   * one again.
   */
  async function useKey(
    server: { url: string; token: string },
    key: CryptoKey,
    checkText: string,
    kind: 'key' | 'passphrase',
    show?: () => Promise<void>,
  ) {
    await tryServer(server);
    const taken = await takeKey(key, checkText, kind, {
      ...(show ? { show } : {}),
      write: () => putCheck(server, key, checkText),
    });
    if (taken === 'declined') return;
    const said = taken === 'other' ? undefined : taken.said;
    hasKey = (await loadSyncKey()) !== undefined;
    code = '';
    keyState = await readKeyState(server.url, server.token, true);
    await switchOn(server);
    const asks = askedFor(keyState);
    const text = [
      t.options.serverConnected,
      ...(asks ? [placeKeyText(asks.state, asks.kind, false)] : []),
      ...(said ? [said] : []),
    ].join(' ');
    message = asks || said ? { text, error: true } : { text, setUp: true };
  }

  /**
   * Another device: the key of the server, checked against its key check. A server in use
   * (#167) asks for its kind of key, a passphrase too; this device then takes it, and its
   * other storage locations follow (`takeKey`). Nothing is written to the server.
   */
  async function enterKey() {
    message = undefined;
    try {
      if (!settings.server) throw new Error(wrongKey());
      const api = new TabBatServer(settings.server.url, settings.server.token);
      const text = await api.get('keycheck.json');
      const there = keyCheckThere(text);
      if (there === 'unreadable') throw new Error(wrongKey());
      if (text !== undefined && there !== 'none') {
        const check = there;
        const state = askedFor(keyState)?.state ?? (hasKey ? 'other-key' : 'in-use');
        // Read just now: the field asks for the kind the server uses.
        keyState = { state, kind: check.kind };
        const encryption = encryptionOf(check.kind);
        const entry = await placeKeyFromEntry(
          check,
          state,
          encryption,
          { code, passphrase, passphraseAgain: '' },
          false,
        );
        if ('error' in entry) return void (message = { text: entry.error, error: true });
        const taken = await takeKey(entry.key, text, encryption);
        if (typeof taken === 'string') return;
        hasKey = true;
        keyState = { state: 'fits', kind: check.kind };
        code = passphrase = '';
        message = keySaved(taken.said);
        return;
      }
      // A server without a key check: the key typed, checked against the one kept here.
      const key = await keyFromCode(code);
      if (!key) throw new Error(wrongKey());
      const own = await loadKeyCheck();
      const parsed = parseKeyCheck(own);
      if (own && !(parsed && (await keyMatches(key, parsed)))) {
        throw new Error(wrongKey());
      }
      // Encrypted files there without a key check: the key typed has to open them.
      if (isUnknown(await sealedThere(api, '', key))) throw new Error(wrongKey());
      // None here either: made now, as for a new key (one typed here is always a code).
      const check = own ?? JSON.stringify(await makeKeyCheck(key, 'code'));
      const taken = await takeKey(key, check, encryptionOf(parsed?.kind ?? 'code'));
      if (typeof taken === 'string') return;
      const { said } = taken;
      hasKey = true;
      if (keyState) keyState = { ...keyState, state: 'fits' };
      code = '';
      message = said ? keySaved(said) : { text: t.options.syncKeySaved, setUp: true };
    } catch (error) {
      fail(error);
    }
  }
  /**
   * "Use this storage location unencrypted again …" (#198): this device is set to "None",
   * has no key, and the server has a key check (as 1.0.0 left it when "None" was chosen). With
   * a key here only where the key check is missing and that key does not open the files.
   * Never offered or done without the user: a key check binds the devices without encryption.
   */
  const offerPlain = $derived(
    encryption === 'none' &&
      (hasKey ? unknown && !unusedKeyOpens : asking !== undefined || unknown),
  );
  async function useWithoutEncryption() {
    message = undefined;
    if (!(await mayDropKey())) return;
    const yes = await confirmAction({
      title: t.options.plainAgainTitle,
      text: t.options.plainAgainText,
      action: t.options.plainAgainAction,
      danger: true,
    });
    if (!yes || !settings.server) return;
    busy = true;
    try {
      const { url: serverUrl, token: serverToken } = settings.server;
      const api = new TabBatServer(serverUrl, serverToken);
      const wasUnknown = unknown;
      // An older server cannot remove a file at its root: said before anything is copied.
      // Without that file there is nothing to remove.
      if (!wasUnknown && !(await api.features(true)).includes('root-files')) {
        message = { text: t.options.plainAgainServerOld, error: true };
        return;
      }
      const machineId = await machineIdSetting.getValue();
      await setKeyCheckAside(api, '', machineId, Date.now());
      await leavePlain(api, '', machineId, Date.now());
      // Decided: what other devices encrypted there before says nothing any more.
      keyState = { state: 'empty', kind: 'code' };
      code = passphrase = '';
      message = { text: t.options.plainAgainDone };
      if (wasUnknown) await switchOn({ url: serverUrl, token: serverToken });
      // ignore: the background syncs on its own schedule anyway.
      else void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
      // Last: until here it may still be needed.
      if (hasKey) await dropKey();
      hasKey = false;
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
    }
  }

  /**
   * "Use the key on this device": the server is encrypted with the key kept here while this
   * device is set to "None". Taken as a typed one would be (`takeKey`), without typing it.
   */
  async function useKeyHere() {
    message = undefined;
    try {
      if (!settings.server) throw new Error(wrongKey());
      const api = new TabBatServer(settings.server.url, settings.server.token);
      const text = await api.get('keycheck.json');
      const there = keyCheckThere(text);
      const key = await loadSyncKey();
      if (text === undefined || typeof there !== 'object' || !key) throw new Error(wrongKey());
      if (!(await keyMatches(key, there))) throw new Error(wrongKey());
      const taken = await takeKey(key, text, encryptionOf(there.kind));
      if (typeof taken === 'string') return;
      hasKey = true;
      unusedKeyFits = false;
      keyState = { state: 'fits', kind: there.kind };
      message = keySaved(taken.said);
    } catch (error) {
      fail(error);
    }
  }

  /** The key is saved, and which other storage locations keep theirs, if any. */
  const keySaved = (elsewhere: string | undefined) =>
    elsewhere
      ? { text: `${t.options.syncKeySaved} ${elsewhere}`, error: true }
      : { text: t.options.syncKeySaved };

  /** A key that does not fit, and where the right one is found. */
  const wrongKey = () => `${t.options.syncWrongKey} ${t.options.keyWhere}`;

  /** A server in use with a passphrase asks for that (#167). */
  const askPassphrase = $derived(asking?.kind === 'passphrase');

  /** The field for the key takes the focus when it is asked for after connecting. */
  function focusKey(input: HTMLInputElement) {
    if (asking) input.focus();
  }

  /**
   * "Forget this storage location …" (#172): after the question, the background forgets the
   * server here (address, token, status, access); the section shows it as never set up.
   * Nothing on the server changes.
   */
  async function forget() {
    const name = forgetName('server', { serverUrl: settings.server?.url });
    const yes = await confirmAction({
      title: t.options.forgetPlaceTitle(name),
      text: t.options.forgetPlaceText,
      action: t.options.forgetPlaceAction,
      danger: true,
    });
    if (!yes) return;
    message = undefined;
    busy = true;
    try {
      await sendForget(['server']);
    } catch (error) {
      message = { text: t.options.forgetFailed(explainError(error)), error: true };
      await focusSaid();
      return;
    } finally {
      busy = false;
    }
    // The fields as stored now, also what was typed and not saved.
    const value = await serverSetting.getValue();
    url = value.server?.url ?? '';
    token = value.server?.token ?? '';
    settings = value;
    keyState = undefined;
    keyStateAsked = false;
    checkUnreadable = false;
    unusedKeyFits = false;
    newCode = undefined;
    code = passphrase = '';
    message = { text: t.options.forgetPlaceDone(name) };
    await focusSaid();
  }

  /** After forgetting, the focus goes to what was said: the button it was on is gone. */
  async function focusSaid() {
    await tick();
    focusIfLost(document.getElementById('server-message') ?? undefined);
  }

  /**
   * Forgotten anywhere on the page ("Forget all" too, #183): whether a key is here is read
   * again once the background removed it (an empty server connected next then gets one made),
   * and what was read or shown of a forgotten server or a removed key goes.
   */
  $effect(() =>
    onForgotten((places, key) => {
      if (places.includes('server')) {
        keyState = undefined;
        keyStateAsked = false;
        checkUnreadable = false;
      }
      if (places.includes('server') || key) {
        unusedKeyFits = false;
        newCode = undefined;
        code = passphrase = '';
      }
      loadHasKey();
    }),
  );

  /** The server's state: synced, syncing, failed or trying again (said by the storage section). */
  const serverState = $derived(syncState(status, 'server', now));
  const headStatus = $derived(
    !on
      ? { text: settings.server ? t.options.syncStateOff : t.options.syncStateNotConnected }
      : syncStateShort(serverState, now, intlLocale()),
  );
</script>

<Section
  id="server"
  {level}
  title={t.options.server}
  status={headStatus}
  enabled={on}
  openable
  onToggle={(value) => void toggle(value)}
>
  <p class="intro">{t.options.serverIntro}</p>
  <label class="field">
    {t.options.serverUrl}
    <input type="url" placeholder="https://tabbat.example.com" bind:value={url} />
    {#if insecureUrl(url)}
      <span class="hint insecure">{t.options.insecureHint}</span>
    {/if}
  </label>
  <label class="field">
    {t.options.serverToken}
    <input type="password" autocomplete="off" bind:value={token} />
    <span class="hint">{t.options.serverTokenHint}</span>
  </label>
  <div class="buttons">
    <button class="btn" type="button" disabled={busy || !url || !token} onclick={connect}>
      {t.options.syncConnect}
    </button>
  </div>
  {#if on}
    <p class="hint">
      {t.options.placeTimes(
        when(status.places?.server?.lastSync),
        when(status.places?.server?.lastBackup),
      )}
    </p>
  {/if}
  {#if on && status.errors?.server && !(asking && ['key-changed', 'place-encrypted'].includes(status.errors.server)) && !(unknown && message && status.errors.server === PLACE_UNKNOWN)}
    <p class="message error">{syncStateLine(serverState, now, intlLocale())}</p>
  {/if}
  {#if on && status.places?.server?.liveRefused}
    <p class="hint">{t.options.serverLiveRefused}</p>
  {/if}
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p class="message" class:error={message?.error} id="server-message" role="status" tabindex="-1">
    {message?.text ?? ''}
  </p>
  {#if message?.setUp}
    <ListsArriveHint />
  {/if}
  {#if localRead && unknown}
    {#if encryption === 'key'}
      <label class="field">
        {t.options.syncCode}
        <input
          type="text"
          placeholder="TBK-…"
          aria-describedby={message ? 'server-message' : undefined}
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
      {#if encryption !== 'none'}
        <button
          class="btn btn-danger"
          type="button"
          disabled={busy}
          onclick={() => void takeUnknown()}
        >
          {hasKey ? t.options.placeTakeOwn : t.options.placeTakeNew}
        </button>
      {/if}
    </div>
  {:else if on && localRead && asking && unusedKeyFits}
    <h4>{t.options.serverKey}</h4>
    <p class="hint">{t.options.serverKeyHereUnused}</p>
    <div class="buttons">
      <button class="btn" type="button" disabled={busy} onclick={() => void useKeyHere()}>
        {t.options.serverUseKeyHere}
      </button>
    </div>
  {:else if on && localRead && ((encryption !== 'none' && !hasKey) || asking)}
    <h4>{t.options.serverKey}</h4>
    {#if !asking}
      <p class="hint">{t.options.serverKeyHint}</p>
    {/if}
    <label class="field">
      {askPassphrase ? t.options.syncPassphrase : t.options.serverKeyLabel}
      {#if askPassphrase}
        <input
          type="password"
          autocomplete="current-password"
          aria-describedby={message ? 'server-message' : undefined}
          bind:value={passphrase}
          {@attach focusKey}
        />
      {:else}
        <input
          type="text"
          placeholder="TBK-…"
          aria-describedby={asking && message ? 'server-message' : undefined}
          bind:value={code}
          {@attach focusKey}
        />
      {/if}
    </label>
    <div class="buttons">
      <button
        class="btn"
        type="button"
        disabled={askPassphrase ? !passphrase : !code.trim()}
        onclick={() => void enterKey()}
      >
        {t.options.serverKeyEnter}
      </button>
      {#if !asking && !checkUnreadable}
        <!-- Not for a server in use: a new key here would not open what is there. -->
        <button class="btn" type="button" onclick={() => void makeKeyAsked()}>
          {t.options.serverKeyMake}
        </button>
      {/if}
    </div>
  {/if}
  {#if (on || unknown) && localRead && offerPlain}
    <p class="hint">{t.options.plainAgainHint}</p>
    <div class="buttons">
      <button
        class="btn btn-danger"
        type="button"
        disabled={busy}
        onclick={() => void useWithoutEncryption()}
      >
        {t.options.plainAgain}
      </button>
    </div>
  {/if}
  {#if newCode}
    <div class="code">
      <p>{newCodeText}</p>
      <code>{newCode}</code>
      <CopyText text={newCode} label={t.options.syncCopy} />
    </div>
  {/if}
  {#if settings.server}
    <div class="buttons">
      <button class="btn btn-danger" type="button" disabled={busy} onclick={() => void forget()}>
        {t.options.forgetPlace}
      </button>
    </div>
  {/if}
</Section>

<style>
  .insecure {
    color: var(--danger);
  }

  .intro {
    margin: 0 0 0.6rem;
  }

  h4 {
    margin: 1rem 0 0.3rem;
    font-size: 1em;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .code {
    margin: 0.5rem 0;
    padding: 0.6rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
  }

  .code code {
    display: block;
    margin: 0.3rem 0 0.5rem;
    font-size: 1.1em;
    word-break: break-all;
  }

  /* As the other places' buttons (0.37.2). */
  button {
    padding: 0.25rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  /* The red of a button that destroys, over the plain look above. */
  button.btn-danger {
    border-color: var(--danger);
    background: var(--danger);
    color: var(--on-accent);
  }

  button.btn-danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--danger) 85%, var(--text));
  }

  .message.error {
    color: var(--danger, #c0392b);
  }
</style>
