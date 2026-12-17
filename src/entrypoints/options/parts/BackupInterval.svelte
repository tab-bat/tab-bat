<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { BACKUP_INTERVALS, backupIntervalSetting } from '@/lib/settings';
  import { intervalLabel } from '../setting-labels';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** How often the automatic backup in this browser is made. */
  let backupInterval = $state(backupIntervalSetting.fallback);
  void backupIntervalSetting.getValue().then((minutes) => (backupInterval = minutes));
  follow(backupIntervalSetting, (minutes) => (backupInterval = minutes));
</script>

<label class="field">
  {t.options.backUp}
  <select
    value={backupInterval}
    onchange={(event) => {
      backupInterval = Number(event.currentTarget.value);
      void save(backupIntervalSetting.setValue(backupInterval));
    }}
  >
    {#each BACKUP_INTERVALS as minutes (minutes)}
      <option value={minutes}>{intervalLabel(minutes)}</option>
    {/each}
  </select>
  <DefaultHint setting="backupInterval" label={(minutes) => intervalLabel(Number(minutes))} />
</label>
