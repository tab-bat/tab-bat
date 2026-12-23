<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import {
    dropPreviewOf,
    DROP_PREVIEW_MODES,
    dropPreviewSetting,
    type DropPreviewMode,
  } from '@/lib/settings';
  import OptionImage from '../OptionImage.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** What the tree shows where dragged entries would land. */
  let preview = $state<DropPreviewMode>(dropPreviewSetting.fallback);
  void dropPreviewSetting.getValue().then((mode) => (preview = dropPreviewOf(mode)));
  follow(dropPreviewSetting, (mode) => (preview = dropPreviewOf(mode)));
</script>

<!-- Each choice with its picture, to see it before choosing. -->
<fieldset>
  <legend>{t.options.dropPreview}</legend>
  {#each DROP_PREVIEW_MODES as choice (choice)}
    <label>
      <input
        type="radio"
        name="drop-preview"
        checked={preview === choice}
        onchange={() => save(dropPreviewSetting.setValue((preview = choice)))}
      />
      <span>
        {t.options.dropPreviewChoices[choice]}<DefaultChoice setting="dropPreview" value={choice} />
      </span>
      <span class="hint">{t.options.dropPreviewHints[choice]}</span>
      <OptionImage name={`drop-preview-${choice}`} />
    </label>
  {/each}
</fieldset>
