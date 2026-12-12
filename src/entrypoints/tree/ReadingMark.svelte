<script lang="ts">
  /**
   * Tab by tab: the saved tab that opens next, by the reading mark of its window. A small pill
   * with a bookmark and a word; in a narrow side panel the bookmark alone, its name stays.
   * Not by colour alone: the icon and the word say it, the frame stays in forced colours.
   */
  import Icon from './Icon.svelte';

  let { text, title }: { text: string; title: string } = $props();
</script>

<span class="reading-mark" role="img" aria-label={title} {title}>
  <Icon name="reading-mark" /><span class="word">{text}</span>
</span>

<style>
  .reading-mark {
    display: inline-flex;
    flex: none;
    gap: 0.2rem;
    align-items: center;
    padding: 0 0.35rem;
    border: 1px solid currentColor;
    border-radius: 999px;
    color: var(--accent);
    font-size: 0.75rem;
    line-height: 1.35;
    white-space: nowrap;
    cursor: default;
  }

  /* A narrow side panel: the bookmark alone; the name stays for screen readers and the tooltip. */
  @media (max-width: 25rem) {
    .reading-mark {
      padding: 0 0.15rem;
    }

    .word {
      display: none;
    }
  }

  @media (forced-colors: active) {
    .reading-mark {
      border-color: CanvasText;
      color: CanvasText;
    }
  }
</style>
