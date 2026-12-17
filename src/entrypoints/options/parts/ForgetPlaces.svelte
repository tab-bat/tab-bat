<script lang="ts">
  import { tick } from 'svelte';
  import { explainError } from '@/lib/errors';
  import { t } from '@/lib/i18n';
  import { serverSetting, syncSetting, type ServerConfig, type SyncSettings } from '@/lib/settings';
  import { codeFromBytes, exportRaw } from '@/lib/sync/format';
  import { knownPlaces } from '@/lib/sync/forget';
  import { loadSyncFolder, loadSyncKey } from '@/lib/sync/keystore';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import CopyText from '@/lib/ui/CopyText.svelte';
  import { focusIfLost } from '@/lib/ui/focus';
  import { forgetName, sendForget } from '../forget-place';
  import { follow } from '../follow';
  import { whenShown } from '../shown.svelte';

  /**
   * "Forget all storage locations …" (#172), at the end of Data and devices: each one as its
   * own "Forget this storage location …" does. The key stays unless the box is ticked, which
   * first shows the key (or says where it is), with a warning.
   */
  let sync = $state.raw<SyncSettings>(syncSetting.fallback);
  let server = $state.raw<ServerConfig>({});
  let folderName = $state<string | undefined>();
  let hasKey = $state(false);

  /** Only while the section is open: the search across the settings reads no key. */
  let reading = false;

  /** The storage settings, the folder and the key, read again when the settings change. */
  function load(): Promise<unknown> {
    return Promise.all([
      syncSetting.getValue().then((value) => (sync = value)),
      serverSetting.getValue().then((value) => (server = value)),
      ...(reading ? loadKept() : []),
    ]);
  }
  const loadKept = () => [
    // ignore: not readable: no folder counted, its storage location then shows by its setting.
    loadSyncFolder()
      .then((handle) => (folderName = handle?.name))
      .catch(() => undefined),
    // ignore: not readable: no key counted, the box to remove it is not offered.
    loadSyncKey()
      .then((key) => (hasKey = key !== undefined))
      .catch(() => undefined),
  ];
  void load();
  whenShown(() => {
    reading = true;
    void Promise.all(loadKept());
    return () => (reading = false);
  });
  follow(syncSetting, load);
  follow(serverSetting, load);

  const known = $derived(knownPlaces(sync, server, folderName !== undefined));

  let withKey = $state(false);
  /** The key as shown before it may go; undefined when it cannot be shown here. */
  let shownKey = $state<string | undefined>();
  let busy = $state(false);
  let message = $state<{ text: string; error?: boolean } | undefined>();
  /** The status line, where the focus goes when the button it was on is disabled. */
  let said = $state<HTMLElement>();

  /** Ticking the box shows the key first, or says where to find it. */
  async function tickKey(on: boolean) {
    withKey = on;
    shownKey = undefined;
    if (!on || sync.encryption !== 'key') return;
    try {
      const key = await loadSyncKey();
      const raw = key ? await exportRaw(key) : undefined;
      if (raw) shownKey = codeFromBytes(raw);
    } catch {
      // ignore: not readable: the box says where the key is found instead.
    }
  }

  async function forgetAll() {
    const places = known;
    const names = places
      .map((place) =>
        forgetName(place, {
          webdavUrl: sync.url,
          ...(server.server ? { serverUrl: server.server.url } : {}),
          folderName,
        }),
      )
      .join(', ');
    const key = withKey && hasKey;
    const yes = await confirmAction({
      title: t.options.forgetAllTitle,
      text: t.options.forgetAllText(names, key),
      action: t.options.forgetAllAction,
      danger: true,
    });
    if (!yes) return;
    message = undefined;
    busy = true;
    try {
      await sendForget([...places], key);
      message = { text: t.options.forgetAllDone(key) };
      withKey = false;
      shownKey = undefined;
      await load();
    } catch (error) {
      message = { text: t.options.forgetFailed(explainError(error)), error: true };
    } finally {
      busy = false;
    }
    await tick();
    focusIfLost(said);
  }

  /**
   * The key alone, once no storage location is left (each forgotten in its section): the
   * question decision 0007 puts here, after the key was shown as for "Forget all".
   */
  async function forgetKey() {
    const yes = await confirmAction({
      title: t.options.forgetKeyTitle,
      text: t.options.forgetKeyText,
      action: t.options.forgetKeyAction,
      danger: true,
    });
    if (!yes) return;
    message = undefined;
    busy = true;
    try {
      await sendForget([], true);
      message = { text: t.options.forgetKeyDone };
      withKey = false;
      shownKey = undefined;
      await load();
    } catch (error) {
      message = { text: t.options.forgetFailed(explainError(error)), error: true };
    } finally {
      busy = false;
    }
    // The button it was on is gone with the key: the focus goes to what was said.
    await tick();
    focusIfLost(said);
  }
</script>

<p class="intro">{t.options.forgetAllIntro}</p>
{#if known.length === 0}
  <p class="hint">{t.options.forgetAllNone}</p>
{/if}
{#if hasKey}
  <label class="pick">
    <input
      type="checkbox"
      checked={withKey}
      onchange={(event) => void tickKey(event.currentTarget.checked)}
    />
    {t.options.forgetAllKey}
  </label>
  {#if withKey}
    <div class="key">
      {#if shownKey}
        <p>{t.options.forgetAllKeyShown}</p>
        <code>{shownKey}</code>
        <CopyText text={shownKey} label={t.options.syncCopy} />
      {:else if sync.encryption === 'passphrase'}
        <p>{t.options.forgetAllKeyPassphrase}</p>
      {:else}
        <p>{t.options.forgetAllKeyNotShown} {t.options.keyWhere}</p>
      {/if}
      <p class="warning">{t.options.forgetAllKeyWarning}</p>
    </div>
  {/if}
{/if}
<div class="buttons">
  {#if known.length === 0 && hasKey}
    <button
      type="button"
      class="btn btn-danger"
      disabled={busy || !withKey}
      onclick={() => void forgetKey()}
    >
      {t.options.forgetKeyOnly}
    </button>
  {:else}
    <button
      type="button"
      class="btn btn-danger"
      disabled={busy || known.length === 0}
      onclick={() => void forgetAll()}
    >
      {t.options.forgetAll}
    </button>
  {/if}
</div>
<!-- Always there, so that screen readers hear it when it is filled. -->
<p class="message" class:error={message?.error} role="status" tabindex="-1" bind:this={said}>
  {message?.text ?? ''}
</p>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .pick {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }

  .key {
    margin: 0.5rem 0;
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--danger);
    border-radius: 6px;
  }

  .key p {
    margin: 0 0 0.4rem;
  }

  .key code {
    display: block;
    margin: 0.4rem 0;
    font-size: 1.05em;
    word-break: break-all;
    user-select: all;
  }

  .warning,
  .error {
    color: var(--danger);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
