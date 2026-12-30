<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { linkMenuRecentSetting, linkMenuSetting } from '@/lib/settings';
  import { MAX_LINK_RECENT, parseLinkRecent } from '@/lib/tree/link-targets';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /**
   * Whether Tab-Bat adds entries to the browser's right-click menu of web pages ("Tab-Bat: Add
   * link to ›" on links), and the targets used last that it, the popup and "Move ›" in the tree
   * show.
   */
  let on = $state(linkMenuSetting.fallback);
  void linkMenuSetting.getValue().then((value) => (on = value));
  follow(linkMenuSetting, (value) => (on = value));

  let recent = $state(linkMenuRecentSetting.fallback);
  void linkMenuRecentSetting.getValue().then((count) => (recent = count));
  follow(linkMenuRecentSetting, (count) => (recent = count));

  async function changeRecent(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const count = input.value === '' ? undefined : parseLinkRecent(Number(input.value));
    if (count === undefined) {
      input.value = String(recent);
      return;
    }
    input.value = String(count);
    recent = count;
    await save(linkMenuRecentSetting.setValue(count));
  }
</script>

<label>
  <input
    type="checkbox"
    checked={on}
    onchange={(event) => save(linkMenuSetting.setValue((on = event.currentTarget.checked)))}
  />
  {t.linkMenu.optionOn}
  <span class="hint">{t.linkMenu.optionOnHint}</span>
  <DefaultHint setting="linkMenu" />
</label>
<label class="field">
  {t.linkMenu.recentLabel}
  <span class="control">
    <input type="number" min="0" max={MAX_LINK_RECENT} value={recent} onchange={changeRecent} />
  </span>
  <span class="hint">{t.linkMenu.recentHint}</span>
  <DefaultHint setting="linkMenuRecent" />
</label>
