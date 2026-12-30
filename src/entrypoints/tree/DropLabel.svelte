<script lang="ts">
  import { t } from '@/lib/i18n';
  import { windowOf } from '@/lib/tree/rules';
  import { dropWords, entryName, labelPlace, shortened } from '@/lib/tree/drop-place';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * The label at the pointer while dragging: where the entries land, "Into ›Videos‹",
   * "After ›Title‹", "Below ›Window‹, last", or in gray why nothing may land where the
   * pointer is. The same text goes to a live region for
   * screen readers. It names entries of private windows too: on screen only, it is never
   * stored or logged.
   */
  let { client }: { client: TreeClient } = $props();

  const on = $derived(client.dragging);

  /** The name of an entry for the label, or its kind where it has none. */
  function nameOf(id: string): string {
    const name = entryName(client.nodes, id, client.windowLabel);
    const node = client.nodes.get(id);
    const kind =
      node?.type === 'window'
        ? t.treeItem.kindWindow
        : node?.type === 'note'
          ? t.treeItem.kindNote
          : node?.type === 'separator'
            ? t.treeItem.kindSeparator
            : node?.type === 'group'
              ? t.treeItem.kindGroup
              : t.treeItem.kindTab;
    return shortened(name || kind);
  }

  const label = $derived.by((): { text: string; refused: boolean } | undefined => {
    const { stray } = client.drag;
    if (stray !== undefined) return { text: t.tree.dropRefused[stray], refused: true };
    if (!on) return undefined;
    const refusal = client.drag.refusal;
    if (client.drag.overArchive) {
      const text = t.tree.dropIntoArchive(client.archiveDrop?.length ?? 0, client.dragIds.length);
      return { text, refused: false };
    }
    if (client.drag.overList !== undefined) {
      const list = client.shownLists.find((one) => one.id === client.drag.overList);
      return list
        ? { text: t.tree.dropIntoList(client.listLabel(list)), refused: false }
        : undefined;
    }
    if (refusal !== undefined) {
      // Why nothing may land here, where it is grayed out.
      return { text: t.tree.dropRefused[refusal], refused: true };
    }
    const queued = client.queueTarget;
    if (queued !== undefined) {
      const place = client.queuePlace(queued, windowOf(client.nodes, queued)?.id);
      if (place === undefined) return undefined;
      return { text: t.treeItem.queueAt(client.queueLands(place)), refused: false };
    }
    const target = client.dropTarget;
    if (!target) return undefined;
    const words = dropWords(client.nodes, target);
    return { text: t.tree.dropWhere[words.kind](nameOf(words.id)), refused: false };
  });

  /**
   * Kept inside the view: below the dragged row's image, above the pointer near the bottom.
   * It starts right of the pointer, clear of the box and "+" the system's cursor shows for
   * moving and copying (about 20 px right of its tip on Windows).
   */
  let width = $state(0);
  let height = $state(0);
  const place = $derived.by(() => {
    const point = client.drag.point;
    if (!point) return undefined;
    return labelPlace(
      point,
      { width, height },
      { width: window.innerWidth, height: window.innerHeight },
    );
  });
</script>

<!-- The same words for screen readers, said when they change. -->
<div class="sr-only" aria-live="polite" data-drop-announce>
  {label?.text ?? ''}
</div>
{#if label && place}
  <div
    class="drop-label"
    class:refused={label.refused}
    aria-hidden="true"
    data-drop-label
    style:left="{place.left}px"
    style:top="{place.top}px"
    bind:clientWidth={width}
    bind:clientHeight={height}
  >
    {label.text}
  </div>
{/if}

<style>
  .drop-label {
    position: fixed;
    z-index: 20;
    max-width: min(260px, calc(100vw - 8px));
    overflow: hidden;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--drop);
    box-shadow: 0 1px 4px rgb(0 0 0 / 25%);
    color: var(--on-accent);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.4;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }

  .drop-label.refused {
    background: var(--text-muted);
    color: var(--bg);
  }

  @media (forced-colors: active) {
    .drop-label {
      border: 1px solid CanvasText;
    }
  }
</style>
