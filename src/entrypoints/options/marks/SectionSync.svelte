<script lang="ts">
  import { settingsSyncConfig } from '@/lib/background/settings-sync';
  import { t } from '@/lib/i18n';
  import type { PortableGroup } from '@/lib/portable-settings';
  import { sectionSynced, withSectionSync } from '@/lib/setting-sync-marks';
  import { editValue } from '@/lib/settings';
  import { marksOf } from './marks';
  import MarkIcon from './MarkIcon.svelte';

  /**
   * The sync icon at the right of a section's heading: the switch for the sync of its
   * settings. It changes the same choice as the ticks under "Also sync these settings".
   * Nothing while no storage location is set up.
   */
  let { groups }: { groups: readonly PortableGroup[] } = $props();
  const marks = marksOf();
  const shown = $derived(marks?.sync.storage === true);
  const on = $derived(marks ? sectionSynced(groups, marks.sync) : false);

  function toggle() {
    void editValue(settingsSyncConfig, (config) => ({
      ...config,
      ...withSectionSync(config, groups, !on),
    }));
  }
</script>

{#if shown}
  <MarkIcon
    kind={on ? 'synced' : 'off'}
    pressed={on}
    label={t.options.sectionSync}
    tip={on ? t.options.sectionSyncedTitle : t.options.sectionNotSyncedTitle}
    onclick={toggle}
  />
{/if}
