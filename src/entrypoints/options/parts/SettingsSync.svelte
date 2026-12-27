<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { settingsSyncConfig, type SettingsSyncConfig } from '@/lib/background/settings-sync';
  import { t } from '@/lib/i18n';
  import { PORTABLE_GROUP_IDS, type PortableGroup } from '@/lib/portable-settings';
  import { editValue } from '@/lib/settings';
  import { groupTitle } from '../group-titles';
  import { follow } from '../follow';

  /** Which parts of the settings go along through Tab-Bat's sync (per group). */
  let config = $state<SettingsSyncConfig>(settingsSyncConfig.fallback);
  void settingsSyncConfig.getValue().then((value) => (config = value));
  follow(settingsSyncConfig, (value) => (config = value));

  /**
   * Read and written in one step, as the sync switches at the section headings write the
   * same choice: neither writes over the other with a value it read before.
   */
  async function setConfig(change: (now: SettingsSyncConfig) => Partial<SettingsSyncConfig>) {
    await editValue(settingsSyncConfig, (now) => ({ ...now, ...change(now) }));
  }

  /** With the box's value, read in its event: `currentTarget` is gone when the edit runs. */
  function setOwn(own: boolean) {
    void setConfig(() => ({ own }));
  }

  function toggleGroup(group: PortableGroup, on: boolean) {
    void setConfig((now) => ({
      groups: on
        ? PORTABLE_GROUP_IDS.filter((g) => g === group || now.groups.includes(g))
        : now.groups.filter((g) => g !== group),
    }));
  }
</script>

<p class="intro">{t.options.alsoSyncIntro}</p>
<label>
  <input
    type="checkbox"
    checked={config.own ?? false}
    onchange={(event) => setOwn(event.currentTarget.checked)}
  />
  <span>{t.options.transferSyncOwn}</span>
  <DefaultHint setting="settingsSyncOwn" />
</label>
<p class="hint">{t.options.transferSyncGroups}</p>
<div class="groups">
  {#each PORTABLE_GROUP_IDS as group (group)}
    <label>
      <input
        type="checkbox"
        class="pick"
        checked={config.groups.includes(group)}
        onchange={(event) => toggleGroup(group, event.currentTarget.checked)}
      />
      {groupTitle(group)}
    </label>
  {/each}
</div>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 0 1rem;
  }

  .groups label {
    margin: 0.15rem 0;
  }
</style>
