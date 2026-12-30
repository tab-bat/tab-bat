<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { sayAlreadyThereSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Whether Tab-Bat says that a tab moved, copied or added is in the target window already. */
  let on = $state(sayAlreadyThereSetting.fallback);
  void sayAlreadyThereSetting.getValue().then((value) => (on = value));
  follow(sayAlreadyThereSetting, (value) => (on = value));
</script>

<label>
  <input
    type="checkbox"
    checked={on}
    onchange={(event) => save(sayAlreadyThereSetting.setValue((on = event.currentTarget.checked)))}
  />
  {t.alreadyThere.option}
  <span class="hint">{t.alreadyThere.optionHint}</span>
  <DefaultHint setting="sayAlreadyThere" />
</label>
