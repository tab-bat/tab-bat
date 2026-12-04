<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { closeStartWindowSetting, openAtStartSetting } from '@/lib/settings';
  import { save } from './save.svelte';

  /** What Tab-Bat does with the browser's windows when the browser starts. */
  let closeStart = $state(closeStartWindowSetting.fallback);
  let openMarked = $state(openAtStartSetting.fallback);
  void closeStartWindowSetting.getValue().then((on) => (closeStart = on));
  closeStartWindowSetting.watch((on) => (closeStart = on));
  void openAtStartSetting.getValue().then((on) => (openMarked = on));
  openAtStartSetting.watch((on) => (openMarked = on));
</script>

<label>
  <input
    type="checkbox"
    checked={openMarked}
    onchange={(event) =>
      save(openAtStartSetting.setValue((openMarked = event.currentTarget.checked)))}
  />
  {t.options.openAtStart}
  <span class="hint">{t.options.openAtStartHint}</span>
  <DefaultHint setting="openAtStart" />
</label>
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
