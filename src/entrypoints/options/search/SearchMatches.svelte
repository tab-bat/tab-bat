<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { TextPiece } from '@/lib/settings-search';
  import { matchId, MATCHES_ID } from './ids';
  import type { SettingsSearch } from './settings-search.svelte';

  /**
   * The matches, in place of the pages: the name, where it is, and the hint or option that
   * holds the words when the name does not. The number shows at once; a screen reader hears it
   * after a short pause, not at every letter or while the parts of the pages still load.
   */
  let { search, onChoose }: { search: SettingsSearch; onChoose: (index: number) => void } =
    $props();

  let list = $state<HTMLElement>();

  const found = $derived(
    !search.ready
      ? ''
      : search.matches.length > 0
        ? t.settingsSearch.count(search.matches.length)
        : t.settingsSearch.none,
  );
  const PAUSE_MS = 500;
  let said = $state('');
  $effect(() => {
    // Also the same number is said again for other words.
    void search.query;
    const text = found;
    said = '';
    if (!text) return;
    const timer = setTimeout(() => (said = text), PAUSE_MS);
    return () => clearTimeout(timer);
  });

  // The marked match stays in view; the first also shows the number above it.
  $effect(() => {
    const index = search.current;
    if (search.matches.length > 0 && index > 0) {
      list?.children[index]?.scrollIntoView?.({ block: 'nearest' });
    }
  });
</script>

{#snippet marked(pieces: TextPiece[])}
  {#each pieces as { text, hit }, i (i)}{#if hit}<mark>{text}</mark>{:else}{text}{/if}{/each}
{/snippet}

<div class="matches" class:searching={search.searching}>
  <p class="status" aria-hidden="true">{found}</p>
  <!-- Always in the page, so that screen readers hear it when it is filled. -->
  <span class="sr-only" role="status">{said}</span>
  <div
    bind:this={list}
    id={MATCHES_ID}
    role="listbox"
    aria-label={t.settingsSearch.results}
    hidden={search.matches.length === 0}
  >
    {#each search.matches as { setting, label, detail }, index (index)}
      <!-- The keys are the field's; a press with the mouse leaves the focus there. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        class="match"
        class:current={index === search.current}
        id={matchId(index)}
        role="option"
        tabindex="-1"
        aria-selected={index === search.current}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => onChoose(index)}
      >
        <span class="name">{@render marked(label)}</span>
        {#if setting.place.length > 0}
          <span class="place">{setting.place.join(' → ')}</span>
        {/if}
        {#if detail}<span class="detail">{@render marked(detail)}</span>{/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .status {
    margin: 0;
    color: var(--text-muted);
  }

  .searching .status {
    margin: 0.3rem 0 0.5rem;
  }

  .match {
    display: flex;
    flex-direction: column;
    padding: 0.4rem 0.7rem;
    border-radius: 6px;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .match:hover {
    background: var(--row-hover);
  }

  /* As the current page in the navigation. */
  .match.current {
    background: var(--bg-raised);
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .match.current:hover {
    background: var(--row-hover);
  }

  .place,
  .detail {
    color: var(--text-muted);
    font-size: 0.9em;
  }

  /* The words found, as in the help. */
  mark {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
    color: inherit;
  }

  /* Forced colours drop the background and the shadow, and would make the marks loud. */
  @media (forced-colors: active) {
    .match.current {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }

    mark {
      background: none;
      color: inherit;
      font-weight: 700;
      text-decoration: underline;
    }
  }
</style>
