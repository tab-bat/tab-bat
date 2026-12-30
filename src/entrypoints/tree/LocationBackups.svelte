<script lang="ts">
  import { BACKUPS_KEPT } from '@/lib/limits';
  import { intlLocale, t } from '@/lib/i18n';
  import type { SettingsAnswer } from '@/lib/messages';
  import { syncErrorText } from '@/lib/sync/badge';
  import type { DeviceBackups, LocationBackups, LocationKind } from '@/lib/sync/location-backups';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { openAskingKey } from './envelope-key';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  let dialog: HTMLDialogElement;
  /** What the storage locations hold, once read; nothing of the backups themselves. */
  let locations = $state<LocationBackups[] | undefined>();
  /** Why the list could not be read at all. */
  let failed = $state<string | undefined>();
  /** A backup being opened: the other buttons wait. */
  let busy = $state(false);

  const dateFormat = new Intl.DateTimeFormat(intlLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  function placeLabel(place: LocationKind, name: string | undefined): string {
    if (place === 'webdav') return t.options.lineWebdav(name);
    if (place === 'local') return t.options.lineLocal(name);
    return t.options.lineServer(name);
  }

  const deviceLabel = (device: DeviceBackups) =>
    t.dialogs.locationDevice(device.name, device.self, device.device);
  const deviceOf = (device: DeviceBackups) =>
    t.dialogs.locationDeviceOf(device.name, device.self, device.device);

  /** What reading the storage locations gave, as one line for the live region. */
  const said = $derived.by(() => {
    if (failed !== undefined) return failed;
    if (locations === undefined) return t.dialogs.loading;
    if (locations.length === 0) return t.errors.noPlace;
    const count = locations.reduce(
      (sum, location) =>
        sum + location.devices.reduce((all, device) => all + device.backups.length, 0),
      0,
    );
    return t.dialogs.locationBackupsFound(count);
  });

  /** Opens the dialog and reads the storage locations; each one says what it holds. */
  export async function open() {
    locations = undefined;
    failed = undefined;
    busy = false;
    dialog.showModal();
    const reply = (await browser.runtime
      .sendMessage({ type: 'location-backups' })
      // ignore: no answer: said in the dialog, as for the automatic backups.
      .catch(() => undefined)) as SettingsAnswer<LocationBackups[]> | undefined;
    if (!reply) failed = t.dialogs.backupsNoAnswer;
    else if (!reply.ok) failed = syncErrorText(reply.error);
    else locations = reply.value;
  }

  /**
   * Opens one backup (asking for the key of its storage location if this device has none
   * that fits) and adds its windows, each into its list; nothing is overwritten. One that is
   * not encrypted although its storage location is comes in only after a question.
   */
  async function add(place: LocationKind, device: DeviceBackups, file: string, date: string) {
    if (busy) return;
    busy = true;
    try {
      // From a storage location: its passphrase can be typed too (made with its key check).
      const opened = await openAskingKey(
        (code) =>
          browser.runtime.sendMessage({
            type: 'location-backup-open',
            place,
            device: device.device,
            file,
            ...(code ? { code } : {}),
          }),
        true,
      );
      // The key was asked for and not given: nothing is added, the list stays.
      if (!opened) return;
      if (
        opened.notEncrypted &&
        !(await confirmAction({
          title: t.dialogs.plainBackupTitle,
          text: t.dialogs.plainBackupText(deviceOf(device), date),
          action: t.dialogs.plainBackupAdd,
        }))
      ) {
        return;
      }
      dialog.close();
      client.send({ type: 'import', data: opened.data, target: 'keep' });
    } catch (error) {
      client.notice = syncErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      busy = false;
    }
  }
</script>

<dialog aria-labelledby="location-backups-title" bind:this={dialog}>
  <h2 id="location-backups-title">{t.dialogs.locationBackups}</h2>
  <p class="explain">{t.dialogs.locationBackupsExplain(BACKUPS_KEPT)}</p>
  <!-- Always there, so that screen readers hear when the list arrives or why it did not. -->
  <p class="said" role="status">{said}</p>
  <div class="places" aria-busy={locations === undefined && failed === undefined}>
    {#if failed === undefined && locations !== undefined}
      {#each locations as location, at (location.place)}
        <section aria-labelledby="location-backups-{at}">
          <h3 id="location-backups-{at}">{placeLabel(location.place, location.name)}</h3>
          {#if location.error !== undefined}
            <p class="problem">
              {t.dialogs.locationUnreadable(syncErrorText(location.error) ?? '')}
            </p>
          {/if}
          {#if location.devices.length === 0 && location.error === undefined}
            <p class="muted">{t.dialogs.locationNoBackups}</p>
          {/if}
          {#each location.devices as device (device.device)}
            <h4>{deviceLabel(device)}</h4>
            <ul>
              {#each device.backups as backup (backup.file)}
                {@const date = dateFormat.format(backup.writtenAt)}
                <li>
                  <span>{date}</span>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={t.dialogs.locationBackupAdd(deviceOf(device), date)}
                    onclick={() => void add(location.place, device, backup.file, date)}
                  >
                    {t.dialogs.restoreBackup}
                  </button>
                </li>
              {/each}
            </ul>
          {/each}
        </section>
      {/each}
    {/if}
  </div>
  <form method="dialog">
    <button type="submit">{t.common.close}</button>
  </form>
</dialog>

<style>
  dialog {
    width: min(28rem, calc(100vw - 2rem));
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

  h3 {
    margin: 0.75rem 0 0.25rem;
    font-size: 0.95rem;
  }

  h4 {
    margin: 0.5rem 0 0.15rem;
    font-size: 0.9rem;
    font-weight: 600;
  }

  .explain,
  .muted {
    color: var(--text-muted);
  }

  .explain {
    margin-top: 0;
    font-size: 0.9em;
  }

  .problem {
    margin: 0.25rem 0;
  }

  .said {
    margin: 0 0 0.25rem;
  }

  .places {
    max-height: 55vh;
    margin-bottom: 0.75rem;
    overflow-y: auto;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.3rem 0;
    border-bottom: 1px solid var(--border);
  }

  button {
    min-height: 24px;
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:hover:not(:disabled) {
    background: var(--row-hover);
  }

  button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  form {
    text-align: right;
  }
</style>
