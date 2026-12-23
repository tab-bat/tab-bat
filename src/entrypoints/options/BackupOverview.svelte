<script lang="ts">
  import { backupAge, backupLines, type BackupLine } from '@/lib/backup-overview';
  import { intlLocale, t } from '@/lib/i18n';
  import { agoText } from '@/lib/relative-time';
  import {
    downloadBackupErrorSetting,
    downloadBackupKeepSetting,
    downloadBackupLastSetting,
    downloadBackupSetting,
    serverSetting,
    syncSetting,
    syncStatusSetting,
    syncTargets,
  } from '@/lib/settings';
  import { readBackupInfos } from '@/lib/storage/read';
  import { loadSyncFolder } from '@/lib/sync/keystore';
  import { follow } from './follow';
  import { whenShown } from './shown.svelte';

  /**
   * Where the backups are (replaces the "Protected against" ticks): one line per kind of
   * copy with the time of its last backup, from what Tab-Bat already notes.
   */
  let lines = $state<BackupLine[]>([]);
  let browserRead = $state(true);
  let now = $state(Date.now());

  /** Only while the section is open. */
  let read = false;

  async function load() {
    const [infos, mode, last, error, keep, sync, rooms, status, folder] = await Promise.all([
      // ignore: not readable: the line says so instead of a count.
      readBackupInfos().catch(() => undefined),
      downloadBackupSetting.getValue(),
      downloadBackupLastSetting.getValue(),
      downloadBackupErrorSetting.getValue(),
      downloadBackupKeepSetting.getValue(),
      syncSetting.getValue(),
      serverSetting.getValue(),
      syncStatusSetting.getValue(),
      // ignore: no folder known: the line goes without its name.
      loadSyncFolder().catch(() => undefined),
    ]);
    const server = rooms.server && rooms.server.enabled !== false ? rooms.server.url : undefined;
    browserRead = infos !== undefined;
    now = Date.now();
    lines = backupLines({
      browserBackups: infos,
      download: { mode, last, error, keep },
      targets: syncTargets(sync),
      ...(sync.url ? { webdavUrl: sync.url } : {}),
      ...(folder?.name ? { folderName: folder.name } : {}),
      ...(server ? { serverUrl: server } : {}),
      status,
    });
  }
  for (const item of [
    downloadBackupSetting,
    downloadBackupLastSetting,
    downloadBackupErrorSetting,
    downloadBackupKeepSetting,
    syncSetting,
    serverSetting,
    syncStatusSetting,
  ]) {
    follow<unknown>(item, () => {
      if (read) void load();
    });
  }
  whenShown(() => {
    read = true;
    void load();
    // The backups in this browser are made in the background: read again now and then.
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      read = false;
      clearInterval(timer);
    };
  });

  const placeName = (line: BackupLine) =>
    line.kind === 'browser'
      ? t.options.lineBrowser
      : line.kind === 'download'
        ? t.options.lineDownload
        : line.kind === 'webdav'
          ? t.options.lineWebdav(line.name)
          : line.kind === 'local'
            ? t.options.lineLocal(line.name)
            : t.options.lineServer(line.name);

  function timeText(at: number): string {
    const age = backupAge(at, now);
    const clock = new Intl.DateTimeFormat(intlLocale(), { timeStyle: 'short' }).format(at);
    if (age.unit === 'minutes') return agoText(at, now, intlLocale());
    if (age.unit === 'today') return t.options.backupToday(clock);
    if (age.unit === 'yesterday') return t.options.backupYesterday(clock);
    return new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium' }).format(at);
  }

  const stateText = (line: BackupLine) =>
    [
      line.failed
        ? t.options.backupFailed
        : line.last
          ? timeText(line.last)
          : t.options.backupNever,
      ...(line.failed && line.last ? [timeText(line.last)] : []),
      ...(line.kept !== undefined
        ? [
            line.keptAtMost
              ? t.options.backupsKeptAtMost(line.kept)
              : t.options.backupsKeptCount(line.kept),
          ]
        : []),
    ].join(' · ');
</script>

<div class="overview">
  <h3>{t.options.backupOverview}</h3>
  <ul data-no-search>
    {#each lines as line (line.kind)}
      <li class:failed={line.failed}>
        <span class="where">{placeName(line)}</span>
        <span class="state">{stateText(line)}</span>
      </li>
    {/each}
  </ul>
  {#if !browserRead}
    <p class="hint">{t.options.backupOverviewNotRead}</p>
  {/if}
  <p class="hint">{t.options.backupOverviewHint}</p>
</div>

<style>
  .overview {
    margin: 0.5rem 0 1rem;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    background: var(--bg-raised);
  }

  h3 {
    margin: 0 0 var(--space-1);
    font-size: 1rem;
  }

  ul {
    margin: 0 0 var(--space-2);
    padding: 0;
    list-style: none;
  }

  /* Narrow (320 px, large text): the state goes below the place instead of past the page. */
  li {
    display: flex;
    flex-wrap: wrap;
    gap: 0 0.5rem;
    padding: 0.2rem 0;
    border-bottom: 1px solid var(--border);
  }

  li:last-child {
    border-bottom: 0;
  }

  .where {
    flex: 0 1 16rem;
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
  }

  .state {
    color: var(--text-muted);
  }

  .failed .state {
    color: var(--danger);
  }
</style>
