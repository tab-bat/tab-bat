<script lang="ts">
  import type { HelpPart } from '@/lib/help-links';
  import { t } from '@/lib/i18n';
  import type { MilestoneShown } from '@/lib/news';

  /**
   * The news as a list, grouped by version, each with a sentence and a link into the help
   * (decision 0020): under "More" in the line after an update (News.svelte), and in the
   * help, where "Show what is new" lists every milestone's news at any time, and on the
   * settings page "What is new" (options/pages/NewsPage.svelte).
   */
  let {
    milestones,
    onHelp,
    headings = 'several',
    level = 2,
  }: {
    milestones: MilestoneShown[];
    onHelp: (part: HelpPart) => void;
    /** The version above each group: only when there are several, or always. */
    headings?: 'several' | 'always';
    /** The level of those headings in the page around the list. */
    level?: 2 | 3 | 4;
  } = $props();

  const withHeadings = $derived(headings === 'always' || milestones.length > 1);
</script>

{#each milestones as { milestone, entries } (milestone)}
  {#if withHeadings}
    <svelte:element this={`h${level}`} class="version">{t.news.version(milestone)}</svelte:element>
  {/if}
  <ul aria-label={t.news.version(milestone)}>
    {#each entries as entry (entry.title)}
      <li>
        <b>{entry.title}:</b>
        {entry.text}
        {#if entry.help}
          {@const part = entry.help}
          <button
            type="button"
            class="help-link"
            aria-label="{t.news.inHelp}: {entry.title}"
            onclick={() => onHelp(part)}
          >
            {t.news.inHelp}
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/each}

<style>
  .version {
    margin: var(--space-2) 0 0;
    font-size: 1em;
  }

  ul {
    margin: var(--space-1) 0;
    padding-left: 1.2rem;
  }

  li {
    margin: var(--space-1) 0;
  }

  .help-link {
    min-height: 24px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  .help-link:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 1px;
  }
</style>
