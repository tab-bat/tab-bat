<script lang="ts">
  import DefaultChoice from '../marks/DefaultChoice.svelte';
  import { t } from '@/lib/i18n';
  import { CHROME_SHORTCUTS_PAGE, isFirefox } from '@/lib/platform';
  import { newTabBelowSetting } from '@/lib/settings';
  import { COMMANDS } from '@/lib/tree-window';
  import CopyText from '@/lib/ui/CopyText.svelte';
  import OptionImage from '../OptionImage.svelte';
  import { boundKeys, readBoundKeys } from './command-keys.svelte';
  import ShortcutsLink from './ShortcutsLink.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** Where Ctrl+T puts the new tab. */
  let newTabBelow = $state(newTabBelowSetting.fallback);
  void newTabBelowSetting.getValue().then((on) => (newTabBelow = on));
  follow(newTabBelowSetting, (on) => (newTabBelow = on));
  // The key of "new tab, the other way" as bound here: Chrome leaves Alt+Shift+T unset.
  readBoundKeys();
  const newTabOtherKey = $derived(
    boundKeys.keys === undefined ? undefined : (boundKeys.keys[COMMANDS.newTabOther] ?? ''),
  );
</script>

<fieldset>
  <legend>{t.options.newTabLegend}</legend>
  {#each [true, false] as const as below (below)}
    <label>
      <input
        type="radio"
        name="new-tab"
        checked={newTabBelow === below}
        onchange={() => save(newTabBelowSetting.setValue((newTabBelow = below)))}
      />
      <span>
        {below ? t.options.newTabBelowChoice : t.options.newTabEndChoice}<DefaultChoice
          setting="newTabBelow"
          value={below}
        />
      </span>
      <span class="hint">{below ? t.options.newTabBelowHint : t.options.newTabEndHint}</span>
      <OptionImage name={below ? 'new-tab-on' : 'new-tab-off'} />
    </label>
  {/each}
  {#if newTabOtherKey !== undefined}
    <p class="hint">
      {newTabOtherKey
        ? t.options.newTabOtherKey(newTabOtherKey)
        : t.options.newTabOtherUnset(isFirefox)}
      <ShortcutsLink />
    </p>
    {#if !newTabOtherKey && !isFirefox}
      <!-- Extensions cannot link to the browser's shortcut page: the address to paste. -->
      <CopyText text={CHROME_SHORTCUTS_PAGE} label={t.options.newTabCopyAddress} />
    {/if}
  {/if}
</fieldset>
