<script lang="ts">
  import { flushSync } from 'svelte';
  import type { ListId, NodeId } from '@/lib/tree/types';
  import {
    blockEnd,
    draggedRows,
    flatRows,
    treeRowHeights,
    type EntryRow,
    type FlatRow,
    type RowGroup,
  } from '@/lib/tree/virtual-rows';
  import { faintPlaces, rowPlaces, takesDrop } from '@/lib/tree/drop-place';
  import ListHead from './ListHead.svelte';
  import TreeItem from './TreeItem.svelte';
  import { addVirtualRows, type TreeClient } from './tree-client.svelte';
  import { VirtualView } from './virtual-view.svelte';

  /**
   * The tree, a virtual list: the rows of the tree as one flat list, of which only those near
   * the view are in the page; gaps of the right height stand for the others, so that the
   * scrollbar is as with all rows drawn. The focused row, the one being
   * renamed and the rows being dragged stay in the page wherever they are: the keyboard,
   * the roving tab stop and a drag need them. See `virtual-rows.ts` for how heights are kept.
   * The main list and the archive each have one, in Tab-Bat's window and in the side panel.
   */
  let {
    client,
    list,
    groups,
    shown,
    badgeOf,
  }: {
    client: TreeClient;
    /** The tree's list element, whose place in the page the rows are measured from. */
    list: HTMLElement;
    groups: RowGroup[];
    /** Whether an entry is shown (not hidden by a filtering search or a collapsed section). */
    shown: (id: NodeId) => boolean;
    /** The list a window is in, shown on its row (in the archive, with several lists). */
    badgeOf?: (id: NodeId) => string | undefined;
  } = $props();

  const rows = $derived(flatRows(client.nodes, groups, shown, (node) => client.expandedNow(node)));
  const indexOf = $derived.by(() => {
    // A plain lookup, made anew with the rows: no reactivity needed inside.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const map = new Map<string, number>();
    rows.forEach((row, index) => map.set(row.key, index));
    return map;
  });

  const view = new VirtualView<FlatRow>({
    rows: () => rows,
    list: () => list,
    heights: treeRowHeights(),
  });

  /** A row asked for from outside (a jump, a reveal), kept in the page until the next one. */
  let asked = $state<NodeId | undefined>();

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
  const items = $derived(view.items(kept));
  /** The rows being dragged, each with everything inside it: they are dimmed together. */
  const dragged = $derived(
    draggedRows(
      rows,
      client.dragIds.flatMap((id) => indexOf.get(id) ?? []),
    ),
  );

  /** A drop after an expanded entry: the mark goes below the last row of its block. */
  const dropEndIndex = $derived.by(() => {
    const target = client.dropTarget;
    if (target?.position !== 'after') return undefined;
    const index = indexOf.get(target.id);
    if (index === undefined) return undefined;
    const end = blockEnd(rows, index);
    return end > index ? end : undefined;
  });

  /** The entry shown at a place in the list (not a list's head), if any. */
  const entryAt = (index: number): NodeId | undefined => {
    const row = rows[index];
    return row && row.kind !== 'list-head' ? row.id : undefined;
  };

  /*
   * The experiments for dragging (Labs): each reads what it needs only while it is on and
   * entries are dragged, so that with all of them off a drag draws as before.
   */
  const labs = $derived(client.drag.labs);
  /** Where the row under the pointer is, for the faint places around it. */
  const hoverIndex = $derived.by(() => {
    if (labs.dropPlaces === 'off' || !client.dragging) return undefined;
    const id = client.drag.hoverId;
    return id === undefined ? undefined : indexOf.get(id);
  });
  /** The faint places of a row near the pointer. */
  function faintAt(index: number, id: NodeId) {
    if (hoverIndex === undefined || dragged.has(index)) return undefined;
    if (Math.abs(index - hoverIndex) > 3) return undefined;
    return faintPlaces(
      labs.dropPlaces,
      index - hoverIndex,
      rowPlaces(client.nodes, client.dragIds, id, { alone: client.dragAlone }),
    );
  }
  /** Whether a row is grayed out: nothing dragged may land there. */
  function greyedAt(index: number, id: NodeId): boolean {
    if (!labs.dropGreyed || !client.dragging || dragged.has(index)) return false;
    return !takesDrop(client.nodes, client.dragIds, id, { alone: client.dragAlone });
  }
  /**
   * At the end of a block with the level picked by the pointer: how many levels further left
   * the mark starts, and where the ring for the other level goes (relative to the row).
   */
  const endMark = $derived.by(() => {
    if (!labs.dropLevel || !client.dragging) return undefined;
    const target = client.dropTarget;
    if (target?.position !== 'after') return undefined;
    const index = indexOf.get(target.id);
    if (index === undefined) return undefined;
    const at = dropEndIndex ?? index;
    const end = rows[at];
    const own = rows[index];
    if (!end || end.kind === 'list-head' || !own || own.kind === 'list-head') return undefined;
    const next = rows[at + 1];
    const floor = next && next.kind !== 'list-head' ? next.level : 1;
    if (floor > end.level) return undefined;
    const shift = own.level - end.level;
    const other = shift < 0 ? 0 : end.level - 1 >= floor ? -1 : undefined;
    return { at, shift, ring: other };
  });

  /** The windows under each list's head, for its count. */
  const countOf = (listId: ListId) => groups.find((group) => group.listId === listId)?.ids.length;

  $effect(() =>
    addVirtualRows({
      materialize(id) {
        if (!indexOf.has(id)) return false;
        asked = id;
        flushSync();
        return true;
      },
      rowTop(id) {
        const index = indexOf.get(id);
        return index === undefined ? undefined : view.rowTop(index);
      },
    }),
  );

  $effect(() => view.start());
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
        measure={view.measure(row)}
      />
    {:else}
      {@const entry = row as EntryRow}
      <TreeItem
        {client}
        id={entry.id}
        level={entry.level}
        last={entry.last}
        listBadge={entry.level === 1 ? badgeOf?.(entry.id) : undefined}
        flat={{
          row: entry,
          dropAfter: dropEndIndex === item.index,
          dimmed: dragged.has(item.index),
          measure: view.measure(entry),
          above: entryAt(item.index - 1),
          below: entryAt(item.index + 1),
          faint: faintAt(item.index, entry.id),
          greyed: greyedAt(item.index, entry.id),
          endShift: endMark?.at === item.index ? endMark.shift : undefined,
          ring: endMark?.at === item.index ? endMark.ring : undefined,
        }}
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
