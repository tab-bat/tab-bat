<script lang="ts">
  /**
   * The sync's state in the tree window's head: a small dot, green when it went
   * through (with when), a red "!" with the problem; a click opens the storage settings. Nothing
   * when no place is set up.
   */
  import { intlLocale, t } from '@/lib/i18n';
  import { openOptions } from '@/lib/options-link';
  import {
    serverSetting,
    syncSetting,
    syncStatusSetting,
    syncTargets,
    type ServerConfig,
    type SyncSettings,
    type SyncStatus,
  } from '@/lib/settings';
  import { syncBadge, syncErrorText } from '@/lib/sync/badge';

  let status = $state<SyncStatus>({});
  let settings = $state<SyncSettings | undefined>();
  let rooms = $state<ServerConfig>({});
  void syncStatusSetting.getValue().then((value) => (status = value));
  syncStatusSetting.watch((value) => (status = value));
  void syncSetting.getValue().then((value) => (settings = value));
  syncSetting.watch((value) => (settings = value));
  void serverSetting.getValue().then((value) => (rooms = value));
  serverSetting.watch((value) => (rooms = value));

  const places = $derived(
    (settings !== undefined && syncTargets(settings).length > 0) ||
      (rooms.server !== undefined && rooms.server.enabled !== false),
  );
  const badge = $derived(syncBadge(status, places));

  /** Ticks now and then, so that "2 minutes ago" stays right. */
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  function ago(at: number): string {
    const minutes = Math.round((now - at) / 60000);
    const format = new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' });
    if (minutes < 60) return format.format(-minutes, 'minute');
    if (minutes < 48 * 60) return format.format(-Math.round(minutes / 60), 'hour');
    return format.format(-Math.round(minutes / 1440), 'day');
  }

  const title = $derived(
    badge.state === 'error'
      ? t.tree.syncError((syncErrorText(badge.error) ?? badge.error).replace(/\.$/, ''))
      : badge.state === 'ok'
        ? badge.lastSync
          ? t.tree.syncOk(ago(badge.lastSync))
          : t.tree.syncOkNever
        : '',
  );
</script>

{#if badge.state !== 'off'}
  <button
    type="button"
    class="sync-badge"
    class:error={badge.state === 'error'}
    {title}
    aria-label={title}
    onclick={() => void openOptions('sync')}
  >
    <!-- Not by colour alone: a problem shows as a "!", larger than the dot. -->
    <span class="dot" aria-hidden="true">{badge.state === 'error' ? '!' : ''}</span>
  </button>
{/if}

<style>
  .sync-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.6rem;
    height: 1.6rem;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    cursor: pointer;
  }

  .sync-badge:hover {
    background: var(--row-hover);
  }

  .dot {
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 50%;
    background: var(--open);
  }

  .error .dot {
    display: grid;
    place-items: center;
    width: 1rem;
    height: 1rem;
    background: var(--danger);
    color: var(--on-accent);
    font-size: 0.75rem;
    font-weight: 700;
    line-height: 1;
  }
</style>
