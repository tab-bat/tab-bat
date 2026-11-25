<script lang="ts">
  import { flushSync } from 'svelte';
  import type { Attachment } from 'svelte/attachments';
  import type { ListId, NodeId } from '@/lib/tree/types';
  import {
    blockEnd,
    flatRows,
    RowHeights,
    rowsBetween,
    rowStarts,
    virtualItems,
    type EntryRow,
    type FlatRow,
    type RowGroup,
  } from '@/lib/tree/virtual-rows';
  import ListHead from './ListHead.svelte';
  import TreeItem from './TreeItem.svelte';
  import { setVirtualRows, type TreeClient } from './tree-client.svelte';

  /**
   * The virtual tree, an experiment (Settings → Labs): the rows of the tree as one flat
   * list, of which only those near the view are in the page; gaps of the right height stand
   * for the others, so that the scrollbar is as without it. The focused row, the one being
   * renamed and the rows being dragged stay in the page wherever they are: the keyboard,
   * the roving tab stop and a drag need them. See `virtual-rows.ts` for how heights are kept.
   */
  let {
    client,
    list,
    groups,
    shown,
  }: {
    client: TreeClient;
    /** The tree's list element, whose place in the page the rows are measured from. */
    list: HTMLElement;
    groups: RowGroup[];
    /** Whether an entry is shown (not hidden by a filtering search or a collapsed section). */
    shown: (id: NodeId) => boolean;
  } = $props();

  /** How far beyond the view rows are drawn, so that scrolling a little draws nothing new. */
  const OVERSCAN = 800;

  const rows = $derived(flatRows(client.nodes, groups, shown, (node) => client.expandedNow(node)));
  const indexOf = $derived.by(() => {
    // A plain lookup, made anew with the rows: no reactivity needed inside.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const map = new Map<string, number>();
    rows.forEach((row, index) => map.set(row.key, index));
    return map;
  });

  const heights = new RowHeights();
  /** Counts measurements that changed a height, so that the row positions follow. */
  let measured = $state(0);
  const starts = $derived.by(() => {
    void measured;
    return rowStarts(rows, heights);
  });

  /** The part of the list in view (with the margin), in the list's own heights. */
  let view = $state({ top: 0, bottom: 2 * OVERSCAN + 1000 });
  let pending = false;

  function updateView() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const top = -list.getBoundingClientRect().top;
      const next = { top: top - OVERSCAN, bottom: top + window.innerHeight + OVERSCAN };
      if (next.top !== view.top || next.bottom !== view.bottom) view = next;
    });
  }

  /** A row asked for from outside (a jump, a reveal), kept in the page until the next one. */
  let asked = $state<NodeId | undefined>();

  const range = $derived(rowsBetween(starts, view.top, view.bottom));
  const kept = $derived.by(() => {
    const ids = [
      client.focusId,
      client.tabStopId,
      client.renamingId,
      client.contextMenu?.nodeId,
      asked,
      ...client.dragIds,
    ];
    return ids.flatMap((id) => {
      const index = id === undefined ? undefined : indexOf.get(id);
      return index === undefined ? [] : [index];
    });
  });
  const items = $derived(virtualItems(starts, range, kept, (index) => rows[index]!.key));

  /** A drop after an expanded entry: the mark goes below the last row of its block. */
  const dropEndIndex = $derived.by(() => {
    const target = client.dropTarget;
    if (target?.position !== 'after') return undefined;
    const index = indexOf.get(target.id);
    if (index === undefined) return undefined;
    const end = blockEnd(rows, index);
    return end > index ? end : undefined;
  });

  /** The windows under each list's head, for its count. */
  const countOf = (listId: ListId) => groups.find((group) => group.listId === listId)?.ids.length;

  const observed = new WeakMap<Element, FlatRow>();
  const observer = new ResizeObserver((entries) => {
    let changed = false;
    for (const entry of entries) {
      const row = observed.get(entry.target);
      const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
      if (row && heights.set(row.key, row.kind, height)) changed = true;
    }
    if (changed) measured++;
  });

  /** Measures a drawn row: its height is kept for when it is out of the page again. */
  const measure =
    (row: FlatRow): Attachment<HTMLElement> =>
    (element) => {
      observed.set(element, row);
      observer.observe(element);
      return () => observer.unobserve(element);
    };

  $effect(() => {
    setVirtualRows({
      materialize(id) {
        if (!indexOf.has(id)) return false;
        asked = id;
        flushSync();
        return true;
      },
      rowTop(id) {
        const index = indexOf.get(id);
        if (index === undefined) return undefined;
        return list.getBoundingClientRect().top + starts[index]!;
      },
    });
    return () => setVirtualRows(undefined);
  });

  $effect(() => {
    updateView();
    window.addEventListener('scroll', updateView, { passive: true });
    window.addEventListener('resize', updateView);
    return () => {
      window.removeEventListener('scroll', updateView);
      window.removeEventListener('resize', updateView);
      observer.disconnect();
    };
  });
</script>

{#each items as item (item.key)}
  {#if item.gap}
    <li class="gap" role="none" style:height="{item.height}px"></li>
  {:else}
    {@const row = rows[item.index]!}
    {#if row.kind === 'list-head'}
      <ListHead
        {client}
        list={client.shownLists.find((one) => one.id === row.listId) ?? {
          id: row.listId,
          name: '',
        }}
        count={countOf(row.listId) ?? 0}
        collapsed={client.collapsedLists.includes(row.listId) && !client.filter}
        measure={measure(row)}
      />
    {:else}
      {@const entry = row as EntryRow}
      <TreeItem
        {client}
        id={entry.id}
        level={entry.level}
        last={entry.last}
        flat={{ row: entry, dropAfter: dropEndIndex === item.index, measure: measure(entry) }}
      />
    {/if}
  {/if}
{/each}

<style>
  /* Not an anchor for the browser's scroll anchoring: the rows are. */
  .gap {
    overflow-anchor: none;
    list-style: none;
  }
</style>
