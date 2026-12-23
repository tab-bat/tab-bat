<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { quickListPopupSetting } from '@/lib/settings';
  import { COMMANDS } from '@/lib/tree-window';
  import OptionImage from '../OptionImage.svelte';
  import { boundKeys, readBoundKeys } from './command-keys.svelte';
  import ShortcutsLink from './ShortcutsLink.svelte';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** The quick list at the toolbar icon, or Tab-Bat itself. */
  let quickListPopup = $state(quickListPopupSetting.fallback);
  void quickListPopupSetting.getValue().then((popup) => (quickListPopup = popup));
  follow(quickListPopupSetting, (popup) => (quickListPopup = popup));

  // The keys as bound here: the user may have changed them, or none is set.
  readBoundKeys();
  const quickKey = $derived(boundKeys.keys?.['quick-list'] ?? '');
  const treeKey = $derived(boundKeys.keys?.[COMMANDS.openTree] ?? '');
</script>

<label>
  <input
    type="checkbox"
    checked={quickListPopup}
    onchange={(event) =>
      save(quickListPopupSetting.setValue((quickListPopup = event.currentTarget.checked)))}
  />
  {t.options.quickListPopup}
  <span class="hint">{t.options.quickListPopupOn(quickKey, treeKey)}</span>
  <span class="hint">{t.options.quickListPopupOff(quickKey)}</span>
  <DefaultHint setting="quickListPopup" />
  <OptionImage name="quick-list" />
</label>
<p class="hint"><ShortcutsLink /></p>
