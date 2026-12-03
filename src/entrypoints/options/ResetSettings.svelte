<script lang="ts">
  import { editValue, labsSetting } from '@/lib/settings';
  import { resetKeysOf } from '@/lib/section-reset';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { t } from '@/lib/i18n';
  import { LAB_IDS } from '@/lib/labs';
  import { PORTABLE_GROUP_IDS, type PortableGroup } from '@/lib/portable-settings';
  import { groupTitle } from './group-titles';
  import { resetSettings } from './reset';
  import Section from './Section.svelte';

  /**
   * Back to the defaults, per section of the settings page. The list, the sync (its
   * access and key) and things of this computer (window places) are not touched. Labs
   * stays on this device (it does not travel) but is reset like the others; it is offered
   * only while there are experiments.
   */
  /** 2 on the settings page; 3 where a page puts it inside another section. */
  let { level = 2 }: { level?: 2 | 3 } = $props();

  type Part = PortableGroup | 'labs';
  const PARTS: Part[] = [...PORTABLE_GROUP_IDS, ...(LAB_IDS.length > 0 ? ['labs' as const] : [])];
  const partTitle = (part: Part) => (part === 'labs' ? t.options.labs : groupTitle(part));
  let chosen = $state<Part[]>([]);
  let message = $state<string | undefined>();

  function toggle(group: Part, on: boolean) {
    chosen = on ? [...chosen, group] : chosen.filter((g) => g !== group);
    message = undefined;
  }

  async function reset() {
    const names = chosen.map(partTitle).join(', ');
    const yes = await confirmAction({
      title: t.options.resetConfirm(names),
      action: t.options.resetAction,
      danger: true,
    });
    if (!yes) return;
    // As each section's own reset: its device-only settings too, and access given back.
    await resetSettings(resetKeysOf(chosen.filter((part) => part !== 'labs')));
    // Every experiment back to its default: no choice stored.
    if (chosen.includes('labs')) await editValue(labsSetting, () => ({}));
    message = t.options.resetDone;
    chosen = [];
  }
</script>

<Section id="reset-settings" {level} title={t.options.resetSettings}>
  <p class="intro">{t.options.resetIntro}</p>
  <div class="groups">
    {#each PARTS as group (group)}
      <label>
        <input
          type="checkbox"
          class="pick"
          checked={chosen.includes(group)}
          onchange={(event) => toggle(group, event.currentTarget.checked)}
        />
        {partTitle(group)}
      </label>
    {/each}
  </div>
  <div class="buttons">
    <button class="btn" type="button" onclick={() => (chosen = [...PARTS])}>
      {t.options.resetAll}
    </button>
    <button
      type="button"
      class="btn btn-danger"
      disabled={chosen.length === 0}
      onclick={() => void reset()}
    >
      {t.options.resetChosen}
    </button>
  </div>
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p class="hint" role="status">{message ?? ''}</p>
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
