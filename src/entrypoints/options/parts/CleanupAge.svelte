<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { CLEANUP_AGES, cleanupAgeSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** When a tab counts as old for the clean-up. */
  let cleanupAge = $state(cleanupAgeSetting.fallback);
  void cleanupAgeSetting.getValue().then((days) => (cleanupAge = days));
  follow(cleanupAgeSetting, (days) => (cleanupAge = days));
</script>

<label class="field">
  {t.options.cleanupOldAfter}
  <select
    value={cleanupAge}
    onchange={(event) => {
      cleanupAge = Number(event.currentTarget.value);
      void save(cleanupAgeSetting.setValue(cleanupAge));
    }}
  >
    {#each CLEANUP_AGES as days (days)}
      <option value={days}>{t.options.cleanupAge(days)}</option>
    {/each}
  </select>
  <DefaultHint setting="cleanupAge" label={(days) => t.options.cleanupAge(Number(days))} />
</label>
