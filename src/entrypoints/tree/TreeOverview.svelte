<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { OverviewCounts } from '@/lib/tree/overview';
  import Icon from './Icon.svelte';

  /**
   * The numbers in the tree's head: a window icon with open/all windows, a tab icon with
   * open/all tabs, the open numbers bold. The tooltip and a screen reader get the same
   * sentence ("4 of 25 windows open, 23 of 4,233 tabs open"); the short form is hidden from
   * a screen reader. The tooltip sits on the visible part for the mouse; a screen reader that
   * reads titles too may hear the sentence twice there, as it did with the old counter.
   */
  let { counts, version }: { counts: OverviewCounts; version: string } = $props();

  const label = $derived(t.tree.overviewLabel(counts));
  const count = (value: number) => t.tree.overviewCount(value);
</script>

<!-- The numbers as data too, for the store pictures' script, which must not parse the text. -->
<div
  class="overview"
  title={t.tree.overviewTitle(label, version)}
  data-open-windows={counts.openWindows}
  data-windows={counts.windows}
  data-open-tabs={counts.openTabs}
  data-tabs={counts.tabs}
>
  <span class="sr-only">{label}</span>
  <span class="shown" aria-hidden="true">
    <span class="part">
      <Icon name="window" /><span class="open">{count(counts.openWindows)}</span>/{count(
        counts.windows,
      )}
    </span>
    <span class="part">
      <Icon name="tab" /><span class="open">{count(counts.openTabs)}</span>/{count(counts.tabs)}
    </span>
  </span>
</div>

<style>
  /*
   * Its width as one line decides whether it stays beside the buttons (see the toolbar in
   * App.svelte); on a line of its own it wraps between its parts, and nothing of it is cut.
   */
  .overview {
    flex: 1 1 auto;
    min-width: 0;
    color: var(--text-muted);
    font-size: 0.85em;
    line-height: 1.25;
  }

  .part {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .part + .part {
    margin-left: 0.6em;
  }

  .overview :global(svg) {
    width: 1.15em;
    height: 1.15em;
    margin-right: 0.2em;
    vertical-align: -0.22em;
  }

  /* Weight, not colour, marks the open number: it stays in forced colors too. */
  .open {
    color: var(--text);
    font-weight: 600;
  }
</style>
