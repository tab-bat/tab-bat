<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { linkMenuRecentSetting, linkMenuSetting, pageMenuSetting } from '@/lib/settings';
  import { MAX_LINK_RECENT, parseLinkRecent } from '@/lib/tree/link-targets';
  import { save } from './save.svelte';

  /**
   * "Tab-Bat: Add link to ›" in the browser's menu on links, "Tab-Bat: Add this page to ›" on
   * pages, and the targets used last that both show.
   */
  let on = $state(linkMenuSetting.fallback);
  void linkMenuSetting.getValue().then((value) => (on = value));
  linkMenuSetting.watch((value) => (on = value));

  let pageOn = $state(pageMenuSetting.fallback);
  void pageMenuSetting.getValue().then((value) => (pageOn = value));
  pageMenuSetting.watch((value) => (pageOn = value));

  let recent = $state(linkMenuRecentSetting.fallback);
  void linkMenuRecentSetting.getValue().then((count) => (recent = count));
  linkMenuRecentSetting.watch((count) => (recent = count));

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
<label>
  <input
    type="checkbox"
    checked={pageOn}
    onchange={(event) => save(pageMenuSetting.setValue((pageOn = event.currentTarget.checked)))}
  />
  {t.linkMenu.pageOptionOn}
  <span class="hint">{t.linkMenu.pageOptionOnHint}</span>
  <DefaultHint setting="pageMenu" />
</label>
<label class="field">
  {t.linkMenu.recentLabel}
  <span class="control">
    <input
      type="number"
      min="0"
      max={MAX_LINK_RECENT}
      value={recent}
      disabled={!on && !pageOn}
      onchange={changeRecent}
    />
  </span>
  <span class="hint">{t.linkMenu.recentHint}</span>
  <DefaultHint setting="linkMenuRecent" />
</label>
