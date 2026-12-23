<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import {
    dropBlockOf,
    DROP_BLOCK_MODES,
    dropBlockSetting,
    type DropBlockMode,
  } from '@/lib/settings';
  import OptionImage from '../OptionImage.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** How the tree shows the block dragged entries would land in. */
  let block = $state<DropBlockMode>(dropBlockSetting.fallback);
  void dropBlockSetting.getValue().then((mode) => (block = dropBlockOf(mode)));
  follow(dropBlockSetting, (mode) => (block = dropBlockOf(mode)));
</script>

<!-- Each choice with its picture, to see it before choosing. -->
<fieldset>
  <legend>{t.options.dropBlock}</legend>
  {#each DROP_BLOCK_MODES as choice (choice)}
    <label>
      <input
        type="radio"
        name="drop-block"
        checked={block === choice}
        onchange={() => save(dropBlockSetting.setValue((block = choice)))}
      />
      <span>
        {t.options.dropBlockChoices[choice]}<DefaultChoice setting="dropBlock" value={choice} />
      </span>
      <!-- Not shown: only the mark, the same picture as the preview's first choice. -->
      <OptionImage name={choice === 'off' ? 'drop-preview-off' : `drop-block-${choice}`} />
    </label>
  {/each}
  <p class="hint">{t.options.dropBlockHint}</p>
</fieldset>
