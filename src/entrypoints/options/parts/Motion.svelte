<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { motionSetting, type MotionChoice } from '@/lib/settings';
  import { save } from './save.svelte';

  /** How long animations take. */
  let motion = $state<MotionChoice>(motionSetting.fallback);
  void motionSetting.getValue().then((value) => (motion = value));
  motionSetting.watch((value) => (motion = value));
</script>

<label class="field">
  {t.options.motion}
  <select
    value={motion}
    onchange={(event) =>
      save(motionSetting.setValue((motion = event.currentTarget.value as MotionChoice)))}
  >
    {#each ['system', 'normal', 'short', 'off'] as const as choice (choice)}
      <option value={choice}>{t.options.motionChoices[choice]}</option>
    {/each}
  </select>
  <DefaultHint setting="motion" label={(value) => t.options.motionChoices[value as MotionChoice]} />
</label>
