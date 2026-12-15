<script lang="ts">
  import { flushSync } from 'svelte';
  import type { ListId, NodeId } from '@/lib/tree/types';
  import {
    blockEnd,
    draggedRows,
    flatRows,
    ghostPlace,
    treeRowHeights,
    withGhost,
    type EntryRow,
    type RowGroup,
    type ViewRow,
  } from '@/lib/tree/virtual-rows';
  import { faintPlaces, rowPlaces, takesDrop, targetBlock } from '@/lib/tree/drop-place';
  import DropGhost from './DropGhost.svelte';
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

  /** A plain lookup from a row's key to its place, made anew with the rows. */
  function lookup(list: readonly ViewRow[]): Map<string, number> {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const map = new Map<string, number>();
    list.forEach((row, index) => map.set(row.key, index));
    return map;
  }

  /** The rows of the tree, without the copy of the dragged entries. */
  const treeRows = $derived(
    flatRows(client.nodes, groups, shown, (node) => client.expandedNow(node)),
  );
  /**
   * While dragging with the preview at the landing spot (an experiment in Labs): a faint copy
   * of the dragged entries where they would land, a row of the view only.
   */
  const ghost = $derived.by(() => {
    if (client.drag.labs.dropPlaces !== 'preview' || !client.dragging) return undefined;
    return ghostPlace(treeRows, lookup(treeRows), client.dropTarget);
  });
  const rows = $derived(withGhost(treeRows, ghost));
  const indexOf = $derived(lookup(rows));

  const view = new VirtualView<ViewRow>({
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

  /**
   * The entry shown at a place in the list (not a list's head), if any; past the copy of the
   * dragged entries in the direction given.
   */
  const entryAt = (index: number, step: -1 | 1): NodeId | undefined => {
    let row = rows[index];
    if (row?.kind === 'ghost') row = rows[index + step];
    return row && row.kind !== 'list-head' && row.kind !== 'ghost' ? row.id : undefined;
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
   * A drop after an expanded entry, marked below the last row of its block: how many levels
   * further left than that row the mark starts, at the level the entries land on.
   */
  const endMark = $derived.by(() => {
    if (dropEndIndex === undefined || !client.dragging) return undefined;
    const end = rows[dropEndIndex];
    const own = indexOf.get(client.dropTarget?.id ?? '');
    const row = own === undefined ? undefined : rows[own];
    if (!end || end.kind === 'list-head' || !row || row.kind === 'list-head') return undefined;
    return { at: dropEndIndex, shift: row.level - end.level };
  });

  /**
   * The rows of the block the entries would land in, tinted while dragging (an experiment in
   * Labs): from the block's own row to the last row inside it.
   */
  const tinted = $derived.by(() => {
    if (labs.dropPlaces !== 'block' || !client.dragging) return undefined;
    const id = targetBlock(client.nodes, client.dropTarget);
    const index = id === undefined ? undefined : indexOf.get(id);
    return index === undefined ? undefined : { from: index, to: blockEnd(rows, index) };
  });
  /**
   * The tree lines passing the copy of the dragged entries on the left, as for a row of its
   * level there: those of the row above, with that row's own line where it is the parent.
   */
  function ghostGuides(index: number, level: number): { guides: boolean[]; end: boolean } {
    const up = rows[index - 1];
    const down = rows[index + 1];
    const end = !down || down.kind === 'list-head' || down.level < level;
    if (!up || up.kind === 'list-head' || up.kind === 'ghost') return { guides: [], end };
    const guides = up.level === level - 1 ? [...up.guides, !up.last] : up.guides;
    return { guides: guides.slice(0, Math.max(0, level - 2)), end };
  }
  const tintedAt = (index: number) =>
    tinted !== undefined && index >= tinted.from && index <= tinted.to;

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
    {#if row.kind === 'ghost'}
      <DropGhost
        {client}
        level={row.level}
        windowId={row.windowId}
        lines={ghostGuides(item.index, row.level)}
        above={entryAt(item.index - 1, -1)}
        below={entryAt(item.index + 1, 1)}
        measure={view.measure(row)}
      />
    {:else if row.kind === 'list-head'}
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
          above: entryAt(item.index - 1, -1),
          below: entryAt(item.index + 1, 1),
          faint: faintAt(item.index, entry.id),
          greyed: greyedAt(item.index, entry.id),
          endShift: endMark?.at === item.index ? endMark.shift : undefined,
          tinted: tintedAt(item.index),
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
