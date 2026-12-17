<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import SettingMark from '../marks/SettingMark.svelte';
  import { t } from '@/lib/i18n';
  import {
    downloadBackupErrorSetting,
    downloadBackupKeepSetting,
    downloadBackupLastSetting,
    downloadBackupSetting,
  } from '@/lib/settings';
  import { when } from '../time';
  import { giveDownloadsBack } from '../reset';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** A backup into the download folder now and then; asks for the right to it. */
  let downloadBackup = $state<'off' | 'daily' | 'weekly'>('off');
  let downloadBackupKeep = $state(10);
  /** The last download backup, and why the last try failed if it did. */
  let downloadBackupLast = $state<number | null>(null);
  let downloadBackupError = $state<string | null>(null);
  void downloadBackupLastSetting.getValue().then((value) => (downloadBackupLast = value));
  follow(downloadBackupLastSetting, (value) => (downloadBackupLast = value));
  void downloadBackupErrorSetting.getValue().then((value) => (downloadBackupError = value));
  follow(downloadBackupErrorSetting, (value) => (downloadBackupError = value));
  void downloadBackupSetting.getValue().then((value) => (downloadBackup = value));
  void downloadBackupKeepSetting.getValue().then((value) => (downloadBackupKeep = value));
  // Set back elsewhere (a reset of the section): the page follows.
  follow(downloadBackupSetting, (value) => (downloadBackup = value));
  follow(downloadBackupKeepSetting, (value) => (downloadBackupKeep = value));

  /** Switched on: the browser asks for the right to downloads, in this very click. */
  async function chooseDownloadBackup(select: HTMLSelectElement) {
    const value = select.value as 'off' | 'daily' | 'weekly';
    if (value !== 'off') {
      const granted = await browser.permissions
        .request({ permissions: ['downloads'] })
        // ignore: refused counts as not granted: the choice goes back.
        .catch(() => false);
      if (!granted) {
        select.value = downloadBackup;
        return;
      }
    }
    void save(downloadBackupSetting.setValue((downloadBackup = value)));
    // Off: the right to downloads goes back.
    if (value === 'off') await giveDownloadsBack();
  }
</script>

<label class="field">
  <span>
    {t.options.downloadBackup}<SettingMark keys={['downloadBackup', 'downloadBackupKeep']} />
  </span>
  <select
    value={downloadBackup}
    onchange={(event) => void chooseDownloadBackup(event.currentTarget)}
  >
    {#each ['off', 'daily', 'weekly'] as const as value (value)}
      <option {value}>{t.options.downloadBackupChoices[value]}</option>
    {/each}
  </select>
  <span class="hint">{t.options.downloadBackupHint}</span>
  <DefaultHint
    setting="downloadBackup"
    label={(value) => t.options.downloadBackupChoices[value as 'off' | 'daily' | 'weekly']}
  />
</label>
{#if downloadBackup !== 'off'}
  <!-- The last one, and why it failed if it did. -->
  <p class="hint" class:error={downloadBackupError !== null} data-no-search>
    {downloadBackupError !== null
      ? t.options.downloadBackupError(downloadBackupError)
      : downloadBackupLast
        ? t.options.downloadBackupLast(when(downloadBackupLast))
        : t.options.downloadBackupNone}
  </p>
{/if}
{#if downloadBackup !== 'off'}
  <label class="field">
    <span>{t.options.downloadBackupKeep}<SettingMark keys={['downloadBackupKeep']} /></span>
    <input
      type="number"
      min="1"
      max="100"
      value={downloadBackupKeep}
      onchange={(event) => {
        const keep = Math.max(1, Math.min(100, Number(event.currentTarget.value) || 10));
        void save(downloadBackupKeepSetting.setValue((downloadBackupKeep = keep)));
      }}
    />
    <DefaultHint setting="downloadBackupKeep" />
  </label>
{/if}
