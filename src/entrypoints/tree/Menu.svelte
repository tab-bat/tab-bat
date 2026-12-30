<script lang="ts">
  import { onDestroy } from 'svelte';
  import { menuKeys } from '@/lib/ui/menu-keys';
  import { intlLocale, t } from '@/lib/i18n';
  import { downloadJson, downloadText, fileTimestamp } from '@/lib/download';
  import { toBookmarksHtml } from '@/lib/import/bookmarks';
  import { exportFromBackground, leftOutOfExport } from '@/lib/export';
  import { readBackup } from '@/lib/storage/read';
  import { backupLabel } from '@/lib/storage/backup-label';
  import { backupIntervalSetting } from '@/lib/settings';
  import { pickedMain } from '@/lib/sync/backup-envelope';
  import ImportDialog from './ImportDialog.svelte';
  import LocationBackups from './LocationBackups.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let {
    client,
    openWindowCount,
    onCleanup,
    onDuplicates,
  }: {
    client: TreeClient;
    openWindowCount: number;
    onCleanup: () => void;
    onDuplicates: () => void;
  } = $props();

  /** How long to wait for the backup list before telling the user something is wrong. */
  const BACKUPS_TIMEOUT_MS = 5000;

  let menuOpen = $state(false);
  let backupsTimedOut = $state(false);
  /** The wait for the list of backups; it ends with the view. */
  let backupsTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(backupsTimer));
  /** How often automatic backups are made, for the text of the backups dialog. */
  let backupInterval = $state(backupIntervalSetting.fallback);
  let fileInput: HTMLInputElement;
  let backupsDialog: HTMLDialogElement;
  let importDialog: ImportDialog;
  let locationBackups: LocationBackups;

  const dateFormat = new Intl.DateTimeFormat(intlLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  async function exportTree() {
    menuOpen = false;
    // From the background: with the lists not loaded here, private ones sealed. No
    // answer: no file, never one from the view's own nodes.
    const backup = await exportFromBackground();
    if (!backup) {
      client.notice = t.dialogs.exportFailed;
      return;
    }
    downloadJson(backup, `tab-bat-${fileTimestamp(new Date(backup.createdAt))}.json`);
    // Private lists without their key here are not in it: said, not left out silently.
    const leftOut = leftOutOfExport(backup);
    if (leftOut > 0) client.notice = t.dialogs.exportLeftOut(leftOut);
  }

  /** The tree as a bookmark file; private lists stay out, as they are sealed. */
  async function exportBookmarks() {
    menuOpen = false;
    const backup = await exportFromBackground();
    if (!backup) {
      client.notice = t.dialogs.exportFailed;
      return;
    }
    const stamp = fileTimestamp(new Date(backup.createdAt));
    const html = toBookmarksHtml(backup, {
      title: t.dialogs.bookmarksFolder(stamp),
      archive: t.dialogs.bookmarksArchive,
    });
    downloadText(html, `tab-bat-bookmarks-${stamp}.html`, 'text/html');
  }

  function chooseImportFile() {
    menuOpen = false;
    fileInput.click();
  }

  async function importFile() {
    // Several at once only for a backup in parts: the backup, and its parts beside it.
    const picked = pickedMain([...(fileInput.files ?? [])]);
    fileInput.value = '';
    if (picked) await importDialog.open(...picked);
  }

  function showBackups() {
    menuOpen = false;
    client.backups = undefined;
    backupsTimedOut = false;
    void backupIntervalSetting.getValue().then((minutes) => (backupInterval = minutes));
    client.send({ type: 'list-backups' });
    clearTimeout(backupsTimer);
    backupsTimer = setTimeout(
      () => (backupsTimedOut = client.backups === undefined),
      BACKUPS_TIMEOUT_MS,
    );
    backupsDialog.showModal();
  }

  function showLocationBackups() {
    menuOpen = false;
    void locationBackups.open();
  }

  function backupNow() {
    menuOpen = false;
    client.send({ type: 'backup-now' });
  }

  function linkOpenWindows() {
    menuOpen = false;
    client.send({ type: 'link-open-windows' });
  }

  function saveDiagnostics() {
    menuOpen = false;
    client.saveDiagnostics();
  }

  function openSettings() {
    menuOpen = false;
    void browser.runtime.openOptionsPage();
  }

  function restoreBackup(id: number) {
    backupsDialog.close();
    client.send({ type: 'restore-backup', id });
  }

  /** A stored backup as a file, read from Tab-Bat's database (see storage/read.ts). */
  async function downloadBackup(id: number, createdAt: number) {
    const data = await readBackup(id);
    if (data) downloadJson(data, `tab-bat-${fileTimestamp(new Date(createdAt))}.json`);
  }

  function closeOnOutsideClick(event: MouseEvent) {
    if (!(event.target as Element).closest('.menu')) menuOpen = false;
  }
</script>

<svelte:window onclick={closeOnOutsideClick} />

<div class="menu">
  <button
    type="button"
    class="menu-button"
    aria-label={t.dialogs.menu}
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    onclick={() => (menuOpen = !menuOpen)}
  >
    ⋯
  </button>
  {#if menuOpen}
    <div class="menu-items" role="menu" use:menuKeys={{ onClose: () => (menuOpen = false) }}>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={client.followActive}
        title={t.tree.followTitle}
        onclick={() => {
          menuOpen = false;
          client.setFollowActive(!client.followActive);
        }}
      >
        <span class="check" aria-hidden="true">{client.followActive ? '✓' : ''}</span>{t.tree
          .followMenu}
      </button>
      <hr />
      <button type="button" role="menuitem" onclick={exportTree}>{t.dialogs.export}</button>
      <button
        type="button"
        role="menuitem"
        title={t.dialogs.exportBookmarksTitle}
        onclick={exportBookmarks}
      >
        {t.dialogs.exportBookmarks}
      </button>
      <button type="button" role="menuitem" onclick={chooseImportFile}>{t.dialogs.import}</button>
      <button type="button" role="menuitem" onclick={backupNow}>{t.dialogs.backupNow}</button>
      <button type="button" role="menuitem" onclick={showBackups}>
        {t.dialogs.autoBackupsMenu}
      </button>
      <button type="button" role="menuitem" onclick={showLocationBackups}>
        {t.dialogs.locationBackupsMenu}
      </button>
      <hr />
      <button
        type="button"
        role="menuitem"
        onclick={() => {
          menuOpen = false;
          onCleanup();
        }}
      >
        {t.dialogs.cleanupMenu}
      </button>
      <button
        type="button"
        role="menuitem"
        onclick={() => {
          menuOpen = false;
          onDuplicates();
        }}
      >
        {t.dialogs.duplicatesMenu}
      </button>
      <button type="button" role="menuitem" onclick={openSettings}>{t.dialogs.settingsMenu}</button>
      <hr />
      <!-- For finding a problem: rarely needed, so further down. -->
      <button
        type="button"
        role="menuitem"
        title={t.dialogs.linkOpenWindowsTitle}
        onclick={linkOpenWindows}
      >
        {t.dialogs.linkOpenWindows}
      </button>
      <button type="button" role="menuitem" onclick={saveDiagnostics}>
        {t.dialogs.saveDiagnostics}
      </button>
      <hr />
      <!-- Closing everything, and ending the browser: last, apart from the rest. -->
      <button
        type="button"
        role="menuitem"
        title={t.tree.closeAllTitle}
        disabled={openWindowCount === 0}
        onclick={() => {
          menuOpen = false;
          client.send({ type: 'save-close-all' });
        }}
      >
        {t.tree.closeAll}
      </button>
      <button
        type="button"
        role="menuitem"
        title={t.tree.closeAllQuitTitle}
        onclick={() => {
          menuOpen = false;
          client.send({ type: 'save-close-quit' });
        }}
      >
        {t.tree.closeAllQuit}
      </button>
    </div>
  {/if}
</div>

<input
  bind:this={fileInput}
  type="file"
  accept=".json,application/json,.html,.htm,text/html"
  multiple
  hidden
  onchange={importFile}
/>

<ImportDialog bind:this={importDialog} {client} />
<LocationBackups bind:this={locationBackups} {client} />

<dialog aria-labelledby="menu-title" bind:this={backupsDialog}>
  <h2 id="menu-title">{t.dialogs.autoBackups}</h2>
  <p class="explain">{t.dialogs.backupsExplain(backupInterval)}</p>
  {#if client.backups === undefined && backupsTimedOut}
    <p>{t.dialogs.backupsNoAnswer}</p>
  {:else if client.backups === undefined}
    <p>{t.dialogs.loading}</p>
  {:else if client.backups.length === 0}
    <p>{t.dialogs.noBackups}</p>
  {:else}
    <ul>
      {#each client.backups as backup (backup.id)}
        {@const label = backupLabel(backup)}
        <li>
          <span>
            {dateFormat.format(backup.createdAt)}
            <span class="muted">
              · {t.common.windows(backup.windows)}, {t.common.tabs(backup.tabs)}
              {#if label !== undefined}· {label}{/if}
            </span>
          </span>
          <span class="backup-actions">
            <button
              type="button"
              title={t.dialogs.downloadBackupTitle}
              onclick={() => void downloadBackup(backup.id, backup.createdAt)}
            >
              {t.dialogs.downloadBackup}
            </button>
            <button type="button" onclick={() => restoreBackup(backup.id)}>
              {t.dialogs.restoreBackup}
            </button>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
  <form method="dialog">
    <button type="submit">{t.common.close}</button>
  </form>
</dialog>

<style>
  .menu {
    position: relative;
  }

  button {
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    background: var(--row-hover);
  }

  .menu-button {
    padding: 0.2rem 0.5rem;
    line-height: 1.2;
  }

  .menu-items {
    animation: tab-bat-appear var(--motion) ease-out;
    position: absolute;
    right: 0;
    top: calc(100% + 0.25rem);
    z-index: 2;
    display: flex;
    flex-direction: column;
    min-width: 13rem;
    /* Reachable also in a low window or at 200 %. */
    max-height: calc(100vh - 3rem);
    overflow-y: auto;
    padding: 0.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  .menu-items button {
    padding: 0.35rem 0.6rem;
    border: 0;
    background: none;
    text-align: left;
  }

  .menu-items button:hover:not(:disabled) {
    background: var(--row-hover);
  }

  .menu-items button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .menu-items button:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .menu-items hr {
    width: 100%;
    margin: 0.25rem 0;
    border: 0;
    border-top: 1px solid var(--border);
  }

  /* A toggle shows a box, ticked when on, so that it also shows "off". */
  /* A longer entry wraps beside the box, not under it. */
  .menu-items button:has(> .check) {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .check {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 0.95rem;
    height: 0.95rem;
    border: 1px solid var(--text-muted);
    border-radius: 3px;
    font-size: 0.75rem;
    line-height: 1;
  }

  dialog {
    width: min(26rem, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.05rem;
  }

  .explain,
  .muted {
    color: var(--text-muted);
  }

  .explain {
    margin-top: 0;
    font-size: 0.9em;
  }

  dialog ul {
    max-height: 50vh;
    margin: 0 0 0.75rem;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  dialog li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--border);
  }

  .backup-actions {
    display: flex;
    flex: none;
    gap: 0.4rem;
  }

  dialog li button,
  form button {
    padding: 0.2rem 0.6rem;
  }

  form {
    text-align: right;
  }
</style>
