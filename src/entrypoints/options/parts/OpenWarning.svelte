<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { MAX_OPEN_WARNING, openWarningSetting, parseOpenWarning } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Ask before opening this many tabs at once. */

  let openWarning = $state(openWarningSetting.fallback);
  void openWarningSetting.getValue().then((count) => (openWarning = count));
  follow(openWarningSetting, (count) => (openWarning = count));

  async function changeOpenWarning(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const count = parseOpenWarning(input.value);
    if (count === undefined) {
      input.value = String(openWarning);
      return;
    }
    input.value = String(count);
    openWarning = count;
    await save(openWarningSetting.setValue(count));
  }
</script>

<label class="field">
  {t.options.openWarningLabel}
  <span class="control">
    {t.options.openWarningBefore}
    <input
      type="number"
      min="0"
      max={MAX_OPEN_WARNING}
      value={openWarning}
      onchange={changeOpenWarning}
    />
    {t.options.openWarningUnit}
  </span>
  <span class="hint">{t.options.openWarningHint}</span>
  <DefaultHint setting="openWarning" />
</label>
