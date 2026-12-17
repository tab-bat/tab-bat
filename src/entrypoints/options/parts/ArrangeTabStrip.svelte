<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { arrangeTabStripSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Tabs below a dragged tab come along in the tab strip. */
  let arrangeTabStrip = $state(arrangeTabStripSetting.fallback);
  void arrangeTabStripSetting.getValue().then((on) => (arrangeTabStrip = on));
  follow(arrangeTabStripSetting, (on) => (arrangeTabStrip = on));
</script>

<label>
  <input
    type="checkbox"
    checked={arrangeTabStrip}
    onchange={(event) =>
      save(arrangeTabStripSetting.setValue((arrangeTabStrip = event.currentTarget.checked)))}
  />
  {t.options.arrangeTabStrip}
  <span class="hint">{t.options.arrangeTabStripHint}</span>
  <DefaultHint setting="arrangeTabStrip" />
</label>
