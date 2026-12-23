<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import SettingMark from '../marks/SettingMark.svelte';
  import { t } from '@/lib/i18n';
  import { followActiveTabSetting } from '@/lib/settings';
  import { marksOf } from '../marks/marks';
  import { follow } from '../follow';

  /** Another device's active tab is followed here too (with every storage location). */
  let followActive = $state(false);
  void followActiveTabSetting.getValue().then((on) => (followActive = on));
  follow(followActiveTabSetting, (on) => (followActive = on));
  /** Only with a storage location: without one there is no other device to follow. */
  const marks = marksOf();
  const shown = $derived(marks === undefined || marks.sync.storage);
</script>

{#if shown}
  <!-- Following another device's active tab works with every storage location, not only
     the server it was first built for. -->
  <label class="follow">
    <input
      type="checkbox"
      checked={followActive}
      onchange={(event) =>
        void followActiveTabSetting.setValue((followActive = event.currentTarget.checked))}
    />
    <span>{t.options.followActiveTab}<SettingMark keys={['roomsMirrorActive']} /></span>
    <span class="hint">{t.options.followHint} {t.options.followActiveTabHint}</span>
    <DefaultHint setting="followActiveTab" />
  </label>
{/if}

<style>
  .follow {
    display: block;
    margin: var(--space-4, 1rem) 0 var(--space-2, 0.5rem);
  }
</style>
