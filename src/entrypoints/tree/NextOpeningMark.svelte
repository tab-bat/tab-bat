<script lang="ts">
  /**
   * Tab by tab: a window went with its last open tab and opens again with the next in a
   * moment. A small pill with a turning ring; with reduced motion the ring stands still.
   * Shown at the window's row, at the next tab's row and in the sticky window head.
   */
  let { text, title }: { text: string; title: string } = $props();
</script>

<span class="next-opening" role="img" aria-label={text} {title}>
  <span class="spinner" aria-hidden="true"></span>
  <span class="word">{text}</span>
</span>

<style>
  /* The pill of the row marks (as for a window from the archive or one just closed). */
  .next-opening {
    display: inline-flex;
    flex: none;
    gap: 0.2rem;
    align-items: center;
    padding: 0 0.35rem;
    border: 1px dashed var(--ghost-line);
    border-radius: 999px;
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.35;
    white-space: nowrap;
    cursor: default;
  }

  .spinner {
    flex: none;
    box-sizing: border-box;
    width: 0.7rem;
    height: 0.7rem;
    border: 1.5px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: next-opening-turn 0.9s linear infinite;
  }

  /* Reduced motion (the setting, or the system's through it): a ring that stands still. */
  :global(:root[data-motion='off']) .spinner {
    animation: none;
  }

  @keyframes next-opening-turn {
    to {
      transform: rotate(1turn);
    }
  }
</style>
