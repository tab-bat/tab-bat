<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { isFirefox } from '@/lib/platform';
  import { openLoadMarkedSetting, openLoadSetting, type OpenLoadMode } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** A saved window opens with every tab loaded, or only its active one. */
  let openLoad = $state<OpenLoadMode>(openLoadSetting.fallback);
  /** Then also the tabs marked "Open with the window"; without effect while all tabs load. */
  let marked = $state(openLoadMarkedSetting.fallback);
  let loaded = $state(false);
  void Promise.all([openLoadSetting.getValue(), openLoadMarkedSetting.getValue()]).then(
    ([mode, on]) => {
      openLoad = mode;
      marked = on;
      loaded = true;
    },
  );
  follow(openLoadSetting, (mode) => (openLoad = mode));
  follow(openLoadMarkedSetting, (on) => (marked = on));
  const fixed = $derived(openLoad !== 'unloaded');
  const uid = $props.id();
</script>

{#if loaded}
  <fieldset>
    <legend>{t.options.openLoadLegend}</legend>
    <label>
      <input
        type="radio"
        name="open-load"
        checked={openLoad === 'load'}
        onchange={() => save(openLoadSetting.setValue((openLoad = 'load')))}
      />
      <span>{t.options.openLoadAll}<DefaultChoice setting="openLoad" value="load" /></span>
      <span class="hint">{t.options.openLoadAllHint}</span>
    </label>
    <label>
      <input
        type="radio"
        name="open-load"
        checked={openLoad === 'unloaded'}
        onchange={() => save(openLoadSetting.setValue((openLoad = 'unloaded')))}
      />
      <span>{t.options.openUnloaded}<DefaultChoice setting="openLoad" value="unloaded" /></span>
      <span class="hint">{t.options.openUnloadedHint}</span>
      <!-- Chrome opens a tab only loaded; it is unloaded right after (see opening.ts). -->
      {#if !isFirefox}
        <span class="hint">{t.options.openUnloadedChrome}</span>
      {/if}
    </label>
    <!-- While it cannot be changed it is aria-disabled, not disabled: the keys reach it and a
         screen reader reads the reason (also shown below it) as its description. -->
    <label>
      <input
        type="checkbox"
        checked={marked}
        aria-disabled={fixed ? 'true' : undefined}
        aria-describedby={fixed ? `${uid}-reason` : undefined}
        onclick={(event) => {
          if (fixed) event.preventDefault();
        }}
        onchange={(event) =>
          save(openLoadMarkedSetting.setValue((marked = event.currentTarget.checked)))}
      />
      {t.options.openLoadMarked}
      <span class="hint">{t.options.openLoadMarkedHint}</span>
      {#if fixed}
        <span class="hint" id="{uid}-reason" aria-hidden="true">
          {t.options.openLoadMarkedFixed}
        </span>
      {/if}
      <DefaultHint setting="openLoadMarked" />
    </label>
  </fieldset>
{/if}
