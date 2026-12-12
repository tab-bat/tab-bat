<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { OverviewCounts, OverviewVariant } from '@/lib/tree/overview';
  import Icon from './Icon.svelte';

  /**
   * The numbers in the tree's head: open windows and tabs, and all of them. Four layouts
   * to choose from (`?head=a` … `?head=d` in the page address); a screen reader reads the
   * same sentence for each, the layout itself is hidden from it.
   */
  let {
    counts,
    variant,
    title,
  }: { counts: OverviewCounts; variant: OverviewVariant; title: string } = $props();

  const count = (value: number) => t.tree.overviewCount(value);
</script>

<div class="overview variant-{variant}" {title}>
  <span class="sr-only">{t.tree.overviewLabel(counts)}</span>
  {#if variant === 'b'}
    <!-- Two short rows: open, then all. -->
    <span class="shown rows" aria-hidden="true">
      <span class="word open-word">{t.tree.overviewOpenRow}</span>
      <span class="line">
        <span class="part">{t.tree.overviewWindows(counts.openWindows)}</span>
        · <span class="part">{t.tree.overviewTabs(counts.openTabs)}</span>
      </span>
      <span class="word">{t.tree.overviewTotalRow}</span>
      <span class="line">
        <span class="part">{t.tree.overviewWindows(counts.windows)}</span>
        · <span class="part">{t.tree.overviewTabs(counts.tabs)}</span>
      </span>
    </span>
  {:else}
    <span class="shown" aria-hidden="true">
      {#if variant === 'a'}
        <!-- Words, numbers and icons; the open part in the colour of open entries. -->
        <span class="part open">
          {t.tree.overviewOpen}
          <span class="num">{count(counts.openWindows)}</span><Icon name="window" />
          <span class="num">{count(counts.openTabs)}</span><Icon name="tab" />
        </span>
        ·
        <span class="part">
          {t.tree.overviewTotal}
          <span class="num">{count(counts.windows)}</span><Icon name="window" />
          <span class="num">{count(counts.tabs)}</span><Icon name="tab" />
        </span>
      {:else if variant === 'c'}
        <!-- Text only: open of all. -->
        <span class="part">{t.tree.overviewWindowsOf(counts.openWindows, counts.windows)}</span>
        ·
        <span class="part">{t.tree.overviewTabsOf(counts.openTabs, counts.tabs)}</span>
      {:else}
        <!-- An icon, then open of all: the shortest. -->
        <span class="part fraction">
          <Icon name="window" /><span class="num open-num">
            {count(counts.openWindows)}
          </span>/{count(counts.windows)}
        </span>
        <span class="part fraction">
          <Icon name="tab" /><span class="num open-num">{count(counts.openTabs)}</span>/{count(
            counts.tabs,
          )}
        </span>
      {/if}
    </span>
  {/if}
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
  }

  .overview :global(svg) {
    width: 1.15em;
    height: 1.15em;
    margin-left: 0.1em;
    vertical-align: -0.22em;
  }

  .num {
    font-variant-numeric: tabular-nums;
  }

  .open .num,
  .open-num {
    color: var(--text);
    font-weight: 600;
  }

  /* Icons need 3:1, text 4.5:1: only the icons carry the colour of open entries. */
  .open :global(svg) {
    color: var(--open);
  }

  .fraction + .fraction {
    margin-left: 0.6em;
  }

  .fraction :global(svg) {
    margin: 0 0.2em 0 0;
  }

  .rows {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 0.45em;
  }

  .word {
    font-weight: 600;
  }

  .open-word {
    color: var(--text);
  }

  /* The colour goes; the open numbers stay bold, the icons keep their shape. */
  @media (forced-colors: active) {
    .open :global(svg) {
      color: CanvasText;
    }
  }
</style>
