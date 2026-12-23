<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { CLEANUP_INTERVALS, cleanupIntervalSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** How often the clean-up suggests old tabs. */
  let cleanupInterval = $state(cleanupIntervalSetting.fallback);
  void cleanupIntervalSetting.getValue().then((days) => (cleanupInterval = days));
  follow(cleanupIntervalSetting, (days) => (cleanupInterval = days));
</script>

<label class="field">
  {t.options.cleanupSuggest}
  <select
    value={cleanupInterval}
    onchange={(event) => {
      cleanupInterval = Number(event.currentTarget.value);
      void save(cleanupIntervalSetting.setValue(cleanupInterval));
    }}
  >
    {#each CLEANUP_INTERVALS as days (days)}
      <option value={days}>{t.options.cleanupInterval(days)}</option>
    {/each}
  </select>
  <DefaultHint
    setting="cleanupInterval"
    label={(days) => t.options.cleanupInterval(Number(days))}
  />
</label>
