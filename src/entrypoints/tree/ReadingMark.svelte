<script lang="ts">
  /**
   * Tab by tab: a saved tab that waits to be opened. The one that opens next (by the reading
   * mark, the queue or the window's order) has a small pill with a bookmark and a word; in a
   * narrow side panel the bookmark alone, its name stays. The others of the queue have their
   * place as a number. Not by colour alone: the icon, the word and the number say it, the frame
   * stays in forced colours.
   *
   * While tabs that can join the queue are dragged, it is a place to drop them (`grows`), and
   * says so while they are over it (`aimed`). TreeItem handles the events, by `data-queue-place`.
   */
  import Icon from './Icon.svelte';

  let {
    place,
    text,
    title,
    grows = false,
    aimed,
    aimedShort,
  }: {
    /** The place in the queue; the first one is the tab that opens next. */
    place: number;
    text: string;
    title: string;
    grows?: boolean;
    /** What dropping here does, while the dragged tabs are over it. */
    aimed?: string;
    /** The same for a narrow side panel, where the whole text would push the title away. */
    aimedShort?: string;
  } = $props();
</script>

<span
  class="reading-mark"
  class:number={place > 1}
  class:grows
  class:aimed={aimed !== undefined}
  role="img"
  aria-label={title}
  {title}
  data-queue-place={place}
  data-short={aimedShort}
>
  {#if aimed !== undefined}
    <span class="word">{aimed}</span>
  {:else if place > 1}
    {text}
  {:else}
    <Icon name="reading-mark" /><span class="word">{text}</span>
  {/if}
</span>

<style>
  .reading-mark {
    position: relative;
    display: inline-flex;
    flex: none;
    gap: 0.2rem;
    align-items: center;
    padding: 0 0.35rem;
    border: 1px solid var(--accent);
    border-radius: 999px;
    color: var(--accent-text);
    font-size: 0.75rem;
    line-height: 1.35;
    white-space: nowrap;
    cursor: default;
  }

  .reading-mark > :global(svg) {
    color: var(--accent);
  }

  /* A place in the queue: as wide as high at least, digits of one width. */
  .number {
    justify-content: center;
    min-width: 1.2rem;
    font-variant-numeric: tabular-nums;
  }

  /* A little larger while it takes the dragged tabs, without moving anything in the row. The
     area around it belongs to it, at least 24 px high. */
  .grows {
    transform: scale(1.15);
    /* Away from the title before it. */
    transform-origin: left center;
    transition: transform var(--motion) ease-out;
  }

  .grows::before {
    content: '';
    position: absolute;
    inset: -4px;
  }

  .aimed {
    background: var(--accent);
    color: var(--on-accent);
  }

  /* A narrow side panel: the bookmark alone, and the place alone while tabs are over
     it; the name stays for screen readers and the tooltip. */
  @media (max-width: 25rem) {
    .reading-mark {
      padding: 0 0.15rem;
    }

    .word {
      display: none;
    }

    .aimed::after {
      content: attr(data-short);
    }
  }

  @media (forced-colors: active) {
    .reading-mark {
      border-color: CanvasText;
      color: CanvasText;
    }

    .reading-mark > :global(svg) {
      color: inherit;
    }

    .aimed {
      border-color: Highlight;
      outline: 2px solid Highlight;
    }
  }
</style>
