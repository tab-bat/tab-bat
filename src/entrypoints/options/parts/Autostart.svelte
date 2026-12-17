<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { autostartSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Tab-Bat opens with the browser. Shown once read. */
  let autostart = $state(autostartSetting.fallback);
  let loaded = $state(false);
  void autostartSetting.getValue().then((start) => {
    autostart = start;
    loaded = true;
  });
  follow(autostartSetting, (start) => (autostart = start));
</script>

{#if loaded}
  <label>
    <input
      type="checkbox"
      checked={autostart}
      onchange={(event) =>
        save(autostartSetting.setValue((autostart = event.currentTarget.checked)))}
    />
    {t.options.autostart}
    <span class="hint">{t.options.autostartHint}</span>
    <DefaultHint setting="autostart" />
  </label>
{/if}
