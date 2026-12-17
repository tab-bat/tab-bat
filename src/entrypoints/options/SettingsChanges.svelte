<script
  lang="ts"
  generics="Change extends { key: string; group: PortableGroup; from: unknown; to: unknown }"
>
  import type { Snippet } from 'svelte';
  import { t } from '@/lib/i18n';
  import { changeWarning, type PortableGroup } from '@/lib/portable-settings';
  import { groupTitle } from './group-titles';

  /**
   * What taking over settings changes, setting by setting, with a mark on the changes that
   * throw something away, ask less, delete sooner or read more: for a settings file or setup
   * code, and for the settings from another device that wait. `extra`: more per change (when
   * and where from, buttons).
   */
  let { changes, extra }: { changes: Change[]; extra?: Snippet<[Change]> } = $props();

  const show = (value: unknown) => {
    const text = JSON.stringify(value);
    return text === undefined ? '–' : text.length > 40 ? `${text.slice(0, 40)}…` : text;
  };
</script>

<ul class="changes" data-no-search>
  {#each changes as change (change.key)}
    {@const warning = changeWarning(change.key, change.from, change.to)}
    <li>
      {groupTitle(change.group)}: <code>{change.key}</code>
      {show(change.from)} → <strong>{show(change.to)}</strong>
      {#if warning}
        <!-- Throws something away, asks less, deletes sooner or reads more. -->
        <span class="loses">{t.options.transferWarnings[warning]}</span>
      {/if}
      {@render extra?.(change)}
    </li>
  {/each}
</ul>

<style>
  .changes {
    margin: 0.3rem 0;
    padding-left: 1.2rem;
    font-size: 0.9em;
  }

  .changes li {
    margin: 0.2rem 0;
  }

  .loses {
    color: var(--danger);
    font-weight: 600;
  }
</style>
