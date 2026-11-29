<script lang="ts">
  import { downloadJson, fileTimestamp } from '@/lib/download';
  import { t } from '@/lib/i18n';
  import {
    makeSettingsFile,
    portableKeys,
    toSetupCode,
    type SettingsFile,
    type SyncAccess,
  } from '@/lib/portable-settings';
  import { connectedTargets, syncSetting } from '@/lib/settings';
  import { exportRaw, toBase64 } from '@/lib/sync/format';
  import { loadKeyCheck, loadSyncKey } from '@/lib/sync/keystore';

  /** All settings out, as a file or a setup code; the sync access only with a password. */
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
</script>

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
</style>
