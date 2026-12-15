<script lang="ts">
  import { isMac } from '@/lib/platform';
  import { t } from '@/lib/i18n';
  import type { ListInfo } from '@/lib/tree/lists';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';
  import type { Attachment } from 'svelte/attachments';

  /**
   * The head of a list in the tree, when several lists are shown: folds the list, takes
   * dropped entries into it (and entries moved with Ctrl+X, placed with a click or Ctrl+V:
   * the only place to put them into an empty list), and has a context menu of its own. The
   * arrow keys stop on it as on rows (see `treeStops` in keyboard.ts); Ctrl+V of a text with
   * it focused pastes at the end of its list. Tabs put on it go into a new saved window there.
   */
  let {
    client,
    list,
    count,
    collapsed,
    measure,
  }: {
    client: TreeClient;
    list: ListInfo;
    /** Its windows, without the archived ones. */
    count: number;
    collapsed: boolean;
    /** Measures its height (the tree is a virtual list). */
    measure: Attachment<HTMLElement>;
  } = $props();

  /** A drag, or the pointer while entries are on the move, is over the head. */
  let over = $state(false);
  const drop = $derived(over && client.dragIds.length > 0);

  /** While moving without dragging: the head is the mark, not a row the pointer left. */
  function onMovePointer() {
    if (client.moveIds.length === 0) return;
    over = true;
    client.dropTarget = undefined;
  }

  /** While moving without dragging, a click (or Enter) places the entries in the list. */
  function onClickWhileMoving(event: MouseEvent) {
    if (client.moveIds.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    over = false;
    client.finishMovingIntoList(list.id);
  }
</script>

<li
  class="list-head"
  role="presentation"
  data-list-head={list.id}
  class:drop
  {@attach measure}
  ondragover={(event) => {
    if (client.dragIds.length === 0) return;
    event.preventDefault();
    over = true;
    if (client.dragging) client.drag.overHead(list.id);
  }}
  ondragleave={() => {
    over = false;
    if (client.dragging) client.drag.overHead(undefined);
  }}
  onpointermove={onMovePointer}
  onpointerleave={() => (over = false)}
  onclickcapture={onClickWhileMoving}
  oncontextmenu={(event) => {
    event.preventDefault();
    client.contextMenu = {
      nodeId: '',
      listId: list.id,
      x: event.clientX,
      y: event.clientY,
    };
  }}
  ondrop={(event) => {
    event.preventDefault();
    over = false;
    // Ctrl (⌥ on a Mac) copies, as on rows.
    client.moveToList(client.dragIds, list.id, isMac ? event.altKey : event.ctrlKey);
  }}
>
  <button
    type="button"
    class="list-toggle"
    class:collapsed
    aria-expanded={!collapsed}
    onclick={() => client.toggleList(list.id)}
  >
    <Icon name="chevron" />
    <span class="list-name">{client.listLabel(list)}</span>
    {#if client.privacyOf(list.id)}
      <span class="list-private" title={client.privacyOf(list.id)}><Icon name="private" /></span>
    {/if}
    <span class="count">{t.tree.listCount(count)}</span>
  </button>
</li>

<style>
  /*
   * A list's head: like a section heading, a bit stronger. Its gap above is inside it, so
   * that its measured height (the tree is a virtual list) includes it.
   */
  .list-head {
    list-style: none;
    padding-top: 0.5rem;
    border-bottom: 1px solid var(--border);
  }

  /* Marked as a window is as a target ("into this"): a line in the drop colour, not grey alone. */
  .list-head.drop .list-toggle {
    outline: var(--drop-width, 2px) solid var(--drop);
    outline-offset: calc(-1 * var(--drop-width, 2px));
    background: var(--row-hover);
  }

  /* A private list or the private windows. */
  .list-private {
    display: grid;
    flex: none;
    place-items: center;
    color: var(--text-muted);
  }

  .list-toggle {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    width: 100%;
    padding: 0.3rem 0.4rem;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }

  /* Only the chevron turns, not the icon of a private list. */
  .list-toggle > :global(svg) {
    transform: rotate(90deg);
  }

  .list-toggle.collapsed > :global(svg) {
    transform: none;
  }

  .list-toggle .count {
    margin-left: auto;
    font-weight: normal;
    color: var(--text-muted);
  }
</style>
