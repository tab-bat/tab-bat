<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import {
    MOVE_INTO_SAVED_MODES,
    moveIntoSavedSetting,
    type MoveIntoSavedMode,
  } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** What happens to open tabs moved into a closed window. */
  let moveIntoSaved = $state<MoveIntoSavedMode>(moveIntoSavedSetting.fallback);
  void moveIntoSavedSetting.getValue().then((mode) => (moveIntoSaved = mode));
  follow(moveIntoSavedSetting, (mode) => (moveIntoSaved = mode));

  const choice = (mode: MoveIntoSavedMode) =>
    mode === 'open-moved'
      ? [t.options.moveIntoSavedOpenMoved, t.options.moveIntoSavedOpenMovedHint]
      : mode === 'open-all'
        ? [t.options.moveIntoSavedOpenAll, t.options.moveIntoSavedOpenAllHint]
        : [t.options.moveIntoSavedClose, t.options.moveIntoSavedCloseHint];
</script>

<fieldset>
  <legend>{t.options.moveIntoSavedLegend}</legend>
  {#each MOVE_INTO_SAVED_MODES as mode (mode)}
    <label>
      <input
        type="radio"
        name="move-into-saved"
        checked={moveIntoSaved === mode}
        onchange={() => save(moveIntoSavedSetting.setValue((moveIntoSaved = mode)))}
      />
      <span>{choice(mode)[0]}<DefaultChoice setting="moveIntoSaved" value={mode} /></span>
      <span class="hint">{choice(mode)[1]}</span>
    </label>
  {/each}
</fieldset>
