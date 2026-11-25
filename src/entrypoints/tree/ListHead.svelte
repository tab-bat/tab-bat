<script lang="ts">
  import { isMac } from '@/lib/platform';
  import { t } from '@/lib/i18n';
  import type { ListInfo } from '@/lib/tree/lists';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';
  import type { Attachment } from 'svelte/attachments';

  /**
   * The head of a list in the tree, when several lists are shown: folds the list, takes
   * dropped entries into it, and has a context menu of its own.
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
    /** In the virtual tree: measures its height. */
    measure?: Attachment<HTMLElement>;
  } = $props();

  /** A drag is over the head. */
  let drop = $state(false);
</script>

<li
  class="list-head"
  role="presentation"
  class:drop
  {@attach measure}
  ondragover={(event) => {
    if (client.dragIds.length === 0) return;
    event.preventDefault();
    drop = true;
  }}
  ondragleave={() => (drop = false)}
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
    drop = false;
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
  /* A list's head: like a section heading, a bit stronger. */
  .list-head {
    list-style: none;
    margin-top: 0.5rem;
    border-bottom: 1px solid var(--border);
  }

  .list-head:first-child {
    margin-top: 0;
  }

  /* In the virtual tree its gap is inside it, so that its measured height includes it. */
  :global(.tree.virtual) > .list-head {
    margin-top: 0;
    padding-top: 0.5rem;
  }

  .list-head.drop {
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
