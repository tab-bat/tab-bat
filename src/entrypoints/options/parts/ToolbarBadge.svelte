<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { badgeSyncSetting, badgeTabsSetting } from '@/lib/settings';
  import { save } from './save.svelte';
  import { follow } from '../follow';

  /** What the badge on the toolbar icon shows: a "!" for the sync, the number of open tabs. */
  let showSync = $state(badgeSyncSetting.fallback);
  let showTabs = $state(badgeTabsSetting.fallback);
  void badgeSyncSetting.getValue().then((on) => (showSync = on));
  follow(badgeSyncSetting, (on) => (showSync = on));
  void badgeTabsSetting.getValue().then((on) => (showTabs = on));
  follow(badgeTabsSetting, (on) => (showTabs = on));
</script>

<label>
  <input
    type="checkbox"
    checked={showSync}
    onchange={(event) => save(badgeSyncSetting.setValue((showSync = event.currentTarget.checked)))}
  />
  {t.options.badgeSync}
  <span class="hint">{t.options.badgeSyncHint}</span>
  <DefaultHint setting="badgeSync" />
</label>
<label>
  <input
    type="checkbox"
    checked={showTabs}
    onchange={(event) => save(badgeTabsSetting.setValue((showTabs = event.currentTarget.checked)))}
  />
  {t.options.badgeTabs}
  <span class="hint">{t.options.badgeTabsHint}</span>
  <DefaultHint setting="badgeTabs" />
</label>
