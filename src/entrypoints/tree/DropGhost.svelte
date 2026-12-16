<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import { loadableFavicon, storedFavicon } from '@/lib/favicon';
  import { t } from '@/lib/i18n';
  import { isMac } from '@/lib/platform';
  import { depthOf, entryName, levelAtEnd, shortened } from '@/lib/tree/drop-place';
  import { listOf } from '@/lib/tree/lists';
  import { isOpen, type NodeId } from '@/lib/tree/types';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * The preview at the landing spot (an experiment in Labs): a faint copy of the first
   * dragged entry, with "+N" for more, as a row of its own where the entries would land, at
   * their level; the rows below make room. As a placeholder (1.7) it is drawn as an empty
   * slot instead, clearly no entry: tinted in the accent color, with a bar at the landing
   * indent and the name in the accent color, without the icon. It is a row of the view only, no entry of the
   * tree: nothing of it is stored, sent or logged, and screen readers skip it (the label of
   * experiment 3 says the place).
   *
   * The copy holds the place it shows: the pointer over it keeps the drop place, so that the
   * rows moving to make room never move the place away from under the pointer. With the
   * level at the end of a block (experiment 6), the pointer's horizontal place over it still
   * picks the level; all those levels land in the same spot.
   */
  let {
    client,
    level,
    windowId,
    lines,
    above,
    below,
    measure,
  }: {
    client: TreeClient;
    level: number;
    windowId: NodeId | undefined;
    /** The tree lines of the levels above, and whether its own ends at it (the last). */
    lines: { guides: boolean[]; end: boolean };
    /** The entries shown directly above and below it. */
    above: NodeId | undefined;
    below: NodeId | undefined;
    measure: Attachment<HTMLElement>;
  } = $props();

  const first = $derived(client.dragIds[0]);
  /** Drawn as a slot (1.7), not as a faint copy (1.6). */
  const slot = $derived(client.drag.labs.dropPlaces === 'placeholder');
  const node = $derived(first === undefined ? undefined : client.nodes.get(first));
  const more = $derived(Math.max(0, client.dragIds.length - 1));
  const name = $derived.by(() => {
    if (first === undefined) return '';
    const text = entryName(client.nodes, first, client.windowLabel);
    if (text) return shortened(text);
    return node?.type === 'window'
      ? t.treeItem.kindWindow
      : node?.type === 'note'
        ? t.treeItem.kindNote
        : node?.type === 'separator'
          ? t.treeItem.kindSeparator
          : node?.type === 'group'
            ? t.treeItem.kindGroup
            : t.treeItem.kindTab;
  });
  /**
   * A tab's icon as its row shows it (see `faviconCandidates` in TreeItem): the browser's
   * store first, then the page's own address where the tab's list allows it, else the gray
   * stand-in of the row.
   */
  let faviconStep = $state(0);
  $effect.pre(() => {
    void first;
    faviconStep = 0;
  });
  const faviconSrc = $derived.by(() => {
    if (node?.type !== 'tab' || first === undefined) return undefined;
    const fromSite = client.iconFromSite(listOf(client.nodes, first), node.chromeTabId !== null);
    const store = storedFavicon(node.url);
    const own = loadableFavicon(node.favIconUrl, !fromSite) ? node.favIconUrl : undefined;
    const candidates = !store ? (own ? [own] : []) : own ? [store, own, store] : [store];
    return candidates[faviconStep];
  });

  /** Inside an open window: its tint, as the rows around it have. */
  const inOpenWindow = $derived.by(() => {
    if (windowId === undefined || level === 1) return false;
    const window = client.nodes.get(windowId);
    return window?.type === 'window' && window.closingSince === undefined && isOpen(window);
  });

  const copyKey = (event: MouseEvent) => (isMac ? event.altKey : event.ctrlKey);
  const aloneKey = (event: MouseEvent) => event.shiftKey || (isMac && event.metaKey);

  function onDragOver(event: DragEvent) {
    if (client.dragIds.length === 0 || !client.dropTarget) return;
    event.preventDefault();
    const copying = copyKey(event);
    if (event.dataTransfer) event.dataTransfer.dropEffect = copying ? 'copy' : 'move';
    client.drag.refuse(undefined);
    const current = client.dropTarget;
    if (!client.drag.rules.byLevel || current.position === 'inside' || above === undefined) return;
    // The horizontal place as over the row above, from where its chevron would be.
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const indent = 1.05 * rem;
    const item = event.currentTarget as HTMLElement;
    const start = item.getBoundingClientRect().left + 0.5 * rem;
    const dx = (event.clientX - start) / indent - (depthOf(client.nodes, above) - 1);
    const alone = !copying && (client.dragAlone || aloneKey(event));
    const target = levelAtEnd(client.nodes, client.dragIds, above, below, dx, { alone });
    if (target && (target.id !== current.id || target.position !== current.position)) {
      client.dropTarget = target;
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const nodeIds = client.dragIds;
    const target = client.dropTarget;
    const copying = copyKey(event);
    const alone = client.dragAlone || aloneKey(event);
    client.dragIds = [];
    client.dropTarget = undefined;
    client.drag.reset();
    if (nodeIds.length === 0 || !target) return;
    if (copying) client.copyMany(nodeIds, target.id, target.position);
    else client.moveMany(nodeIds, target.id, target.position, { alone });
  }
</script>

<li
  class="drop-ghost"
  class:in-open-window={inOpenWindow}
  class:empty={!client.dropLands}
  aria-hidden="true"
  data-drop-ghost
  style:--indent="{(level - 1) * 1.05}rem"
  {@attach measure}
  ondragover={onDragOver}
  ondrop={onDrop}
>
  {#if level > 1}
    {#each lines.guides as on, column (column)}
      {#if on}<span class="guide" style:left="{0.9 + column * 1.05}rem"></span>{/if}
    {/each}
    <span class="guide" class:end={lines.end} style:left="{0.9 + (level - 2) * 1.05}rem"></span>
    <span class="connector" style:left="{0.9 + (level - 2) * 1.05}rem"></span>
  {/if}
  <div class="ghost-row" class:slot>
    {#if slot}
      <!-- A slot: no icon, so that it does not read as one more entry. -->
    {:else if node?.type === 'window' || node?.type === 'note'}
      <span class="kind">
        <Icon
          name={node.type === 'note' ? 'note' : node.name !== undefined ? 'window-named' : 'window'}
        />
      </span>
    {:else if faviconSrc}
      <img class="kind favicon" src={faviconSrc} alt="" onerror={() => faviconStep++} />
    {:else}
      <span class="kind favicon placeholder"></span>
    {/if}
    <span class="name">{name}</span>
    {#if more > 0}<span class="more">+{more}</span>{/if}
  </div>
</li>

<style>
  /* As a row of the tree (see `li.flat` in TreeItem), at the level the entries land on. */
  .drop-ghost {
    position: relative;
    margin: 0 -0.5rem;
    padding: 0 0.5rem 0 calc(0.5rem + var(--indent));
    list-style: none;
  }

  /* The pointer is where nothing lands, or over the queue: only its room with the tree lines
     passing it, so that no row moves. */
  .drop-ghost.empty > :is(.ghost-row, .connector, .guide.end) {
    opacity: 0;
  }

  .drop-ghost.in-open-window {
    background: var(--open-bg);
  }

  /* The tree lines, as a row's (see `.guide` in TreeItem). */
  .guide,
  .connector {
    position: absolute;
    pointer-events: none;
  }

  .guide {
    top: 0;
    bottom: 0;
    border-left: 1px dotted var(--tree-line);
  }

  .guide.end {
    bottom: auto;
    height: 0.8rem;
  }

  .connector {
    top: 0.8rem;
    width: 0.6rem;
    border-top: 1px dotted var(--tree-line);
  }

  .in-open-window > .guide,
  .in-open-window > .connector {
    border-color: var(--accent);
  }

  /* Faint and dashed: a stand-in, not an entry. Its icon sits where the icons of that level do. */
  .ghost-row {
    display: flex;
    gap: 0.35rem;
    align-items: center;
    min-height: 1.6rem;
    box-sizing: border-box;
    margin-left: calc(0.95rem - 0.3rem);
    padding: 0 0.4rem 0 calc(0.3rem - 1.5px);
    border: 1.5px dashed var(--drop);
    border-radius: 4px;
    background: var(--drop-block);
    pointer-events: none;
  }

  .kind,
  .name,
  .more {
    opacity: 0.6;
  }

  /* As a slot (1.7): a tinted place with a bar at the landing indent, the name in the accent. */
  .ghost-row.slot {
    padding-left: 0.5rem;
    border: none;
    border-left: 3px solid var(--drop);
    border-radius: 2px 4px 4px 2px;
    background: var(--drop-slot);
    color: var(--drop-slot-text);
    font-style: italic;
  }

  .slot .name,
  .slot .more {
    opacity: 1;
  }

  .kind {
    display: grid;
    flex: none;
    place-items: center;
    color: var(--text-muted);
  }

  .favicon {
    width: 16px;
    height: 16px;
  }

  .placeholder {
    border-radius: 3px;
    background: var(--border);
  }

  .name {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .more {
    flex: none;
    font-size: 0.85em;
    font-variant-numeric: tabular-nums;
  }
</style>
