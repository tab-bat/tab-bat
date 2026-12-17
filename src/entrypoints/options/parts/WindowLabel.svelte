<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { windowLabelSetting } from '@/lib/settings';
  import { WINDOW_LABEL_MODES, type WindowLabelMode } from '@/lib/tree/labels';
  import OptionImage from '../OptionImage.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** What a window's line shows. */
  let windowLabel = $state<WindowLabelMode>(windowLabelSetting.fallback);
  void windowLabelSetting.getValue().then((mode) => (windowLabel = mode));
  follow(windowLabelSetting, (mode) => (windowLabel = mode));
</script>

<!-- Each choice with its picture, to see it before choosing. -->
<fieldset>
  <legend>{t.options.windowLabel}</legend>
  {#each WINDOW_LABEL_MODES as choice (choice)}
    <label>
      <input
        type="radio"
        name="window-label"
        checked={windowLabel === choice}
        onchange={() => save(windowLabelSetting.setValue((windowLabel = choice)))}
      />
      <span>
        {t.options.windowLabelChoices[choice]}<DefaultChoice setting="windowLabel" value={choice} />
      </span>
      <OptionImage name={`window-label-${choice}`} />
    </label>
  {/each}
  <p class="hint">{t.options.windowLabelHint}</p>
</fieldset>
