<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { closeStartWindowSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** What Tab-Bat does with the browser's windows when the browser starts. */
  let closeStart = $state(closeStartWindowSetting.fallback);
  void closeStartWindowSetting.getValue().then((on) => (closeStart = on));
  follow(closeStartWindowSetting, (on) => (closeStart = on));
</script>

<label>
  <input
    type="checkbox"
    checked={closeStart}
    onchange={(event) =>
      save(closeStartWindowSetting.setValue((closeStart = event.currentTarget.checked)))}
  />
  {t.options.closeStartWindow}
  <span class="hint">{t.options.closeStartWindowHint}</span>
  <DefaultHint setting="closeStartWindow" />
</label>
