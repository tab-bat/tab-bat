<script lang="ts" module>
  /** Docking only where the browser tells the screens (Chrome). */
  export const canDock = (): boolean => Boolean(browser.system?.display);
</script>

<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { DOCK_MODES, dockModeSetting, type DockMode } from '@/lib/settings';
  import DockImage from '../DockImage.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Whether Tab-Bat and the browser windows sit side by side. */
  let dockMode = $state<DockMode>('off');
  void dockModeSetting.getValue().then((value) => (dockMode = value));
  follow(dockModeSetting, (value) => (dockMode = value));
</script>

<p class="intro">{t.options.dockIntro}</p>
<fieldset>
  <legend class="visually-hidden">{t.options.dockHeading}</legend>
  {#each DOCK_MODES as value (value)}
    <label>
      <input
        type="radio"
        name="dock"
        checked={dockMode === value}
        onchange={() => save(dockModeSetting.setValue((dockMode = value)))}
      />
      <span>{t.options.dockModes[value]}<DefaultChoice setting="dockMode" {value} /></span>
      <span class="hint">{t.options.dockHints[value]}</span>
      <DockImage mode={value} />
    </label>
  {/each}
</fieldset>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
