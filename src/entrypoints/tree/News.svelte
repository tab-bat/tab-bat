<script lang="ts">
  import { untrack } from 'svelte';
  import type { HelpPart } from '@/lib/help-links';
  import { t } from '@/lib/i18n';
  import Icon from './Icon.svelte';
  import {
    markShown,
    NEWS_DEPS,
    newsRange,
    newsTitles,
    readNews,
    type NewsDeps,
    type NewsShown,
  } from './news-notice';

  /**
   * What is new, once after a bigger update (decision 0020): a slim line at the top of the
   * tree, "New in 1.1: …", with "More" for the list (each with a link into the help) and ×,
   * which hides it. Once the line is in the page, it does not come again on this device.
   */
  let {
    onHelp,
    onClosed,
    deps = NEWS_DEPS,
  }: {
    onHelp: (part: HelpPart) => void;
    /** After ×: where the focus goes, since the button it was on is gone. */
    onClosed?: () => void;
    deps?: NewsDeps;
  } = $props();

  let shown = $state<NewsShown | undefined>();
  let open = $state(false);
  /** Hidden with × in this view: not shown again, also if an update is noted meanwhile. */
  let closed = false;

  async function check() {
    if (shown || closed) return;
    const found = await readNews(deps);
    if (found && !shown && !closed) shown = found;
  }

  // The update may be noted after the view started (the background opens the window and
  // gets the browser's event in either order).
  $effect(() => {
    const unwatch = deps.pending.watch((value) => {
      if (value !== null) void check();
    });
    untrack(() => void check());
    return unwatch;
  });

  // Once the line is in the page: shown, so not again (the work first, the marker last).
  $effect(() => {
    if (shown) void markShown(deps, shown.from);
  });

  function close() {
    const from = shown?.from;
    closed = true;
    shown = undefined;
    open = false;
    if (from !== undefined) void markShown(deps, from);
    onClosed?.();
  }

  const range = $derived(shown ? newsRange(shown) : undefined);
</script>

<div class="news" class:shown={shown !== undefined}>
  <!-- Always in the page, so that screen readers hear the line when it comes. -->
  <p class="line" role="status">
    {#if shown && range}<b>{t.news.newIn(...range)}</b> {newsTitles(shown)}{/if}
  </p>
  {#if shown}
    <button
      type="button"
      class="btn more"
      aria-expanded={open}
      aria-controls="news-list"
      onclick={() => (open = !open)}
    >
      {t.news.more}
    </button>
    <button
      type="button"
      class="btn-icon close"
      aria-label={t.news.close}
      title={t.news.close}
      onclick={close}
    >
      <Icon name="close" />
    </button>
    <div id="news-list" class="list" hidden={!open}>
      {#each shown.milestones as { milestone, entries } (milestone)}
        {#if shown.milestones.length > 1}
          <h2>{t.news.version(milestone)}</h2>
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
    </div>
  {/if}
</div>

<style>
  .news.shown {
    animation: tab-bat-appear var(--motion) ease-out;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    align-items: center;
    padding: var(--space-1) var(--space-2) var(--space-1) var(--space-3);
    border-bottom: 1px solid var(--border);
    background: var(--notice-bg);
  }

  .line {
    margin: 0;
  }

  .shown .line {
    flex: 1;
    min-width: 0;
    /* A slim line: two lines at most; "More" has everything. */
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .more {
    min-height: 24px;
    padding: 0 var(--space-2);
  }

  .list {
    flex-basis: 100%;
  }

  .list[hidden] {
    display: none;
  }

  h2 {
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
