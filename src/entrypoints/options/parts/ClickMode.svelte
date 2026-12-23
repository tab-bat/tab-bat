<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { clickModeSetting, type ClickMode } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Double or single click to open. Shown once read, so no wrong choice flashes up. */
  let clickMode = $state<ClickMode>(clickModeSetting.fallback);
  let loaded = $state(false);
  void clickModeSetting.getValue().then((mode) => {
    clickMode = mode;
    loaded = true;
  });
  follow(clickModeSetting, (mode) => (clickMode = mode));
</script>

{#if loaded}
  <fieldset>
    <legend>{t.options.openLegend}</legend>
    <label>
      <input
        type="radio"
        name="click-mode"
        checked={clickMode === 'double'}
        onchange={() => save(clickModeSetting.setValue((clickMode = 'double')))}
      />
      <span>
        {t.options.doubleClick}<DefaultChoice setting="clickMode" value="double" />
      </span>
      <span class="hint">{t.options.doubleClickHint}</span>
    </label>
    <label>
      <input
        type="radio"
        name="click-mode"
        checked={clickMode === 'single'}
        onchange={() => save(clickModeSetting.setValue((clickMode = 'single')))}
      />
      <span>{t.options.singleClick}<DefaultChoice setting="clickMode" value="single" /></span>
      <span class="hint">{t.options.singleClickHint}</span>
    </label>
  </fieldset>
{/if}
