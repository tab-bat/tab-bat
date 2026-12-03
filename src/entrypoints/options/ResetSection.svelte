<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { PortableGroup } from '@/lib/portable-settings';
  import { resetKeysOf, sectionChanges, type ResetChange } from '@/lib/section-reset';
  import { resettableValues, watchResettable } from '@/lib/settings';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { resetSettings } from './reset';
  import { changeLine } from './setting-labels';

  /**
   * "Reset to the defaults …" at the end of a section, shown only while one of its settings
   * differs from its default. The question lists what goes back; Advanced → Reset settings
   * does several sections at once, the same way.
   */
  let { group, title }: { group: PortableGroup; title: string } = $props();

  // Each section keeps its group.
  // svelte-ignore state_referenced_locally
  const keys = resetKeysOf([group]);
  let changes = $state<ResetChange[]>([]);
  let done = $state(false);

  const read = () =>
    resettableValues(keys)
      .then((values) => (changes = sectionChanges(group, values)))
      // ignore: not read: the action stays as it was until the next change.
      .catch(() => undefined);

  $effect(() => {
    void read();
    return watchResettable(keys, () => void read());
  });

  async function reset() {
    // The values as they are now, not as they were read for the action.
    const now = sectionChanges(group, await resettableValues(keys));
    if (now.length === 0) return;
    const yes = await confirmAction({
      title: t.options.resetSectionTitle(title),
      text: t.options.resetSectionText(now.map(changeLine)),
      action: t.options.resetAction,
      danger: true,
    });
    if (!yes) return;
    await resetSettings(keys);
    done = true;
    void read();
  }
</script>

{#if changes.length > 0}
  <button type="button" class="link" onclick={() => void reset()}>{t.options.resetSection}</button>
{/if}
<!-- Always there, so that screen readers hear it when it is filled. -->
<span class="done" role="status">{done && changes.length === 0 ? t.options.resetDone : ''}</span>

<style>
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  .done {
    color: var(--text-muted);
  }

  .link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
