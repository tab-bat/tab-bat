<script lang="ts">
  /**
   * The sync's state in the tree window's head: a small dot, green when it went
   * through (with when), a ring while a round runs, a red "!" with the problem of each storage
   * location (also while it is tried again); a click opens the storage settings. Nothing when
   * no place is set up. A problem that comes or goes is said to screen readers, a round that
   * only ran is not.
   */
  import { intlLocale, t } from '@/lib/i18n';
  import { openOptions } from '@/lib/options-link';
  import { clockText } from '@/lib/relative-time';
  import {
    serverSetting,
    syncSetting,
    syncStatusSetting,
    type ServerConfig,
    type SyncSettings,
    type SyncStatus,
  } from '@/lib/settings';
  import {
    hasPlaces,
    syncAnnouncement,
    syncNeedsAttention,
    syncProblemKey,
    syncProblemLines,
    syncState,
    syncStateLine,
    type SyncState,
  } from '@/lib/sync/sync-state';

  /** Ticks now and then: a round marked as running is not believed for ever. */
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 30_000);
    return () => clearInterval(timer);
  });

  let status = $state<SyncStatus>({});
  let settings = $state<SyncSettings | undefined>();
  let rooms = $state<ServerConfig>({});
  /** Whether the status was read once: the first read is not news. */
  let read = $state(false);
  void syncStatusSetting.getValue().then((value) => {
    status = value;
    read = true;
  });
  syncStatusSetting.watch((value) => {
    status = value;
    read = true;
    now = Date.now();
  });
  void syncSetting.getValue().then((value) => (settings = value));
  syncSetting.watch((value) => (settings = value));
  void serverSetting.getValue().then((value) => (rooms = value));
  serverSetting.watch((value) => (rooms = value));

  // Before the sync setting is read, only a server counts.
  const known = $derived(settings ?? syncSetting.fallback);
  const places = $derived(hasPlaces(known, rooms));

  const shown = $derived(syncState(status, 'all', now));
  // The toolbar icon's "!" asks the same (src/lib/toolbar-badge.ts).
  const problem = $derived(syncNeedsAttention(status, known, rooms, now));

  const title = $derived.by(() => {
    const at = Date.now();
    switch (shown.kind) {
      case 'idle':
        return shown.lastSync === undefined
          ? t.tree.syncOkNever
          : t.tree.syncOk(clockText(shown.lastSync, at, intlLocale()));
      case 'syncing':
        return t.tree.syncRunning;
      default:
        // The toolbar icon's tooltip says the same lines.
        return t.tree.syncError(syncProblemLines(status, known, rooms, at, intlLocale()));
    }
  });

  /**
   * What the live region says: a problem that came or went, never the same twice in a row. A
   * problem is said with its places, as the tooltip's lines name them; so is another place
   * that starts failing while the first keeps failing (all together's state stays the same).
   */
  let said = $state('');
  let before: SyncState | undefined;
  let problemsBefore: string | undefined;
  $effect(() => {
    if (!read || !places) return;
    const news = syncAnnouncement(before, shown);
    const problems = problem ? syncProblemKey(status, known, rooms) : '';
    const otherProblems = problemsBefore !== undefined && problems !== problemsBefore;
    before = shown;
    problemsBefore = problems;
    const at = Date.now();
    if (problem && (news || otherProblems)) {
      said = syncProblemLines(status, known, rooms, at, intlLocale()).join('\n');
    } else if (news) {
      said = syncStateLine(news, at, intlLocale());
    }
  });
</script>

{#if places}
  <button
    type="button"
    class="sync-badge"
    class:error={problem}
    class:syncing={shown.kind === 'syncing'}
    {title}
    aria-label={title}
    onclick={() => void openOptions('sync')}
  >
    <!-- Not by colour alone: a problem shows as a "!", larger than the dot; a round as a ring. -->
    <span class="dot" aria-hidden="true">{problem ? '!' : ''}</span>
  </button>
{/if}
<span class="sr-only" role="status">{said}</span>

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

  .syncing .dot {
    box-sizing: border-box;
    border: 2px solid var(--open);
    background: transparent;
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

  /* Forced colors drop the background: the dot of a sync that is well would be gone. */
  @media (forced-colors: active) {
    .sync-badge:not(.syncing, .error) .dot {
      forced-color-adjust: none;
      background: ButtonText;
    }
  }
</style>
