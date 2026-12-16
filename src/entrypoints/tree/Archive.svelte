<script lang="ts">
  import { openOptions } from '@/lib/options-link';
  import { t } from '@/lib/i18n';
  import { holdsKept } from '@/lib/tree/archive';
  import { DEFAULT_ARCHIVE_SIZE, UNLIMITED_ARCHIVE } from '@/lib/tree/sync';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { isMac } from '@/lib/platform';
  import type { NodeId, WindowNode } from '@/lib/tree/types';
  import Icon from './Icon.svelte';
  import VirtualTree from './VirtualTree.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let {
    client,
    windowIds,
    top = 0,
  }: {
    client: TreeClient;
    windowIds: NodeId[];
    /** The height of the bar above the tree: the heading stays just below it. */
    top?: number;
  } = $props();

  /** While searching, the archive shows its matches without being opened. */
  const searching = $derived(client.filter !== undefined);
  const open = $derived(searching ? windowIds.length > 0 : client.archiveOpen);
  /** With several lists, each archived window says which one it is in. */
  function badgeOf(id: NodeId): string | undefined {
    if (!client.showListHeads) return undefined;
    const listId = client.nodes.get(id)?.listId ?? 'main';
    const list = client.lists.find((l) => l.id === listId);
    return list ? client.listLabel(list) : undefined;
  }

  /** Newest first. */
  const sorted = $derived(
    [...windowIds].sort(
      (a, b) =>
        ((client.nodes.get(b) as WindowNode | undefined)?.archivedAt ?? 0) -
        ((client.nodes.get(a) as WindowNode | undefined)?.archivedAt ?? 0),
    ),
  );

  /** Drawn as the list is: only the rows near the view are in the page. */
  let list = $state<HTMLUListElement | undefined>();
  const groups = $derived([{ ids: sorted }]);
  const shown = (id: NodeId) => !client.searchHides(id);

  /**
   * Windows dragged (or moved with Ctrl+X) over any part of the archive go to its top: it is one
   * place, so its rows are not asked (the events are taken on their way down). The line above the
   * first row marks it, and the heading, which stays in view and is all there is of a collapsed or
   * empty archive. Tabs and the rest find their places at the rows as everywhere.
   */
  let over = $state(false);
  const marked = $derived(over && client.archiveTakes);
  // Also when the drag ends elsewhere or by Escape: the next one starts unmarked.
  $effect(() => {
    if (client.dragIds.length === 0) over = false;
  });

  /** The pointer is over the archive. Whether the archive takes part at all (`archiveDrop`). */
  function aim(event: MouseEvent): boolean {
    if (client.archiveDrop === undefined) return false;
    event.stopPropagation();
    const copying = client.dragging && (isMac ? event.altKey : event.ctrlKey);
    over = client.archiveTakes && !copying;
    const first = over && open ? sorted.find((id) => shown(id)) : undefined;
    if (client.dropTarget?.id !== first || client.dropTarget?.position !== 'before') {
      client.dropTarget = first === undefined ? undefined : { id: first, position: 'before' };
    }
    if (client.dragging) {
      client.drag.refuse(over ? undefined : 'archive');
      client.drag.overArchive = over;
    }
    return true;
  }

  function leave() {
    over = false;
    client.dropTarget = undefined;
    client.drag.refuse(undefined);
    client.drag.overArchive = false;
  }

  function onDragOver(event: DragEvent) {
    if (!aim(event) || !over) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  }

  function onDragLeave(event: DragEvent) {
    if (client.archiveDrop === undefined) return;
    event.stopPropagation();
    const section = event.currentTarget as HTMLElement;
    if (!section.contains(event.relatedTarget as Node | null)) leave();
  }

  function onDrop(event: DragEvent) {
    if (!aim(event)) return;
    event.preventDefault();
    const ids = client.dragIds;
    const takes = over;
    leave();
    client.dragIds = [];
    client.drag.reset();
    if (takes) client.moveToArchive(ids);
  }

  /** While moving without dragging: the mark follows the pointer, and a click places them. */
  function onMovePointer(event: PointerEvent) {
    if (client.moveIds.length > 0) aim(event);
  }

  function onClickWhileMoving(event: MouseEvent) {
    if (client.moveIds.length === 0 || client.archiveDrop === undefined) return;
    const target = event.target as Element;
    // The arrow of a row still folds, and the archive's own buttons stay what they are; its
    // heading too, where it takes nothing.
    if (target.closest('.row .toggle, .link, .clear')) return;
    if (!client.archiveTakes && target.closest('.header')) return;
    event.preventDefault();
    event.stopPropagation();
    over = false;
    if (client.archiveTakes) client.finishMovingIntoArchive();
  }

  /**
   * Deletes every archived window, after asking; undo brings them back. Those with something the
   * user chose to keep are named: the archive itself would never delete them.
   */
  async function clearArchive() {
    const kept = windowIds.filter((id) => holdsKept((n) => client.nodes.get(n), id)).length;
    const yes = await confirmAction({
      title: t.dialogs.clearArchiveConfirm(windowIds.length),
      text: t.dialogs.clearArchiveUndo(kept, windowIds.length),
      action: t.dialogs.clearArchive,
      danger: true,
    });
    if (!yes) return;
    client.sendBatch(
      t.dialogs.clearArchive,
      windowIds.map((nodeId) => ({ type: 'delete', nodeId })),
      { step: 'deleted' },
    );
  }

  /** What the archive keeps: set at each list; one text if they all agree. */
  const keeps = $derived.by(() => {
    const sizes = new Set(client.lists.map((list) => list.archiveSize ?? DEFAULT_ARCHIVE_SIZE));
    if (sizes.size !== 1) return t.dialogs.archivePerList;
    const [size] = sizes;
    return size! < 0 || size === UNLIMITED_ARCHIVE
      ? t.dialogs.archiveKeepsAll
      : size === 0
        ? t.dialogs.archiveOff
        : t.dialogs.archiveKeepsLast(size!);
  });
</script>

{#if !searching || windowIds.length > 0}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
  <section
    class="archive"
    style:--archive-top="{top}px"
    ondragovercapture={onDragOver}
    ondragleavecapture={onDragLeave}
    ondropcapture={onDrop}
    onpointermovecapture={onMovePointer}
    onpointerleave={() => client.moveIds.length > 0 && over && leave()}
    onclickcapture={onClickWhileMoving}
  >
    <!-- Ctrl+A here selects the archive first (see keyboard.ts). -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="header"
      class:drop={marked}
      class:takes={client.archiveTakes}
      data-archive-head
      ondragover={() => client.dragging && client.drag.refuse('archive')}
      ondragleave={() => client.dragging && client.drag.refuse(undefined)}
    >
      <button
        type="button"
        class="toggle"
        class:collapsed={!open}
        aria-expanded={open}
        title={t.dialogs.archiveEmptyHint}
        disabled={searching}
        onclick={() => client.toggleArchive()}
      >
        <Icon name="chevron" />
        {t.dialogs.archive}
        <span class="count">{windowIds.length}</span>
      </button>
      {#if open && !searching}
        <span class="size">
          {keeps} ·
          <button type="button" class="link" onclick={() => void openOptions('lists')}>
            {t.dialogs.settings}
          </button>
        </span>
      {/if}
    </div>
    {#if open}
      {#if sorted.length === 0}
        <p class="hint">{t.dialogs.archiveEmptyHint}</p>
      {:else}
        <ul class="tree" bind:this={list}>
          {#if list}
            <VirtualTree {client} {list} {groups} {shown} {badgeOf} />
          {/if}
        </ul>
        {#if !searching}
          <div class="footer">
            <button type="button" class="clear" onclick={clearArchive}>
              {t.dialogs.clearArchive}
            </button>
          </div>
        {/if}
      {/if}
    {/if}
  </section>
{/if}

<style>
  /* Marked as a list's head is: a line in the drop colour, not grey alone. */
  .header.drop .toggle {
    outline: var(--drop-width, 2px) solid var(--drop);
    outline-offset: calc(-1 * var(--drop-width, 2px));
    background: var(--row-hover);
  }

  /* What is dragged may not land on the heading: grayed out while dragging (Labs). */
  :global(main.drop-greyed) .header:not(.takes) {
    opacity: 0.38;
    filter: grayscale(1);
  }

  .footer {
    display: flex;
    justify-content: flex-end;
    padding: 0.4rem 0;
  }

  .clear {
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: var(--danger);
    font: inherit;
    cursor: pointer;
  }

  .clear:hover {
    background: var(--row-hover);
  }

  /*
   * Its own grey ground: scrolled past the heading, it is clear that this is the
   * archive, not the list. The heading stays at the top while inside.
   */
  .archive {
    margin: 0.5rem 0.25rem 1rem;
    padding: 0 0.25rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    background: var(--archive-bg);
  }

  .header {
    position: sticky;
    top: var(--archive-top, 0);
    z-index: 1;
    padding: 0.3rem 0 0.2rem;
    background: var(--archive-bg);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
  }

  /* It stays in place under the top: focused there, it needs no room above it. */
  .header,
  .header :global(*) {
    scroll-margin-top: 0;
  }

  .toggle {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.15rem 0.3rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .toggle:hover:not(:disabled) {
    background: var(--row-hover);
  }

  .toggle :global(svg) {
    transform: rotate(90deg);
    transition: transform var(--motion);
  }

  .toggle.collapsed :global(svg) {
    transform: none;
  }

  .count {
    font-weight: normal;
  }

  .size {
    color: var(--text-muted);
    font-size: 0.85em;
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  .tree {
    margin: 0;
    padding: 0.25rem 0 0;
    /* Archived windows are a little quieter than saved ones. */
    opacity: 0.8;
  }

  .hint {
    margin: 0.4rem 0.3rem;
    color: var(--text-muted);
    font-size: 0.9em;
  }
</style>
