<script lang="ts">
  import { resetPortable } from '@/lib/settings';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { t } from '@/lib/i18n';
  import { PORTABLE_GROUP_IDS, portableKeys, type PortableGroup } from '@/lib/portable-settings';
  import Section from './Section.svelte';

  /**
   * Back to the defaults, per section of the settings page. The list, the sync (its
   * access and key) and things of this computer (window places) are not touched.
   */
  const titles: Record<PortableGroup, string> = {
    usage: t.options.usage,
    appearance: t.options.appearance,
    startup: t.options.startup,
    search: t.options.searchHeading,
    backups: t.options.backupsLocal,
    dock: t.options.dockHeading,
    private: t.options.privateHeading,
    cleanup: t.options.cleanup,
  };
  let chosen = $state<PortableGroup[]>([]);
  let message = $state<string | undefined>();

  function toggle(group: PortableGroup, on: boolean) {
    chosen = on ? [...chosen, group] : chosen.filter((g) => g !== group);
    message = undefined;
  }

  async function reset() {
    const names = chosen.map((group) => titles[group]).join(', ');
    const yes = await confirmAction({
      title: t.options.resetConfirm(names),
      action: t.options.resetAction,
      danger: true,
    });
    if (!yes) return;
    await resetPortable(portableKeys(chosen));
    message = t.options.resetDone;
    chosen = [];
  }
</script>

<Section id="reset-settings" title={t.options.resetSettings}>
  <p class="intro">{t.options.resetIntro}</p>
  <div class="groups">
    {#each PORTABLE_GROUP_IDS as group (group)}
      <label>
        <input
          type="checkbox"
          class="pick"
          checked={chosen.includes(group)}
          onchange={(event) => toggle(group, event.currentTarget.checked)}
        />
        {titles[group]}
      </label>
    {/each}
  </div>
  <div class="buttons">
    <button class="btn" type="button" onclick={() => (chosen = [...PORTABLE_GROUP_IDS])}
      >{t.options.resetAll}</button
    >
    <button
      type="button"
      class="btn btn-danger"
      disabled={chosen.length === 0}
      onclick={() => void reset()}>{t.options.resetChosen}</button
    >
  </div>
  {#if message}
    <p class="hint" role="status">{message}</p>
  {/if}
</Section>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
    gap: 0 1rem;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }
</style>
