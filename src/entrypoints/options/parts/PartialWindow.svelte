<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { partialWindowSetting, type PartialWindowMode } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** A window with only some of its tabs open: open the rest, or only bring it forward. */
  let partialWindow = $state<PartialWindowMode>(partialWindowSetting.fallback);
  let loaded = $state(false);
  void partialWindowSetting.getValue().then((mode) => {
    partialWindow = mode;
    loaded = true;
  });
  follow(partialWindowSetting, (mode) => (partialWindow = mode));
</script>

{#if loaded}
  <fieldset>
    <legend>{t.options.partialLegend}</legend>
    <label>
      <input
        type="radio"
        name="partial-window"
        checked={partialWindow === 'open-all'}
        onchange={() => save(partialWindowSetting.setValue((partialWindow = 'open-all')))}
      />
      <span>{t.options.openAll}<DefaultChoice setting="partialWindow" value="open-all" /></span>
      <span class="hint">{t.options.openAllHint}</span>
    </label>
    <label>
      <input
        type="radio"
        name="partial-window"
        checked={partialWindow === 'focus'}
        onchange={() => save(partialWindowSetting.setValue((partialWindow = 'focus')))}
      />
      <span>{t.options.focusOnly}<DefaultChoice setting="partialWindow" value="focus" /></span>
      <span class="hint">{t.options.focusOnlyHint}</span>
    </label>
  </fieldset>
{/if}
