<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { isFirefox } from '@/lib/platform';
  import { openLoadSetting, type OpenLoadMode } from '@/lib/settings';
  import { save } from './save.svelte';

  /** A saved window opens with every tab loaded, or only its active one. */
  let openLoad = $state<OpenLoadMode>(openLoadSetting.fallback);
  let loaded = $state(false);
  void openLoadSetting.getValue().then((mode) => {
    openLoad = mode;
    loaded = true;
  });
  openLoadSetting.watch((mode) => (openLoad = mode));
</script>

{#if loaded}
  <fieldset>
    <legend>{t.options.openLoadLegend}</legend>
    <label>
      <input
        type="radio"
        name="open-load"
        checked={openLoad === 'load'}
        onchange={() => save(openLoadSetting.setValue((openLoad = 'load')))}
      />
      <span>{t.options.openLoadAll}<DefaultChoice setting="openLoad" value="load" /></span>
      <span class="hint">{t.options.openLoadAllHint}</span>
    </label>
    <label>
      <input
        type="radio"
        name="open-load"
        checked={openLoad === 'unloaded'}
        onchange={() => save(openLoadSetting.setValue((openLoad = 'unloaded')))}
      />
      <span>{t.options.openUnloaded}<DefaultChoice setting="openLoad" value="unloaded" /></span>
      <span class="hint">{t.options.openUnloadedHint}</span>
      <!-- Chrome opens a tab only loaded; it is unloaded right after (see opening.ts). -->
      {#if !isFirefox}
        <span class="hint">{t.options.openUnloadedChrome}</span>
      {/if}
    </label>
  </fieldset>
{/if}
