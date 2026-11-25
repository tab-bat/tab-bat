<script lang="ts">
  import { settingsSyncConfig, type SettingsSyncConfig } from '@/lib/background/settings-sync';
  import { readPickedFile } from '@/lib/backup';
  import { downloadJson, fileTimestamp } from '@/lib/download';
  import { t } from '@/lib/i18n';
  import {
    fromSetupCode,
    isSetupCode,
    makeSettingsFile,
    openAccess,
    parseSettingsFile,
    PORTABLE_GROUP_IDS,
    portableKeys,
    settingsChanges,
    changeWarning,
    SettingsFileError,
    toSetupCode,
    type PortableGroup,
    type SettingsFile,
    type SyncAccess,
  } from '@/lib/portable-settings';
  import { connectedTargets, effectivePortableSettings, syncSetting } from '@/lib/settings';
  import { exportRaw, fromBase64, importRaw, toBase64 } from '@/lib/sync/format';
  import { loadKeyCheck, loadSyncKey, saveKeyCheck, saveSyncKey } from '@/lib/sync/keystore';
  import { insecureUrl } from '@/lib/sync/insecure';
  import { WebDav } from '@/lib/sync/webdav';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import Section from './Section.svelte';

  /**
   * Settings to another computer or browser: through the browser's sync (per
   * group), or as a file or setup code, the sync access only with a password.
   */
  let config = $state<SettingsSyncConfig>(settingsSyncConfig.fallback);
  void settingsSyncConfig.getValue().then((value) => (config = value));
  settingsSyncConfig.watch((value) => (config = value));

  const groupTitles: Record<PortableGroup, string> = {
    usage: t.options.usage,
    appearance: t.options.appearance,
    startup: t.options.startup,
    search: t.options.searchHeading,
    backups: t.options.backupsLocal,
    dock: t.options.dockHeading,
    private: t.options.privateHeading,
    cleanup: t.options.cleanup,
  };

  async function setConfig(change: Partial<SettingsSyncConfig>) {
    config = { ...config, ...change };
    await settingsSyncConfig.setValue($state.snapshot(config));
  }

  function toggleGroup(group: PortableGroup, on: boolean) {
    const groups = on
      ? PORTABLE_GROUP_IDS.filter((g) => g === group || config.groups.includes(g))
      : config.groups.filter((g) => g !== group);
    void setConfig({ groups });
  }

  // --- Out: file and setup code ---------------------------------------------------------

  let withAccess = $state(false);
  let password = $state('');
  let passwordAgain = $state('');
  let outMessage = $state<{ text: string; error?: boolean } | undefined>();
  let hasSync = $state(false);
  void syncSetting.getValue().then((value) => (hasSync = connectedTargets(value).length > 0));

  async function currentFile(): Promise<SettingsFile | undefined> {
    outMessage = undefined;
    const stored = await browser.storage.local.get(portableKeys());
    if (!withAccess) return makeSettingsFile(stored);
    if (password.length < 8) {
      outMessage = { text: t.options.transferPasswordShort, error: true };
      return undefined;
    }
    if (password !== passwordAgain) {
      outMessage = { text: t.options.syncPassphraseDiffers, error: true };
      return undefined;
    }
    const { machineName: _own, ...sync } = await syncSetting.getValue();
    void _own;
    const key = await loadSyncKey();
    const raw = key ? await exportRaw(key) : undefined;
    const keyCheck = await loadKeyCheck();
    const access: SyncAccess = {
      sync,
      ...(raw ? { key: toBase64(raw) } : {}),
      ...(raw && keyCheck ? { keyCheck } : {}),
    };
    return makeSettingsFile(stored, { value: access, password });
  }

  async function saveFile() {
    const file = await currentFile();
    if (!file) return;
    downloadJson(file, `tab-bat-settings-${fileTimestamp(new Date(file.createdAt))}.json`);
    outMessage = { text: t.options.transferSaved };
  }

  async function copyCode() {
    const file = await currentFile();
    if (!file) return;
    await navigator.clipboard.writeText(await toSetupCode(file));
    outMessage = { text: t.options.transferCopied };
  }

  // --- In: from a file or a setup code ---------------------------------------------------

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

  async function preview(file: SettingsFile) {
    incoming = file;
    opened = undefined;
    // Against what is in effect here: a default that is not stored is still in effect.
    changes = settingsChanges(await effectivePortableSettings(), file.settings);
    inMessage = undefined;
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

  const show = (value: unknown) => {
    const text = JSON.stringify(value);
    return text === undefined ? '–' : text.length > 40 ? `${text.slice(0, 40)}…` : text;
  };

  /** The sync access, opened with its password before taking over. */
  let opened = $state<SyncAccess | undefined>();

  /**
   * What taking over the access replaces here: the storage location this device syncs with
   * (`where`), or only its key. Undefined when there is nothing to replace.
   */
  let replacing = $state<{ where: string | undefined } | undefined>();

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
      inMessage = undefined;
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    }
  }

  /**
   * Takes over. The access to the WebDAV address is asked for first thing in the click:
   * browsers (Firefox strictly) allow it only right in it, not after a wait.
   */
  async function apply() {
    const url = opened?.sync.url;
    // As when connecting by hand: an address someone else may read along asks first. The
    // click on the dialog's button lets the browser ask for access right after.
    if (
      url &&
      insecureUrl(url) &&
      !(await confirmAction({
        title: t.options.insecureTitle,
        text: t.options.insecureConfirm,
        action: t.options.insecureAction,
      }))
    ) {
      return;
    }
    let permission: Promise<boolean>;
    try {
      permission = url
        ? // ignore: refused counts as not granted: applying says so.
          browser.permissions.request({ origins: [WebDav.originOf(url)] }).catch(() => false)
        : Promise.resolve(true);
    } catch {
      // ignore: an address from the file that cannot be read gets no access: applying says so.
      permission = Promise.resolve(false);
    }
    void finishApply(permission);
  }

  async function finishApply(permission: Promise<boolean>) {
    if (!incoming) return;
    try {
      if (incoming.access && !opened) throw new Error(t.options.transferUnlockFirst);
      // Plain values: Firefox cannot store the page's reactive proxies.
      const access = $state.snapshot(opened);
      if (!(await permission)) throw new Error(t.options.syncNoAccess);
      // Only what changes; the rest stays as it is (and defaults stay defaults).
      // Plain values: Firefox cannot store the page's reactive proxies.
      await browser.storage.local.set(
        Object.fromEntries($state.snapshot(changes).map((change) => [change.key, change.to])),
      );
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
      }
      inMessage = {
        text: access
          ? access.key || access.sync.encryption === 'none'
            ? t.options.transferAppliedWithAccess
            : t.options.transferAppliedNoKey
          : t.options.transferApplied,
      };
      incoming = undefined;
      opened = undefined;
      codeText = inPassword = '';
    } catch (error) {
      inMessage = { text: reason(error), error: true };
    }
  }
</script>

<Section
  id="transfer"
  title={t.options.transfer}
  contains={['transfer-sync', 'transfer-out', 'transfer-in']}
>
  <p class="intro">{t.options.transferIntro}</p>

  <Section
    id="transfer-sync"
    level={3}
    title={t.options.transferSync}
    status={config.enabled || config.own ? { text: t.options.transferSyncOn } : undefined}
  >
    <p class="intro">{t.options.transferSyncIntro}</p>
    <label>
      <input
        type="checkbox"
        checked={config.enabled}
        onchange={(event) => void setConfig({ enabled: event.currentTarget.checked })}
      />
      {t.options.transferSyncBrowser}
    </label>
    <label>
      <input
        type="checkbox"
        checked={config.own ?? false}
        onchange={(event) => void setConfig({ own: event.currentTarget.checked })}
      />
      {t.options.transferSyncOwn}
    </label>
    <p class="hint">{t.options.transferSyncGroups}</p>
    <div class="groups">
      {#each PORTABLE_GROUP_IDS as group (group)}
        <label>
          <input
            type="checkbox"
            class="pick"
            checked={config.groups.includes(group)}
            onchange={(event) => toggleGroup(group, event.currentTarget.checked)}
          />
          {groupTitles[group]}
        </label>
      {/each}
    </div>
  </Section>

  <Section id="transfer-out" level={3} title={t.options.transferOut}>
    <p class="intro">{t.options.transferOutIntro}</p>
    <label>
      <input type="checkbox" bind:checked={withAccess} disabled={!hasSync} />
      {t.options.transferWithAccess}
    </label>
    {#if withAccess}
      <label class="field">
        {t.options.transferPassword}
        <input type="password" autocomplete="new-password" bind:value={password} />
      </label>
      <label class="field">
        {t.options.syncPassphraseAgain}
        <input type="password" autocomplete="new-password" bind:value={passwordAgain} />
        <span class="hint">{t.options.transferPasswordHint}</span>
      </label>
    {/if}
    <div class="buttons">
      <button class="btn" type="button" onclick={saveFile}>{t.options.transferSaveFile}</button>
      <button class="btn" type="button" onclick={copyCode}>{t.options.transferCopyCode}</button>
    </div>
    {#if outMessage}
      <p class="message" class:error={outMessage.error}>{outMessage.text}</p>
    {/if}
  </Section>

  <Section id="transfer-in" level={3} title={t.options.transferIn}>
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
      <button class="btn" type="button" disabled={!codeText.trim()} onclick={readCode}
        >{t.options.transferCheck}</button
      >
    </div>
    {#if incoming}
      <div class="preview">
        {#if changes.length === 0}
          <p class="hint">{t.options.transferNoChanges}</p>
        {:else}
          <p>{t.options.transferChanges(changes.length)}</p>
          <ul>
            {#each changes as change (change.key)}
              <li>
                {groupTitles[change.group]}: <code>{change.key}</code>
                {show(change.from)} → <strong>{show(change.to)}</strong>
                {#if changeWarning(change.key, change.from, change.to)}
                  <!-- Throws something away, asks less, deletes sooner or reads more. -->
                  <span class="loses"
                    >{t.options.transferWarnings[
                      changeWarning(change.key, change.from, change.to)!
                    ]}</span
                  >
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
        {#if incoming.access && !opened}
          <p>{t.options.transferHasAccess}</p>
          <label class="field">
            {t.options.transferPassword}
            <input type="password" autocomplete="current-password" bind:value={inPassword} />
          </label>
          <div class="buttons">
            <button class="btn" type="button" disabled={!inPassword} onclick={() => void unlock()}
              >{t.options.transferUnlock}</button
            >
          </div>
        {:else if opened}
          <p>
            {t.options.transferAccessOpened(
              opened.sync.url || t.options.syncLocalShort,
              opened.sync.encryption === 'none' ? 'none' : opened.key ? 'key' : 'missing',
            )}
          </p>
          {#if replacing}
            <p><strong>{t.options.transferReplacesAccess(replacing.where)}</strong></p>
          {/if}
        {/if}
        <div class="buttons">
          <button
            class="btn"
            type="button"
            disabled={Boolean(incoming.access) && !opened}
            onclick={() => void apply()}>{t.options.transferApply}</button
          >
          <button class="btn" type="button" onclick={() => (incoming = undefined)}
            >{t.common.cancel}</button
          >
        </div>
      </div>
    {/if}
    {#if inMessage}
      <p class="message" class:error={inMessage.error}>{inMessage.text}</p>
    {/if}
  </Section>
</Section>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 0 1rem;
  }

  .groups label {
    margin: 0.15rem 0;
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

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .preview {
    margin-top: 0.75rem;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--accent);
    border-radius: 6px;
  }

  .preview ul {
    margin: 0.3rem 0;
    padding-left: 1.2rem;
    font-size: 0.9em;
  }

  .loses {
    color: var(--danger);
    font-weight: 600;
  }

  .message.error {
    color: var(--danger);
  }
</style>
