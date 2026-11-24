<script lang="ts">
  import { explainError } from '@/lib/errors';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { t } from '@/lib/i18n';
  import {
    followActiveTabSetting,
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
  import {
    exportRaw,
    fromBase64,
    generateKey,
    importRaw,
    toBase64,
    keyMatches,
    makeKeyCheck,
    type KeyCheck,
  } from '@/lib/sync/format';
  import {
    clearSyncKey,
    loadKeyCheck,
    loadSyncFolder,
    loadSyncKey,
    saveKeyCheck,
    saveSyncFolder,
    saveSyncKey,
  } from '@/lib/sync/keystore';
  import { LocalFolder, localFoldersSupported, requestFolderAccess } from '@/lib/sync/local-folder';
  import { browserName, defaultMachineName } from '@/lib/sync/machine-label';
  import {
    commitTo,
    compareCode,
    JOIN_FOLDER,
    JOIN_MAX_AGE_MS,
    joinExpired,
    newJoinKeys,
    isJoinOffer,
    isJoinRequest,
    isJoinReveal,
    publicKeyText,
    revealMatches,
    sealSecret,
    secretOf,
    type JoinOffer,
    type JoinRequest,
    type JoinReveal,
  } from '@/lib/sync/join';
  import { parseAs } from '@/lib/guards';
  import {
    checkFromPlaces,
    connectTarget,
    inFolder,
    KEY_CHECK,
    kindOf,
    parseKeyCheck,
    rekeyTargets,
    type OtherPlace,
  } from '@/lib/sync/connect';
  import type { SyncStore } from '@/lib/sync/store';
  import { WebDav } from '@/lib/sync/webdav';
  import { insecureUrl } from '@/lib/sync/insecure';
  import Section from './Section.svelte';
  import { ago, when } from './time';
  import ServerSettings from './ServerSettings.svelte';

  /** Another device's front tab is followed here too (with every storage location). */
  let followActive = $state(false);
  void followActiveTabSetting.getValue().then((on) => (followActive = on));
  followActiveTabSetting.watch((on) => (followActive = on));
  import { syncErrorText } from '@/lib/sync/badge';

  let { level = 2 }: { level?: 2 | 3 } = $props();

  /**
   * Sync: where the tree goes (WebDAV or a local folder), how this computer is
   * called, and whether the files are encrypted. Connecting asks the browser for access and
   * sets up or checks the key. Below, the other computers in the target: take
   * their windows over, take over the place of one after a reinstall, or remove old ones.
   */
  let settings = $state<SyncSettings>(syncSetting.fallback);
  let status = $state<SyncStatus>({});
  void syncSetting.getValue().then((value) => (settings = value));
  void syncStatusSetting.getValue().then((value) => (status = value));
  syncStatusSetting.watch((value) => (status = value));

  /** What an empty name stands for: the operating system. */
  let defaultName = $state('');
  void browser.runtime
    .getPlatformInfo()
    .then((info) => (defaultName = defaultMachineName(info.os, '')))
    .catch(() => undefined);

  let hasKey = $state(false);
  void loadSyncKey().then((key) => (hasKey = key !== undefined));
  /** How the key on this computer was made: a recovery code or a passphrase. */
  let storedKind = $state<KeyCheck['kind'] | undefined>();
  void loadKeyCheck().then((text) => (storedKind = parseKeyCheck(text)?.kind));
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
  void loadSyncFolder().then((handle) => (folderName = handle?.name));

  /** Entered by the user: a recovery code or a passphrase (twice for a new one). */
  let code = $state('');
  let passphrase = $state('');
  let passphraseAgain = $state('');
  /** A new recovery code, shown once to be copied. */
  let newCode = $state<string | undefined>();
  let busy = $state(false);
  let message = $state<{ text: string; error?: boolean } | undefined>();
  /** Which box the message shows in: the place it is about, or the key (0.37.3). */
  let messagePlace = $state<SyncTarget | 'key'>('key');

  const folder = () => settings.folder.replace(/^\/+|\/+$/g, '') || 'Tab-Bat';

  const errorText = syncErrorText;

  /** The Tab-Bat server as set up: a place the key follows too, while it is on. */
  let server = $state<ServerConfig['server']>();
  void serverSetting.getValue().then((value) => (server = value.server));
  serverSetting.watch((value) => (server = value.server));

  /** The other places set up before, the server too, opened when needed. */
  const otherPlaces = (except?: SyncTarget): OtherPlace<SyncTarget | 'server'>[] => {
    const places: OtherPlace<SyncTarget | 'server'>[] = connectedTargets(settings)
      .filter((other) => other !== except)
      .map((other) => ({ target: other, store: () => storeOf(other) }));
    if (server && server.enabled !== false) {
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

  /**
   * Sets up a target with the one key of this computer (0.28.1); what counts is decided in
   * `connectTarget` (lib/sync/connect.ts). Here the key is kept and the page updated.
   */
  async function connectTo(store: SyncStore, target: SyncTarget): Promise<boolean> {
    const stored =
      settings.encryption !== 'none' && hasKey && !keyEntry ? await loadSyncKey() : undefined;
    let storedCheck: string | undefined;
    if (stored) {
      storedCheck = await loadKeyCheck();
      if (!storedCheck) {
        // Set up before 0.28.1, the key check was not kept on this computer.
        storedCheck = await checkFromPlaces(stored, otherPlaces(target), folder());
        if (storedCheck) await saveKeyCheck(storedCheck);
      }
    }
    const result = await connectTarget(store, {
      folder: folder(),
      encryption: settings.encryption,
      machineId: await machineIdSetting.getValue(),
      stored,
      storedCheck,
      entered: { code, passphrase, passphraseAgain },
    });
    if (result.status === 'plain') {
      await clearSyncKey();
      hasKey = false;
      storedKind = undefined;
    } else if (result.status === 'needs-key') {
      if (result.error) message = { text: result.error, error: true };
      keyEntry = true;
      // Instead of typing the key: another computer can confirm this one.
      if (result.placeCheck) joinable = { store, target, checkText: result.placeCheck };
      return false;
    } else {
      if (result.newCode) newCode = result.newCode;
      await saveSyncKey(result.key);
      if (result.checkText) await saveKeyCheck(result.checkText);
      if (result.changed && result.checkText) {
        const elsewhere = await rekeyTargets(result.key, result.checkText, otherPlaces(target), {
          folder: folder(),
          machineId: await machineIdSetting.getValue(),
        });
        const last = elsewhere.at(-1);
        if (last) {
          message = {
            text:
              last === 'server'
                ? t.options.syncOtherKeyServer
                : t.options.syncOtherKeyElsewhere(placeName(last)),
            error: true,
          };
        }
      }
      hasKey = true;
      storedKind = kindOf(settings.encryption);
      keyEntry = false;
      code = passphrase = passphraseAgain = '';
    }
    // The targets set up before, then this one (before 0.28.1 there was only `target`).
    settings.connected = [...new Set([...connectedTargets(settings), target])];
    settings.target = target;
    // Connecting switches the place on (0.37.2).
    if (target === 'webdav') settings.webdav = true;
    else settings.local = true;
    await syncSetting.setValue($state.snapshot(settings));
    messagePlace = target;
    if (!message?.error) message = { text: t.options.syncConnected };
    return true;
  }

  /** A connected target's store, from the settings. */
  async function storeOf(target: SyncTarget): Promise<SyncStore | undefined> {
    if (target === 'webdav') {
      return settings.url ? new WebDav(settings.url, settings.user, settings.password) : undefined;
    }
    const handle = await loadSyncFolder();
    return handle ? new LocalFolder(handle) : undefined;
  }

  // --- Joining with a confirmation -----------------------------------------------

  /** A target this computer could join, as it has no fitting key. */
  let joinable = $state<{ store: SyncStore; target: SyncTarget; checkText: string } | undefined>();
  /** This computer's request, while it waits; with the code once the other one answered. */
  let joining = $state<{ path: string; code?: string; from?: string } | undefined>();
  let joinTimer: ReturnType<typeof setInterval> | undefined;

  async function startJoin() {
    messagePlace = 'key';
    if (!joinable) return;
    const { store, target, checkText } = joinable;
    const keys = await newJoinKeys();
    const ownPub = await publicKeyText(keys);
    const id = crypto.randomUUID();
    const path = `${folder()}/${JOIN_FOLDER}/${id}`;
    const request: JoinRequest = {
      id,
      commit: await commitTo(ownPub),
      name: settings.machineName || defaultName,
      browser: browserName(),
      createdAt: Date.now(),
    };
    await store.makeFolders(path);
    await store.put(`${path}/request.json`, JSON.stringify(request));
    joining = { path };
    message = { text: t.options.joinWaiting };
    clearInterval(joinTimer);
    joinTimer = setInterval(() => void step(), 2000);
    /** The offering computer's key as first seen; a later one in its place counts not. */
    let offer: JoinOffer | undefined;

    async function step() {
      try {
        if (Date.now() - request.createdAt > JOIN_MAX_AGE_MS) {
          await cancelJoin();
          message = { text: t.options.joinTimeout, error: true };
          return;
        }
        if (!offer) {
          const offerText = await store.get(`${path}/offer.json`);
          if (!offerText) return;
          const seen = parseAs(offerText, isJoinOffer);
          if (!seen) return;
          offer = seen;
          const reveal: JoinReveal = { pub: ownPub };
          await store.put(`${path}/reveal.json`, JSON.stringify(reveal));
        }
        joining = {
          path,
          code: await compareCode(ownPub, offer.pub, `tab-bat-storage-join:${path}`),
          from: offer.name,
        };
        // A damaged answer, or one not made for this device's key, is not the one it waits
        // for: it goes on waiting (until its time is up) instead of stopping without a word.
        const secret = await secretOf(await store.get(`${path}/answer.json`), keys, offer.pub);
        if (!secret) return;
        clearInterval(joinTimer);
        const key = await importRaw(fromBase64(secret.key));
        const check = parseKeyCheck(checkText);
        if (!check || !(await keyMatches(key, check))) {
          throw new Error(t.options.syncWrongKey);
        }
        await saveSyncKey(key);
        await saveKeyCheck(checkText);
        await store.delete(path);
        hasKey = true;
        settings.encryption = secret.encryption;
        storedKind = kindOf(secret.encryption);
        keyEntry = false;
        joining = undefined;
        joinable = undefined;
        settings.connected = [...new Set([...connectedTargets(settings), target])];
        settings.target = target;
        await syncSetting.setValue($state.snapshot(settings));
        message = { text: t.options.joinDone(offer.name) };
      } catch (error) {
        clearInterval(joinTimer);
        joining = undefined;
        message = { text: explainError(error), error: true };
      }
    }
  }

  async function cancelJoin() {
    clearInterval(joinTimer);
    if (joining && joinable) await joinable.store.delete(joining.path).catch(() => undefined);
    joining = undefined;
  }

  /** Requests of other computers to join, while this page is open. */
  interface PendingJoin {
    store: SyncStore;
    path: string;
    /** As first seen; the key goes out only for a key that fits its hash. */
    request: JoinRequest;
    keys?: Awaited<ReturnType<typeof newJoinKeys>>;
    revealPub?: string;
    code?: string;
  }
  let joins = $state<PendingJoin[]>([]);
  let joinMessage = $state<{ text: string; error?: boolean } | undefined>();

  async function loadJoins() {
    const found: PendingJoin[] = [];
    for (const target of connectedTargets(settings)) {
      const store = await storeOf(target).catch(() => undefined);
      if (!store) continue;
      const entries = await store.list(`${folder()}/${JOIN_FOLDER}`).catch(() => []);
      for (const entry of entries) {
        if (!entry.folder) continue;
        const path = `${folder()}/${JOIN_FOLDER}/${entry.name}`;
        const known = joins.find((join) => join.path === path);
        if (known) {
          if (known.keys && !known.code) await readReveal(known);
          found.push(known);
          continue;
        }
        const text = await store.get(`${path}/request.json`).catch(() => undefined);
        if (!text) continue;
        const request = parseAs(text, isJoinRequest);
        if (!request) continue;
        // Requests of an older version (without the hash) are left alone.
        if (typeof request.commit !== 'string' || typeof request.createdAt !== 'number') continue;
        if (joinExpired(request, Date.now())) continue;
        if (await store.stat(`${path}/answer.json`).catch(() => undefined)) continue;
        found.push({ store, path, request });
      }
    }
    joins = found;
  }
  $effect(() => {
    if (!active || !hasKey) return;
    void loadJoins();
    const timer = setInterval(() => void loadJoins(), 4000);
    return () => clearInterval(timer);
  });

  /** This computer puts its public key next to the request; the code follows with the reveal. */
  async function checkJoin(join: PendingJoin) {
    const keys = await newJoinKeys();
    const offer: JoinOffer = {
      pub: await publicKeyText(keys),
      name: settings.machineName || defaultName,
      createdAt: Date.now(),
    };
    await join.store.put(`${join.path}/offer.json`, JSON.stringify(offer));
    join.keys = keys;
    await readReveal(join);
    joins = [...joins];
  }

  /** The new computer's key, if it fits the request's hash, and the code made from it. */
  async function readReveal(join: PendingJoin) {
    if (!join.keys) return;
    const text = await join.store.get(`${join.path}/reveal.json`).catch(() => undefined);
    if (!text) return;
    const reveal = parseAs(text, isJoinReveal);
    if (!reveal) return;
    if (!(await revealMatches(join.request.commit, reveal.pub))) return;
    join.revealPub = reveal.pub;
    join.code = await compareCode(
      reveal.pub,
      await publicKeyText(join.keys),
      `tab-bat-storage-join:${join.path}`,
    );
  }

  async function approveJoin(join: PendingJoin) {
    joinMessage = undefined;
    const key = await loadSyncKey();
    const raw = key ? await exportRaw(key) : undefined;
    const keyCheck = await loadKeyCheck();
    if (!raw || !keyCheck || !join.keys || !join.revealPub) {
      joinMessage = { text: t.options.joinKeyOld, error: true };
      return;
    }
    const answer = await sealSecret(join.keys, join.revealPub, {
      key: toBase64(raw),
      keyCheck,
      encryption: settings.encryption === 'passphrase' ? 'passphrase' : 'key',
    });
    await join.store.put(`${join.path}/answer.json`, JSON.stringify(answer));
    joins = joins.filter((j) => j !== join);
    joinMessage = { text: t.options.joinApproved(join.request.name) };
  }

  async function rejectJoin(join: PendingJoin) {
    await join.store.delete(join.path);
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
      text: t.options.syncChangeKeyConfirm,
      action: t.options.syncChangeKeyAction,
      danger: true,
    });
    if (!yes) return;
    message = undefined;
    try {
      const generated = await generateKey();
      const checkText = JSON.stringify(await makeKeyCheck(generated.key, 'code'));
      // Every place, the server too: a new key for all devices.
      for (const place of otherPlaces()) {
        const store = await place.store();
        await store?.put(inFolder(place.folder ?? folder(), KEY_CHECK), checkText);
      }
      await saveSyncKey(generated.key);
      await saveKeyCheck(checkText);
      hasKey = true;
      storedKind = 'code';
      newCode = generated.code;
      settings.encryption = 'key';
      // A change of the settings makes the background write everything with the new key.
      await syncSetting.setValue({ ...$state.snapshot(settings), keyChangedAt: Date.now() });
      message = { text: t.options.syncKeyChangedHere };
    } catch (error) {
      message = { text: explainError(error), error: true };
    }
  }

  /** Saves the key typed in, checked against a connected storage (it has to fit there). */
  async function saveKey() {
    messagePlace = 'key';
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
        if (await connectTo(joinable.store, joinable.target)) {
          message = { text: t.options.syncKeySaved };
          joinable = undefined;
        }
        return;
      }
      for (const target of targets) {
        const store = await storeOf(target);
        if (!store) continue;
        if (await connectTo(store, target)) message = { text: t.options.syncKeySaved };
        return;
      }
      message = { text: t.options.syncKeyNeedsTarget, error: true };
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
    }
  }

  async function connectWebdav() {
    messagePlace = 'webdav';
    message = undefined;
    newCode = undefined;
    if (!settings.url) return;
    let origin: string;
    try {
      origin = WebDav.originOf(settings.url);
    } catch {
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
      }))
    ) {
      return;
    }
    // Asked right in the click, as browsers want it.
    const granted = await browser.permissions.request({ origins: [origin] }).catch(() => false);
    if (!granted) {
      message = { text: t.options.syncNoAccess, error: true };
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
      return;
    }
    busy = true;
    try {
      await saveSyncFolder(handle);
      folderName = handle.name;
      await connectTo(new LocalFolder(handle), 'local');
    } catch (error) {
      message = { text: explainError(error), error: true };
    } finally {
      busy = false;
    }
  }

  /** After a browser restart, Chrome may want the folder allowed again; only from a click. */
  async function allowFolder() {
    messagePlace = 'local';
    const handle = await loadSyncFolder();
    if (handle && (await requestFolderAccess(handle).catch(() => false))) syncNow();
  }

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

  const headStatus = $derived.by(() => {
    if (!active) return undefined;
    if (status.error) return { text: t.options.syncStateError, error: true };
    return status.lastUpload
      ? { text: t.options.syncStateLast(when(status.lastUpload)) }
      : { text: t.options.syncStateConnected };
  });
  const connected = $derived(connectedTargets(settings));
  const targetStatus = (on: boolean, target: SyncTarget) =>
    !on
      ? { text: t.options.syncStateOff }
      : status.errors?.[target] && connected.includes(target)
        ? { text: t.options.syncStateError, error: true }
        : connected.includes(target)
          ? { text: connectedSince(status.places?.[target]?.lastSync) }
          : { text: t.options.syncStateNotConnected };
  /** "connected · 2 minutes ago" (0.37.4). */
  const connectedSince = (at: number | undefined) =>
    at ? `${t.options.syncStateConnected} · ${ago(at)}` : t.options.syncStateConnected;

  /** Whether the server is a place now (0.37.2): for the common line below. */
  let serverOn = $state(false);
  void serverSetting
    .getValue()
    .then((value) => (serverOn = Boolean(value.server) && value.server?.enabled !== false));
  serverSetting.watch(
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
    void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
  }

  // The other computers are lists now: see the section Lists; each device is shown with its list.

  /** When the lists were last synced, with any place (0.37.4). */
  const lastSync = $derived(
    Math.max(0, ...Object.values(status.places ?? {}).map((place) => place?.lastSync ?? 0)) ||
      status.lastFetch,
  );
</script>

<Section
  id="sync"
  {level}
  contains={['sync-webdav', 'sync-local', 'server', 'sync-key']}
  title={t.options.storageHeading}
  status={headStatus}
>
  <p class="intro">{t.options.storageIntro}</p>
  <p class="hint">{t.options.syncListsHint}</p>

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
      <button class="btn" type="button" disabled={busy || !settings.url} onclick={connectWebdav}
        >{t.options.syncConnect}</button
      >
    </div>
    {#if message && messagePlace === 'webdav'}
      <p class="message" class:error={message.error}>{message.text}</p>
    {/if}
    {#if webdavOn && connected.includes('webdav')}
      <p class="hint">
        {t.options.placeTimes(
          when(status.places?.webdav?.lastSync),
          when(status.places?.webdav?.lastBackup ?? status.lastBackup),
        )}
      </p>
    {/if}
    {#if webdavOn && status.errors?.webdav}
      <p class="message error">{errorText(status.errors.webdav)}</p>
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
        <p class="hint">{t.options.syncLocalChosen(folderName, folder())}</p>
      {/if}
      <div class="buttons">
        <button class="btn" type="button" disabled={busy} onclick={chooseFolder}
          >{connected.includes('local')
            ? t.options.syncLocalOther
            : t.options.syncLocalChoose}</button
        >
        {#if status.errors?.local === 'folder-access'}
          <button class="btn" type="button" onclick={allowFolder}>{t.options.syncLocalAllow}</button
          >
        {/if}
      </div>
      {#if message && messagePlace === 'local'}
        <p class="message" class:error={message.error}>{message.text}</p>
      {/if}
      {#if localOn && connected.includes('local')}
        <p class="hint">
          {t.options.placeTimes(
            when(status.places?.local?.lastSync),
            when(status.places?.local?.lastBackup ?? status.lastBackup),
          )}
        </p>
      {/if}
      {#if localOn && status.errors?.local}
        <p class="message error">{errorText(status.errors.local)}</p>
      {/if}
    {/if}
  </Section>

  <ServerSettings level={3} />
  <Section id="sync-key" level={3} title={t.options.keyHeading}>
    <p class="intro">{t.options.keyIntro}</p>
    <fieldset>
      <legend>{t.options.syncEncryption}</legend>
      {#each ['key', 'passphrase', 'none'] as const as value (value)}
        <label>
          <input
            type="radio"
            name="encryption"
            checked={settings.encryption === value}
            onchange={() => (settings.encryption = value)}
          />
          {t.options.syncEncryptionModes[value]}
          <span class="hint">{t.options.syncEncryptionHints[value]}</span>
        </label>
      {/each}
      {#if settings.encryption === 'key' && askKey}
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
      {#if askKey && (connected.length > 0 || joinable)}
        <div class="buttons">
          <button
            class="btn"
            type="button"
            disabled={busy || (settings.encryption === 'key' ? !code.trim() : !passphrase)}
            onclick={() => void saveKey()}>{t.options.syncKeySave}</button
          >
          {#if hasKey && keyEntry}
            <button class="btn" type="button" onclick={() => (keyEntry = false)}
              >{t.common.cancel}</button
            >
          {/if}
        </div>
      {:else if settings.encryption !== 'none' && !askKey}
        <p class="hint">
          {t.options.syncKeySet}
          <button type="button" class="link" onclick={() => (keyEntry = true)}
            >{t.options.syncKeyOther}</button
          >
        </p>
      {/if}
    </fieldset>

    {#if joinable && !joining && askKey}
      <div class="buttons">
        <button class="btn" type="button" onclick={() => void startJoin()}
          >{t.options.joinAsk}</button
        >
      </div>
      <p class="hint">{t.options.joinAskHint}</p>
    {/if}
    {#if joining}
      <div class="code">
        {#if joining.code}
          <p>{t.options.joinCompare(joining.from ?? '')}</p>
          <code>{joining.code}</code>
        {:else}
          <p>{t.options.joinWaiting}</p>
        {/if}
        <button class="btn" type="button" onclick={() => void cancelJoin()}
          >{t.common.cancel}</button
        >
      </div>
    {/if}

    {#if newCode}
      <div class="code">
        <p>{t.options.syncNewCode}</p>
        <code>{newCode}</code>
        <button
          class="btn"
          type="button"
          onclick={() => void navigator.clipboard.writeText(newCode!)}>{t.options.syncCopy}</button
        >
      </div>
    {/if}
    {#if active}
      {#if joins.length > 0}
        <h4>{t.options.joinRequests}</h4>
        <ul class="machines">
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
                  <button class="btn" type="button" onclick={() => void approveJoin(join)}
                    >{t.options.joinApprove}</button
                  >
                {:else if !join.keys}
                  <button class="btn" type="button" onclick={() => void checkJoin(join)}
                    >{t.options.joinCheck}</button
                  >
                {/if}
                <button type="button" class="btn btn-danger" onclick={() => void rejectJoin(join)}
                  >{t.options.joinReject}</button
                >
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if joinMessage}
        <p class="message" class:error={joinMessage.error}>{joinMessage.text}</p>
      {/if}

      {#if settings.encryption !== 'none' && hasKey}
        <div class="buttons">
          <button class="btn" type="button" onclick={() => void changeKey()}
            >{t.options.syncChangeKey}</button
          >
        </div>
      {/if}
    {/if}
    {#if message && messagePlace === 'key'}
      <p class="message" class:error={message.error}>{message.text}</p>
    {/if}
  </Section>
  {#if active || serverOn}
    <!-- Following another device's front tab works with every storage location, not only
         the server it was first built for. -->
    <label class="follow">
      <input
        type="checkbox"
        checked={followActive}
        onchange={(event) =>
          void followActiveTabSetting.setValue((followActive = event.currentTarget.checked))}
      />
      {t.options.followActiveTab}
      <span class="hint">{t.options.followHint} {t.options.followActiveTabHint}</span>
    </label>
    <!-- For all places together, the server too; each place shows its own problems. -->
    <div class="sync-row">
      <span class="hint">{t.options.syncLast(lastSync ? ago(lastSync) : t.options.syncNever)}</span>
      <button class="btn" type="button" onclick={syncNow}>{t.options.syncNow}</button>
    </div>
    {#if status.errors?.lists}
      <p class="message error">{placeName('lists')}: {errorText(status.errors.lists)}</p>
    {:else if status.error && Object.keys(status.errors ?? {}).length === 0}
      <p class="message error">{errorText(status.error)}</p>
    {/if}
  {/if}
</Section>

<style>
  .follow {
    display: block;
    margin: var(--space-4, 1rem) 0 var(--space-2, 0.5rem);
  }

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
