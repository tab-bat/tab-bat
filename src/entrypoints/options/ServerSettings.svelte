<script lang="ts">
  import { explainError } from '@/lib/errors';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { followStored } from '@/lib/ui/follow-stored';
  import { t } from '@/lib/i18n';
  import { TabBatServer } from '@/lib/shared/server-client';
  import { insecureUrl } from '@/lib/sync/insecure';
  import { sendingAccess } from '@/lib/permissions';
  import { isFirefox } from '@/lib/platform';
  import {
    serverSetting,
    syncSetting,
    syncStatusSetting,
    type ServerConfig,
    type SyncStatus,
  } from '@/lib/settings';
  import { generateKey, keyFromCode, keyMatches, makeKeyCheck } from '@/lib/sync/format';
  import { parseKeyCheck } from '@/lib/sync/connect';
  import { loadKeyCheck, loadSyncKey, saveKeyCheck, saveSyncKey } from '@/lib/sync/keystore';
  import { syncErrorText } from '@/lib/sync/badge';
  import Section from './Section.svelte';
  import { ago, when } from './time';

  let { level = 3 }: { level?: 2 | 3 } = $props();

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
  serverSetting.watch(showStored);
  /** Switched on: set up and not switched off (0.37.2). */
  const on = $derived(Boolean(settings.server) && settings.server?.enabled !== false);
  void syncStatusSetting.getValue().then((value) => (status = value));
  syncStatusSetting.watch((value) => (status = value));
  void syncSetting.getValue().then((value) => (encryption = value.encryption));
  syncSetting.watch((value) => (encryption = value.encryption));
  const loadHasKey = () => void loadSyncKey().then((key) => (hasKey = Boolean(key)));
  loadHasKey();
  // Taking settings over may bring a key; it is saved before the settings are.
  syncSetting.watch(loadHasKey);

  let url = $state('');
  let token = $state('');
  let busy = $state(false);
  let message = $state<{ text: string; error?: boolean } | undefined>();
  let code = $state('');
  let newCode = $state<string | undefined>();

  const fail = (error: unknown) => (message = { text: explainError(error), error: true });

  /** Asks for access right in the click (browsers want that), then checks the server. */
  function connect() {
    message = undefined;
    let origin: string;
    try {
      origin = TabBatServer.originOf(url);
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
      busy = true;
      try {
        const features = await new TabBatServer(url, token).check();
        await serverSetting.setValue({ server: { url, token, enabled: true } });
        // An older server works, but without what came since.
        message = {
          text: features.includes('auth-message')
            ? t.options.serverConnected
            : `${t.options.serverConnected} ${t.options.serverOlder}`,
        };
        // ignore: the background syncs on its own schedule anyway.
        void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
      } catch (error) {
        message = { text: t.options.serverFailed(explainError(error)), error: true };
      } finally {
        busy = false;
      }
    })();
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

  /** The first device: a new key for all places; its code goes to the other devices. */
  async function makeKey() {
    const made = await generateKey();
    const check = JSON.stringify(await makeKeyCheck(made.key, 'code'));
    await saveSyncKey(made.key);
    await saveKeyCheck(check);
    hasKey = true;
    newCode = made.code;
    // ignore: the background syncs on its own schedule anyway.
    void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
  }

  /** Another device: the key of the first one, checked against the server's. */
  async function enterKey() {
    message = undefined;
    try {
      const key = await keyFromCode(code);
      if (!key || !settings.server) throw new Error(t.options.syncWrongKey);
      const api = new TabBatServer(settings.server.url, settings.server.token);
      const check = (await api.get('keycheck.json')) ?? (await loadKeyCheck());
      const parsed = parseKeyCheck(check);
      if (check && !(parsed && (await keyMatches(key, parsed)))) {
        throw new Error(t.options.syncWrongKey);
      }
      await saveSyncKey(key);
      if (check) await saveKeyCheck(check);
      hasKey = true;
      code = '';
      // ignore: the background syncs on its own schedule anyway.
      void browser.runtime.sendMessage({ type: 'sync-now' }).catch(() => undefined);
    } catch (error) {
      fail(error);
    }
  }

  const headStatus = $derived(
    !on
      ? { text: settings.server ? t.options.syncStateOff : t.options.syncStateNotConnected }
      : status.errors?.server
        ? { text: t.options.syncStateError, error: true }
        : {
            text: status.places?.server?.lastSync
              ? `${t.options.syncStateConnected} · ${ago(status.places.server.lastSync)}`
              : t.options.syncStateConnected,
          },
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
  {#if on && status.errors?.server}
    <p class="message error">{syncErrorText(status.errors.server)}</p>
  {/if}
  {#if on && status.places?.server?.liveRefused}
    <p class="hint">{t.options.serverLiveRefused}</p>
  {/if}
  {#if on && encryption !== 'none' && !hasKey}
    <h4>{t.options.serverKey}</h4>
    <p class="hint">{t.options.serverKeyHint}</p>
    <label class="field">
      {t.options.serverKeyLabel}
      <input type="text" placeholder="TBK-…" bind:value={code} />
    </label>
    <div class="buttons">
      <button class="btn" type="button" disabled={!code.trim()} onclick={() => void enterKey()}>
        {t.options.serverKeyEnter}
      </button>
      <button class="btn" type="button" onclick={() => void makeKey()}>
        {t.options.serverKeyMake}
      </button>
    </div>
  {/if}
  {#if newCode}
    <div class="code">
      <p>{t.options.serverKeyText}</p>
      <code>{newCode}</code>
      <button
        class="btn"
        type="button"
        onclick={() => void navigator.clipboard.writeText(newCode!)}
      >
        {t.options.syncCopy}
      </button>
    </div>
  {/if}
  {#if message}
    <p class="message" class:error={message.error}>{message.text}</p>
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

  .message.error {
    color: var(--danger, #c0392b);
  }
</style>
