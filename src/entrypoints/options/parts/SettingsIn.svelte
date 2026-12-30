<script lang="ts">
  import { readPickedFile } from '@/lib/backup';
  import { t } from '@/lib/i18n';
  import { explainError } from '@/lib/errors';
  import {
    accessNeeded,
    accessToAsk,
    fromSetupCode,
    isSetupCode,
    namesFileLocation,
    openAccess,
    parseSettingsFile,
    serverTakeover,
    settingsChanges,
    SettingsFileError,
    syncAfterTakeover,
    type AccessSetting,
    type SettingsFile,
    type SyncAccess,
  } from '@/lib/portable-settings';
  import {
    connectedTargets,
    effectivePortableSettings,
    serverSetting,
    syncSetting,
  } from '@/lib/settings';
  import { exportRaw, fromBase64, importRaw, toBase64 } from '@/lib/sync/format';
  import { fittingCheck } from '@/lib/sync/connect';
  import { loadKeyCheck, loadSyncKey, saveSameKey, saveSyncKey } from '@/lib/sync/keystore';
  import { insecureUrl } from '@/lib/sync/insecure';
  import {
    accessOriginOf,
    holdsQuietly,
    joinAccess,
    keysWithAccess,
    requestQuietly,
    sendingAccess,
    type AccessRequest,
  } from '@/lib/permissions';
  import { isFirefox } from '@/lib/platform';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { accessSettingName } from '../group-titles';
  import SettingsChanges from '../SettingsChanges.svelte';
  import ListsArriveHint from './ListsArriveHint.svelte';

  /** Settings in from a file or a setup code: a preview of the changes, then take over. */
  let incoming = $state<SettingsFile | undefined>();
  let codeText = $state('');
  let inPassword = $state('');
  /** `setUp`: storage locations came along; the hint on lists from other devices follows. */
  let inMessage = $state<{ text: string; error?: boolean; setUp?: boolean } | undefined>();
  let changes = $state<ReturnType<typeof settingsChanges>>([]);

  const reason = (error: unknown) =>
    error instanceof SettingsFileError
      ? error.reason === 'newer'
        ? t.options.transferNewer
        : error.reason === 'wrong-password'
          ? t.options.transferWrongPassword
          : t.options.transferNotSettings
      : explainError(error);

  /** Counts the files and codes read: only the last one read is shown. */
  let reads = 0;
  /** While taking over: the button waits. */
  let applying = $state(false);

  /**
   * The browser refused the access asked for the storage locations together with that of
   * settings: one prompt, so it is not known which part was not wanted. The next "Take over"
   * asks only for the storage locations and leaves those settings as they are.
   */
  let withoutAccessSettings = $state(false);
  /**
   * Of the settings the file brings that need access with their value, those whose access
   * the browser holds now: looked at when the preview is made, as the click on "Take over"
   * must ask before it awaits anything.
   */
  let heldHere = $state<ReadonlySet<string>>(new Set());
  /**
   * The settings the browser is asked for access for when taking over: the changes, and a
   * value already in effect here whose access is not held (it would stay on without it).
   */
  const asking = $derived(
    withoutAccessSettings || !incoming ? [] : accessToAsk(incoming.settings, changes, heldHere),
  );

  /** Whether the browser holds this access (an error counts as not). */
  const holds = (request: AccessRequest) =>
    holdsQuietly((access) => browser.permissions.contains(access), request);

  /** The keys of the settings `file` brings whose access the browser holds. */
  const heldOf = (file: SettingsFile) =>
    keysWithAccess(
      accessNeeded(Object.entries(file.settings).map(([key, to]) => ({ key, to }))),
      holds,
    );

  async function preview(file: SettingsFile) {
    const read = ++reads;
    // Against what is in effect here: a default that is not stored is still in effect. The
    // file is offered only once that is known: before, there is nothing to compare with.
    const found = settingsChanges(await effectivePortableSettings(), file.settings);
    const held = await heldOf(file);
    if (read !== reads) return;
    changes = found;
    heldHere = held;
    incoming = file;
    opened = undefined;
    withoutAccessSettings = false;
    inMessage = undefined;
  }

  /** Away with the preview, also one of a file still being read. */
  function cancel() {
    reads++;
    incoming = undefined;
  }

  async function readFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      await preview(parseSettingsFile(await readPickedFile(file)));
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    }
  }

  async function readCode() {
    try {
      if (!isSetupCode(codeText)) throw new SettingsFileError('not-settings');
      await preview(await fromSetupCode(codeText));
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    }
  }

  /** The sync access, opened with its password before taking over. */
  let opened = $state<SyncAccess | undefined>();

  /**
   * What taking over the access replaces here: the storage location this device syncs with
   * (`where`), or only its key. Undefined when there is nothing to replace.
   */
  let replacing = $state<{ where: string | undefined } | undefined>();
  /**
   * The storage locations that stay set up here while the key here is replaced by another
   * one from the access (#178): those of this device when the access names only a server,
   * and the server here when the access names none.
   */
  let keyStays = $state<string | undefined>();
  /**
   * The storage locations that stay here as they are, used without encryption, while the
   * access (only a Tab-Bat server) brings a key: this device then encrypts there too (#199).
   */
  let encryptsStaying = $state<string | undefined>();
  /**
   * The Tab-Bat server set up here, which stays, while the access brings "None" and the key
   * stays here unused: an encrypted server then gets nothing from this device (#199).
   */
  let noneMeetsServer = $state<string | undefined>();
  /** The address of the Tab-Bat server set up here that the one of the access replaces. */
  let replacingServer = $state<string | undefined>();
  /** The places replaced whose files still need the key here, which another one replaces. */
  let needOldKey = $state<string | undefined>();
  /** The address of the same Tab-Bat server, switched off here, that taking over switches on. */
  let switchingOnServer = $state<string | undefined>();

  /** The storage locations an opened access names, for the preview (never the token). */
  function placesOf(access: SyncAccess): string {
    const targets = connectedTargets(access.sync);
    const places = [
      ...(targets.includes('webdav') && access.sync.url ? [access.sync.url] : []),
      ...(targets.includes('local') ? [t.options.syncLocalShort] : []),
      ...(access.server
        ? [t.options.transferServerPlace(access.server.url, access.server.enabled !== false)]
        : []),
    ];
    return places.length > 0 ? places.join(', ') : access.sync.url || t.options.syncLocalShort;
  }

  async function unlock() {
    if (!incoming) return;
    try {
      const file = incoming;
      const access = await openAccess(file, inPassword);
      opened = access;
      // Looked at again: access may have been given or taken back since the preview.
      const held = await heldOf(file);
      if (incoming === file) heldHere = held;
      const own = await syncSetting.getValue();
      const ownServer = await serverSetting.getValue();
      const targets = connectedTargets(own);
      const ownPlaces = [
        ...(targets.includes('webdav') && own.url ? [own.url] : []),
        ...(targets.includes('local') ? [t.options.syncLocalShort] : []),
      ];
      const keyHere = await loadSyncKey();
      const fileLocation = namesFileLocation(access);
      replacing =
        fileLocation && (ownPlaces.length > 0 || keyHere)
          ? { where: ownPlaces.join(', ') || undefined }
          : undefined;
      const server = serverTakeover(ownServer, access.server);
      replacingServer = server.kind === 'replace' ? server.from : undefined;
      switchingOnServer = server.kind === 'switch-on' ? server.server.url : undefined;
      // A key from the file other than the one here: the places that stay need to know.
      const otherKey =
        access.key !== undefined &&
        keyHere !== undefined &&
        (await exportRaw(keyHere).then(
          (raw) => !raw || toBase64(raw) !== access.key,
          () => true,
        ));
      // The same address stays the same place; one used without encryption needs no key.
      const replaced = [
        ...(fileLocation && own.encryption !== 'none'
          ? ownPlaces.filter((place) => place !== access.sync.url)
          : []),
        ...(server.kind === 'replace' && ownServer.server && server.from !== access.server?.url
          ? [
              t.options.transferServerPlace(
                ownServer.server.url,
                ownServer.server.enabled !== false,
              ),
            ]
          : []),
      ];
      needOldKey = otherKey && replaced.length > 0 ? replaced.join(', ') : undefined;
      // From "None" to the access's key: the places that stay are plain, not "encrypted with
      // the old key"; they get sealed files their devices without encryption cannot read.
      const fromNone = own.encryption === 'none' && access.key !== undefined;
      encryptsStaying =
        fromNone && !fileLocation && ownPlaces.length > 0 ? ownPlaces.join(', ') : undefined;
      noneMeetsServer =
        fileLocation &&
        access.sync.encryption === 'none' &&
        own.encryption !== 'none' &&
        keyHere !== undefined &&
        !access.server &&
        ownServer.server
          ? ownServer.server.url
          : undefined;
      const staying = [
        ...(fileLocation || fromNone ? [] : ownPlaces),
        ...(!access.server && ownServer.server
          ? [
              t.options.transferServerPlace(
                ownServer.server.url,
                ownServer.server.enabled !== false,
              ),
            ]
          : []),
      ];
      keyStays = otherKey && staying.length > 0 ? staying.join(', ') : undefined;
      if (!fileLocation && otherKey && !keyStays) replacing = { where: undefined };
      inMessage = undefined;
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    }
  }

  /**
   * Takes over. The access to the WebDAV and server addresses, and the one settings need when
   * on (the page text search: all pages), is asked for in one prompt first thing in the click:
   * browsers (Firefox strictly) allow it only right in it, not after a wait. Nothing is
   * awaited before it, so what is granted already is asked for again (granted at once).
   */
  async function apply() {
    const url = opened?.sync.url;
    // A server switched off in the access is set up without asking: its switch asks when on.
    const server = opened?.server?.enabled !== false ? opened?.server?.url : undefined;
    // As when connecting by hand: an address someone else may read along asks first. The
    // click on the dialog's button lets the browser ask for access right after.
    if (
      [url, server].some((address) => address && insecureUrl(address)) &&
      !(await confirmAction({
        title: t.options.insecureTitle,
        text: t.options.insecureConfirm,
        action: t.options.insecureAction,
        danger: true,
      }))
    ) {
      return;
    }
    // Plain keys and fresh requests, never the page's state proxies (Chrome refuses those).
    const settings = asking.map(({ key, access }) => ({ key, access }));
    let sending: AccessRequest | 'unreadable' | undefined;
    let permission: Promise<boolean>;
    try {
      const origins = [
        ...(url ? [accessOriginOf(url)] : []),
        ...(server ? [accessOriginOf(server)] : []),
      ];
      // Firefox: with the consent to send browsing activity, in the same prompt.
      sending = origins.length > 0 ? sendingAccess(origins, isFirefox) : undefined;
      // Refused counts as not granted: applying looks at what is held and says so.
      permission = requestQuietly(
        (request) => browser.permissions.request(request),
        joinAccess([...(sending ? [sending] : []), ...settings.map(({ access }) => access)]),
      );
    } catch {
      // ignore: an address from the file that cannot be read gets no access: applying says so.
      sending = 'unreadable';
      permission = Promise.resolve(false);
    }
    void finishApply(
      permission,
      sending,
      settings.map(({ key }) => key),
    );
  }

  /**
   * `sending`: the access the addresses need (unreadable: an address that is none);
   * `asked`: the settings whose access was asked for with it.
   */
  async function finishApply(
    permission: Promise<boolean>,
    sending: AccessRequest | 'unreadable' | undefined,
    asked: AccessSetting[],
  ) {
    // Plain values: Firefox cannot store the page's reactive proxies.
    const file = $state.snapshot(incoming);
    if (!file || applying) return;
    applying = true;
    try {
      if (file.access && !opened) throw new Error(t.options.transferUnlockFirst);
      const access = $state.snapshot(opened);
      // The browser's answer first; what it holds is looked up after.
      await permission;
      // The addresses are looked up whatever the answer: refused, they may still be granted
      // from before (what was refused may have been only the access for a setting); granted
      // is not proof (Firefox was seen to leave part of a joint request out). Without them
      // nothing is taken over, as before.
      if (sending === 'unreadable' || (sending && !(await holds(sending)))) {
        if (sending !== 'unreadable' && asked.length > 0) {
          withoutAccessSettings = true;
          throw new Error(t.options.transferAccessRefused(asked.map(accessSettingName)));
        }
        throw new Error(isFirefox ? t.options.syncNoAccessFirefox : t.options.syncNoAccess);
      }
      // A setting that needs access is taken over only with it, looked up in the browser
      // (asked for in the click or granted before; a request answered as granted is not
      // proof). Without, it stays as it is here (one already on stays on, and its
      // section says the access is missing); everything else is taken over.
      const needing = accessNeeded(Object.entries(file.settings).map(([key, to]) => ({ key, to })));
      const allowed = await keysWithAccess(needing, holds);
      // Only what changes, against the values as they are now (the preview may be older than
      // a change made since); the rest stays as it is, and defaults stay defaults.
      const all = settingsChanges(await effectivePortableSettings(), file.settings);
      const leftOut = accessNeeded(all)
        .map(({ key }) => key)
        .filter((key) => !allowed.has(key));
      const now = all.filter((change) => !(leftOut as string[]).includes(change.key));
      if (now.length > 0) {
        await browser.storage.local.set(
          Object.fromEntries(now.map((change) => [change.key, change.to])),
        );
      }
      if (access) {
        if (access.key) {
          // With the key check that fits it, from the access or the one here (the same key);
          // one of the key before never stays with a new one.
          const key = await importRaw(fromBase64(access.key));
          // The same key keeps what belongs to it here, also what is still to be done for it.
          if (!(await saveSameKey(key))) {
            const check = await fittingCheck(key, [access.keyCheck, await loadKeyCheck()]);
            await saveSyncKey(key, check);
          }
        }
        // A local folder has to be chosen again here; everything else comes along. Only a
        // server in the access: WebDAV and the folder here stay as they are.
        await syncSetting.setValue(syncAfterTakeover(await syncSetting.getValue(), access));
        // As connecting it in its section: address, token and the switch. Decided on the
        // server set up here now (the preview may be older); the same one stays as it is,
        // switched on when the access has it on (never switched off), another one was named
        // in the preview. An access without a server leaves this device's own as it is.
        const server = serverTakeover(await serverSetting.getValue(), access.server);
        if (server.kind !== 'none') {
          await serverSetting.setValue({ server: server.server });
          // ignore: the background syncs on its own schedule anyway.
          void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
        }
      }
      // Said last, after everything is written; nothing written is not "taken over", and
      // what was left out is named.
      const done = access
        ? access.key || access.sync.encryption === 'none'
          ? t.options.transferAppliedWithAccess
          : t.options.transferAppliedNoKey
        : now.length > 0
          ? t.options.transferApplied
          : leftOut.length > 0
            ? undefined
            : t.options.transferNoChanges;
      inMessage = {
        text: [
          done,
          leftOut.length > 0 ? t.options.transferLeftOut(leftOut.map(accessSettingName)) : '',
        ]
          .filter(Boolean)
          .join(' '),
        ...(access ? { setUp: true } : {}),
      };
      incoming = undefined;
      opened = undefined;
      codeText = inPassword = '';
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    } finally {
      applying = false;
    }
  }
</script>

<p class="intro">{t.options.transferInIntro}</p>
<div class="buttons">
  <label class="file">
    {t.options.transferChooseFile}
    <input type="file" accept=".json,application/json" onchange={readFile} />
  </label>
</div>
<label class="field">
  {t.options.transferCode}
  <textarea rows="3" placeholder="TBS1-…" bind:value={codeText}></textarea>
</label>
<div class="buttons">
  <button class="btn" type="button" disabled={!codeText.trim()} onclick={readCode}>
    {t.options.transferCheck}
  </button>
</div>
{#if incoming}
  <!-- What the file brings, with addresses: not for the search. -->
  <div class="preview" data-no-search>
    {#if changes.length === 0}
      <p class="hint">{t.options.transferNoChanges}</p>
    {:else}
      <p>{t.options.transferChanges(changes.length)}</p>
      <SettingsChanges {changes} />
    {/if}
    {#if asking.length > 0}
      <p>{t.options.transferAsksAccess(asking.map(({ key }) => accessSettingName(key)))}</p>
    {/if}
    {#if incoming.access && !opened}
      <p>{t.options.transferHasAccess}</p>
      <label class="field">
        {t.options.transferPassword}
        <input type="password" autocomplete="current-password" bind:value={inPassword} />
      </label>
      <div class="buttons">
        <button class="btn" type="button" disabled={!inPassword} onclick={() => void unlock()}>
          {t.options.transferUnlock}
        </button>
      </div>
    {:else if opened}
      <p>
        {t.options.transferAccessOpened(
          placesOf(opened),
          opened.sync.encryption === 'none' ? 'none' : opened.key ? 'key' : 'missing',
        )}
      </p>
      {#if replacing}
        <p><strong>{t.options.transferReplacesAccess(replacing.where)}</strong></p>
      {/if}
      {#if keyStays}
        <p><strong>{t.options.transferKeyStays(keyStays)}</strong></p>
      {/if}
      {#if encryptsStaying}
        <p><strong>{t.options.transferEncryptsStaying(encryptsStaying)}</strong></p>
      {/if}
      {#if noneMeetsServer}
        <p><strong>{t.options.transferNoneMeetsServer(noneMeetsServer)}</strong></p>
      {/if}
      {#if replacingServer}
        <p><strong>{t.options.transferReplacesServer(replacingServer)}</strong></p>
      {/if}
      {#if needOldKey}
        <p><strong>{t.options.transferNeedOldKey(needOldKey)}</strong></p>
      {/if}
      {#if switchingOnServer}
        <p>{t.options.transferSwitchesOnServer(switchingOnServer)}</p>
      {/if}
    {/if}
    <div class="buttons">
      <button
        class="btn"
        type="button"
        disabled={applying || (Boolean(incoming.access) && !opened)}
        onclick={() => void apply()}
      >
        {t.options.transferApply}
      </button>
      <button class="btn" type="button" onclick={cancel}>
        {t.common.cancel}
      </button>
    </div>
  </div>
{/if}
<!-- Always there, so that screen readers hear what taking over did when it is filled. -->
<p class="message" class:error={inMessage?.error} role="status">{inMessage?.text ?? ''}</p>
{#if inMessage?.setUp}
  <ListsArriveHint />
{/if}

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .message.error {
    color: var(--danger);
  }

  textarea {
    width: 100%;
    max-width: 32rem;
  }

  textarea {
    font-family: ui-monospace, monospace;
    font-size: 0.85em;
  }

  .file {
    display: inline-block;
    margin: 0;
    padding: 0.25rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .file:hover {
    background: var(--row-hover);
  }

  .file input {
    display: none;
  }

  .preview {
    margin-top: 0.75rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--accent);
    border-radius: 6px;
  }
</style>
