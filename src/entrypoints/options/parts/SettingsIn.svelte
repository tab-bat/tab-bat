<script lang="ts">
  import { readPickedFile } from '@/lib/backup';
  import { t } from '@/lib/i18n';
  import {
    fromSetupCode,
    isSetupCode,
    openAccess,
    parseSettingsFile,
    serverTakeover,
    settingsChanges,
    SettingsFileError,
    type SettingsFile,
    type SyncAccess,
  } from '@/lib/portable-settings';
  import {
    connectedTargets,
    effectivePortableSettings,
    serverSetting,
    syncSetting,
  } from '@/lib/settings';
  import { TabBatServer } from '@/lib/shared/server-client';
  import { fromBase64, importRaw } from '@/lib/sync/format';
  import { loadSyncKey, saveKeyCheck, saveSyncKey } from '@/lib/sync/keystore';
  import { insecureUrl } from '@/lib/sync/insecure';
  import { sendingAccess } from '@/lib/permissions';
  import { isFirefox } from '@/lib/platform';
  import { WebDav } from '@/lib/sync/webdav';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import SettingsChanges from '../SettingsChanges.svelte';

  /** Settings in from a file or a setup code: a preview of the changes, then take over. */
  let incoming = $state<SettingsFile | undefined>();
  let codeText = $state('');
  let inPassword = $state('');
  let inMessage = $state<{ text: string; error?: boolean } | undefined>();
  let changes = $state<ReturnType<typeof settingsChanges>>([]);

  const reason = (error: unknown) =>
    error instanceof SettingsFileError
      ? error.reason === 'newer'
        ? t.options.transferNewer
        : error.reason === 'wrong-password'
          ? t.options.transferWrongPassword
          : t.options.transferNotSettings
      : String(error);

  /** Counts the files and codes read: only the last one read is shown. */
  let reads = 0;
  /** While taking over: the button waits. */
  let applying = $state(false);

  async function preview(file: SettingsFile) {
    const read = ++reads;
    // Against what is in effect here: a default that is not stored is still in effect. The
    // file is offered only once that is known: before, there is nothing to compare with.
    const found = settingsChanges(await effectivePortableSettings(), file.settings);
    if (read !== reads) return;
    changes = found;
    incoming = file;
    opened = undefined;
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
  /** The address of the Tab-Bat server set up here that the one of the access replaces. */
  let replacingServer = $state<string | undefined>();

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
      opened = await openAccess(incoming, inPassword);
      const own = await syncSetting.getValue();
      const targets = connectedTargets(own);
      const where =
        targets.includes('webdav') && own.url
          ? own.url
          : targets.includes('local')
            ? t.options.syncLocalShort
            : undefined;
      replacing = where !== undefined || (await loadSyncKey()) ? { where } : undefined;
      const server = serverTakeover(await serverSetting.getValue(), opened.server);
      replacingServer = server.kind === 'replace' ? server.from : undefined;
      inMessage = undefined;
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    }
  }

  /**
   * Takes over. The access to the WebDAV and server addresses is asked for first thing in the
   * click: browsers (Firefox strictly) allow it only right in it, not after a wait.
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
    let permission: Promise<boolean>;
    try {
      const origins = [
        ...(url ? [WebDav.originOf(url)] : []),
        ...(server ? [TabBatServer.originOf(server)] : []),
      ];
      permission =
        origins.length > 0
          ? // Firefox: with the consent to send browsing activity, in the same prompt.
            // ignore: refused counts as not granted: applying says so.
            browser.permissions.request(sendingAccess(origins, isFirefox)).catch(() => false)
          : Promise.resolve(true);
    } catch {
      // ignore: an address from the file that cannot be read gets no access: applying says so.
      permission = Promise.resolve(false);
    }
    void finishApply(permission);
  }

  async function finishApply(permission: Promise<boolean>) {
    // Plain values: Firefox cannot store the page's reactive proxies.
    const file = $state.snapshot(incoming);
    if (!file || applying) return;
    applying = true;
    try {
      if (file.access && !opened) throw new Error(t.options.transferUnlockFirst);
      const access = $state.snapshot(opened);
      if (!(await permission)) {
        throw new Error(isFirefox ? t.options.syncNoAccessFirefox : t.options.syncNoAccess);
      }
      // Only what changes, against the values as they are now (the preview may be older than
      // a change made since); the rest stays as it is, and defaults stay defaults.
      const now = settingsChanges(await effectivePortableSettings(), file.settings);
      if (now.length > 0) {
        await browser.storage.local.set(
          Object.fromEntries(now.map((change) => [change.key, change.to])),
        );
      }
      if (access) {
        if (access.key) {
          await saveSyncKey(await importRaw(fromBase64(access.key)));
          if (access.keyCheck) await saveKeyCheck(access.keyCheck);
        }
        const own = await syncSetting.getValue();
        // A local folder has to be chosen again here; everything else comes along.
        const connected = connectedTargets({ ...own, ...access.sync }).filter(
          (target) => target !== 'local',
        );
        await syncSetting.setValue({
          ...access.sync,
          machineName: own.machineName,
          connected,
          target: connected[0] ?? 'off',
        });
        // As connecting it in its section: address, token and the switch. Decided on the
        // server set up here now (the preview may be older); the same one stays as it is,
        // another one was named in the preview. An access without a server leaves this
        // device's own as it is.
        const server = serverTakeover(await serverSetting.getValue(), access.server);
        if (server.kind !== 'none') {
          await serverSetting.setValue({ server: server.server });
          // ignore: the background syncs on its own schedule anyway.
          void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
        }
      }
      // Said last, after everything is written; nothing written is not "taken over".
      inMessage = {
        text: access
          ? access.key || access.sync.encryption === 'none'
            ? t.options.transferAppliedWithAccess
            : t.options.transferAppliedNoKey
          : now.length > 0
            ? t.options.transferApplied
            : t.options.transferNoChanges,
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
  <div class="preview">
    {#if changes.length === 0}
      <p class="hint">{t.options.transferNoChanges}</p>
    {:else}
      <p>{t.options.transferChanges(changes.length)}</p>
      <SettingsChanges {changes} />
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
      {#if replacingServer}
        <p><strong>{t.options.transferReplacesServer(replacingServer)}</strong></p>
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
{#if inMessage}
  <p class="message" class:error={inMessage.error}>{inMessage.text}</p>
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
