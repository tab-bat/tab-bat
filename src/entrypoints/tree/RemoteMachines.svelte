<script lang="ts">
  import {
    faviconTone,
    isGenericFavicon,
    loadableFavicon,
    storedFavicon,
    type IconTone,
  } from '@/lib/favicon';
  import { intlLocale, t } from '@/lib/i18n';
  import { autoWindowLabel, sitesList } from '@/lib/tree/labels';
  import { readOnlyOpening } from '@/lib/tree/open-window';
  import { isListId, ROOT_ID, type NodeId, type TabNode, type TreeNode } from '@/lib/tree/types';
  import { flushSync } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { composing } from '@/lib/ui/composing';
  import { onControl } from '@/lib/ui/controls';
  import type { RemoteTree } from '@/lib/background/sync-engine';
  import type { FromViewMessage } from '@/lib/messages';
  import { machineLabel } from '@/lib/sync/machine-label';
  import { own } from '@/lib/guards';
  import {
    remoteHitKey,
    searchWords,
    tabMatches,
    tabsBelow,
    textMatches,
  } from '@/lib/tree/remote-search';
  import type { Attachment } from 'svelte/attachments';
  import {
    machineKey,
    REMOTE_GUESS,
    remoteRows,
    remoteWindowKey,
    type RemoteRow,
  } from '@/lib/tree/remote-rows';
  import { RowHeights } from '@/lib/tree/virtual-rows';
  import Icon from './Icon.svelte';
  import { addVirtualRows, type TreeClient } from './tree-client.svelte';
  import { VirtualView } from './virtual-view.svelte';

  /**
   * The other computers' trees, read-only, below the archive: their windows with
   * tabs. A tab or window opens here with a click or double-click, as set for the tree;
   * Ctrl- and Shift-click select several (of one computer), Enter opens them, the icons of a
   * selected row act on all of them. Collapsed at first, so that the list stays the own one.
   */
  let { client }: { client: TreeClient } = $props();

  /**
   * A tab's icon in a read-only list: from the browser's store first, which needs no
   * network; the page's own address only for lists that are not private (these tabs are
   * never open here, see `iconFromSite`).
   */
  function ownIcon(remote: RemoteTree, tab: TabNode): string | undefined {
    const listId = remote.machine.id.replace(/^list:/, '');
    return loadableFavicon(tab.favIconUrl, isListId(listId) && !client.iconFromSite(listId, false))
      ? tab.favIconUrl
      : undefined;
  }
  /** Tabs whose stored icon was only the browser's globe: their own one is shown instead. */
  const generic = new SvelteSet<string>();
  function iconOf(remote: RemoteTree, tab: TabNode): string | undefined {
    const own = ownIcon(remote, tab);
    if (generic.has(tab.id) && own) return own;
    return storedFavicon(tab.url) ?? own;
  }

  /** All light or all dark icons get a cushion, as in the tree. */
  const tones = new SvelteMap<string, IconTone | undefined>();
  function onIconLoad(event: Event, remote: RemoteTree, tab: TabNode) {
    const image = event.currentTarget as HTMLImageElement;
    const src = image.src;
    void faviconTone(image).then((tone) => tones.set(src, tone));
    if (!generic.has(tab.id) && ownIcon(remote, tab) && src !== tab.favIconUrl) {
      void isGenericFavicon(image).then((globe) => globe && generic.add(tab.id));
    }
  }

  const open = new SvelteSet<string>();
  const toggle = (key: string) => (open.has(key) ? open.delete(key) : open.add(key));

  const time = new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'auto' });
  function ago(at: number): string {
    const minutes = Math.round((at - Date.now()) / 60_000);
    if (Math.abs(minutes) < 60) return time.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 48) return time.format(hours, 'hour');
    return time.format(Math.round(hours / 24), 'day');
  }

  interface RemoteWindow {
    id: NodeId;
    label: string;
    named: boolean;
    tabs: TabNode[];
  }

  /**
   * While searching (also in read-only lists), only what matches shows: each word of
   * the search in the title, address, note or window name. Everything shows expanded.
   */
  // The search as it runs (`query`), not as typed: the other trees follow with the own one.
  const words = $derived(searchWords(client.query));
  const searching = $derived(words.length > 0);

  /** The windows of a tree, with their tabs in list order (archive left out). */
  function windowsOf(remote: RemoteTree): RemoteWindow[] {
    const all = allWindowsOf(remote);
    if (!searching) return all;
    return all.flatMap((window) => {
      // As `remoteHits` counts them: a window by its name, else its matching tabs.
      if (window.named && textMatches(words, window.label)) return [window];
      const tabs = window.tabs.filter((tab) => tabMatches(words, tab));
      return tabs.length > 0 ? [{ ...window, tabs }] : [];
    });
  }

  function allWindowsOf(remote: RemoteTree): RemoteWindow[] {
    const byId = new Map(remote.nodes.map((node) => [node.id, node]));
    return (byId.get(ROOT_ID)?.children ?? [])
      .map((id) => byId.get(id))
      .filter(
        (node): node is TreeNode & { type: 'window' } =>
          node?.type === 'window' && node.archivedAt === undefined,
      )
      .map((node) => {
        const tabs = tabsBelow(byId, node.id);
        return {
          id: node.id,
          label: node.name ?? autoWindowLabel(tabs, client.windowLabel),
          named: node.name !== undefined,
          tabs,
        };
      })
      .filter((window) => window.tabs.length > 0);
  }

  /** Name and browser, as several browsers of one computer may share its name. */
  const labelled = (remote: RemoteTree) => ({
    name: remote.machine.name,
    browser: remote.machine.browser,
    id: remote.folder ?? remote.machine.id,
  });
  function nameOf(remote: RemoteTree): string {
    return machineLabel(labelled(remote), client.remotes.map(labelled));
  }

  const errors: Record<string, string> = {
    newer: t.tree.remoteNewer,
    'needs-key': t.tree.remoteNeedsKey,
    'wrong-key': t.tree.remoteWrongKey,
    damaged: t.tree.remoteDamaged,
  };

  /**
   * The request that opens tabs of a computer or list through the background, which knows whether the list
   * is private (then only in a private window) and which addresses open by themselves.
   * `oneByOne`: the tabs a one-by-one window opens with: its pinned tabs stay pinned, and
   * `front` comes to the front.
   */
  function tabsRequest(
    machineId: string,
    tabs: TabNode[],
    asWindow: boolean,
    oneByOne?: { front?: NodeId },
  ): FromViewMessage[] {
    if (tabs.length === 0) return [];
    const front =
      oneByOne?.front === undefined ? -1 : tabs.findIndex((tab) => tab.id === oneByOne.front);
    return [
      {
        type: 'remote-open',
        machineId,
        tabs: tabs.map(({ url, title, pinned }) =>
          oneByOne && pinned ? { url, title, pinned: true } : { url, title },
        ),
        asWindow,
        ...(front >= 0 ? { front } : {}),
      },
    ];
  }

  /** Sends what opens in one go together, so that many tabs are asked about once. */
  const sendOpen = (messages: FromViewMessage[]) => client.sendBatch(t.tree.undoOpen, messages);

  /** A private list read only here: its entries are not copied into another list. */
  function privateList(machineId: string): boolean {
    const listId = /^list:(.+)$/.exec(machineId)?.[1];
    return isListId(listId) && client.privacyOf(listId) !== undefined;
  }

  /** A row of the section: a window or a tab of one computer. */
  interface Row {
    machineId: string;
    nodeId: NodeId;
    window?: RemoteWindow;
    tab?: TabNode;
  }
  const keyOf = (row: Pick<Row, 'machineId' | 'nodeId'>) => `${row.machineId}|${row.nodeId}`;

  /** Selected rows, of one computer at a time; the anchor for Shift-click. */
  const selected = new SvelteSet<string>();
  let anchor = $state<string | undefined>();

  /** The rows as shown, per computer, for Shift-click ranges and Enter. */
  function visibleRows(remote: RemoteTree): Row[] {
    const machineId = remote.machine.id;
    return windowsOf(remote).flatMap((window) => [
      { machineId, nodeId: window.id, window },
      ...(searching || open.has(`w:${machineId}:${window.id}`)
        ? window.tabs.map((tab) => ({ machineId, nodeId: tab.id, tab }))
        : []),
    ]);
  }

  function selectedRows(): Row[] {
    for (const remote of client.remotes) {
      const rows = visibleRows(remote).filter((row) => selected.has(keyOf(row)));
      if (rows.length > 0) return rows;
    }
    return [];
  }

  /** What an icon acts on: the selection if the row is part of it. */
  function rowsFor(row: Row): Row[] {
    return selected.has(keyOf(row)) ? selectedRows() : [row];
  }

  /** Whether a node lies inside one of the given ones (a window's tab, a sub-tab). */
  function insideOf(remote: RemoteTree | undefined, ids: Set<NodeId>) {
    const byId = new Map((remote?.nodes ?? []).map((node) => [node.id, node]));
    return (id: NodeId) => {
      for (let p = byId.get(id)?.parentId; p; p = byId.get(p)?.parentId) {
        if (ids.has(p)) return true;
      }
      return false;
    };
  }

  const remoteOf = (machineId: string | undefined) =>
    client.remotes.find((remote) => remote.machine.id === machineId);

  /** The tabs of rows: a window's tabs, a tab itself; each address once. */
  function tabsOf(rows: Row[]): TabNode[] {
    const tabs = rows.flatMap((row) => (row.window ? row.window.tabs : row.tab ? [row.tab] : []));
    return tabs.filter((tab, index) => tabs.findIndex((other) => other.url === tab.url) === index);
  }

  /** Opens rows: windows as new windows, other tabs as tabs in the current window. */
  function openRows(rows: Row[]) {
    const machineId = rows[0]?.machineId;
    if (machineId === undefined) return;
    const windows = rows.filter((row) => row.window);
    const opening = windows.flatMap((row) => windowRequest(machineId, row));
    const inside = insideOf(remoteOf(machineId), new Set(windows.map((r) => r.nodeId)));
    const loose = rows.flatMap((row) => (row.tab && !inside(row.nodeId) ? [row.tab] : []));
    sendOpen([...opening, ...tabsRequest(machineId, loose, false)]);
  }

  /**
   * The request that opens a window of the list as a new window. One set to one by one only opens as such a
   * window of this tree does when it is closed (`readOnlyOpening`); nothing is written.
   */
  function windowRequest(machineId: string, row: Row): FromViewMessage[] {
    const opening = readOnlyOpening(remoteOf(machineId)?.nodes ?? [], row.nodeId);
    if (!opening) return tabsRequest(machineId, tabsOf([row]), true);
    if (opening.refused) client.showNotice(t.background.lockedWindow(row.window?.label ?? ''));
    if (opening.through) client.showNotice(t.background.nextTabDone, { transient: true });
    return tabsRequest(machineId, opening.tabs, true, { front: opening.front });
  }

  /** A window row alone opens as a click on it does (one by one only included). */
  function openAsWindow(row: Row) {
    const rows = rowsFor(row);
    if (rows.length === 1 && row.window) return sendOpen(windowRequest(row.machineId, row));
    sendOpen(tabsRequest(row.machineId, tabsOf(rows), true));
  }

  function copy(row: Row) {
    const rows = rowsFor(row);
    const inside = insideOf(remoteOf(row.machineId), new Set(rows.map((r) => r.nodeId)));
    client.send({
      type: 'remote-copy',
      machineId: row.machineId,
      nodeIds: rows.map((r) => r.nodeId).filter((id) => !inside(id)),
    });
  }

  function onRowClick(event: MouseEvent, remote: RemoteTree, row: Row) {
    const key = keyOf(row);
    if ([...selected].some((k) => !k.startsWith(`${row.machineId}|`))) selected.clear();
    if (event.ctrlKey || event.metaKey) {
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      anchor = key;
      return;
    }
    if (event.shiftKey) {
      const keys = visibleRows(remote).map(keyOf);
      const from = Math.max(0, keys.indexOf(anchor ?? key));
      const to = keys.indexOf(key);
      selected.clear();
      for (const k of keys.slice(Math.min(from, to), Math.max(from, to) + 1)) selected.add(k);
      return;
    }
    if (event.detail <= 1) {
      selected.clear();
      selected.add(key);
      anchor = key;
    }
    const double = client.clickMode === 'double';
    if ((double && event.detail === 2) || (!double && event.detail === 1)) openRows([row]);
  }

  /** The windows shown of each device (by its id): all, or what a search leaves. */
  const shownWindows = $derived(
    new Map(
      client.remotes.map((remote) => [remote.machine.id, remote.error ? [] : windowsOf(remote)]),
    ),
  );

  /*
   * The rows of all devices as one flat list, of which only those near the view are in the
   * page, as in the own tree.
   */
  type FlatRow = RemoteRow<RemoteWindow, TabNode>;
  const flatRows = $derived(
    remoteRows<TabNode, RemoteWindow>(
      client.remotes.flatMap((remote) => {
        const machineId = remote.machine.id;
        const windows = shownWindows.get(machineId) ?? [];
        if (searching && windows.length === 0) return [];
        const shown = (searching || open.has(machineKey(machineId))) && !remote.error;
        return [{ machineId, windows: shown ? windows : undefined }];
      }),
      (key) => searching || open.has(key),
    ),
  );
  /** Each row's place, by its key and by the key of the match it shows. */
  const flatIndex = $derived.by(() => {
    // A plain lookup, made anew with the rows: no reactivity needed inside.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const map = new Map<string, number>();
    flatRows.forEach((row, index) => {
      map.set(row.key, index);
      if (row.kind === 'window') map.set(remoteHitKey(row.machineId, row.window.id), index);
      if (row.kind === 'tab') map.set(remoteHitKey(row.machineId, row.tab.id), index);
    });
    return map;
  });
  let flatList = $state<HTMLUListElement | undefined>();
  /** The row with the keyboard focus, and one asked for (the next match): kept in the page. */
  let focusedRow = $state<string | undefined>();
  let askedRow = $state<string | undefined>();
  const flatView = new VirtualView<FlatRow>({
    rows: () => flatRows,
    list: () => flatList,
    heights: new RowHeights<FlatRow>(
      (row) => row.kind,
      (row) => REMOTE_GUESS[row.kind],
    ),
  });
  const flatItems = $derived(
    flatView.items(
      [focusedRow, askedRow].flatMap((key) =>
        key === undefined ? [] : (flatIndex.get(key) ?? []),
      ),
    ),
  );
  $effect(() => {
    if (!flatList) return;
    const stop = flatView.start();
    const remove = addVirtualRows({
      materialize(key) {
        if (!flatIndex.has(key)) return false;
        askedRow = key;
        flushSync();
        return true;
      },
      // Read-only rows: never a target of the own tree's jumps.
      rowTop: () => undefined,
    });
    return () => {
      stop();
      remove();
    };
  });

  function onKeydown(event: KeyboardEvent) {
    if (selected.size === 0 || composing(event)) return;
    if (event.key === 'Enter') {
      // A row is a button, too; any other one (an arrow, a device, an icon) is pressed.
      const target = event.target as Element;
      if (onControl(target) && !target.closest('.main')) return;
      event.preventDefault();
      event.stopPropagation();
      openRows(selectedRows());
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      selected.clear();
    }
  }
</script>

{#snippet actions(row: Row)}
  {@const many = selected.has(keyOf(row)) && selected.size > 1 ? selected.size : 0}
  <span class="actions">
    <button
      type="button"
      class="action"
      title={many ? t.tree.remoteOpenSelected(many) : t.tree.remoteOpenWindow}
      aria-label={many ? t.tree.remoteOpenSelected(many) : t.tree.remoteOpenWindow}
      onclick={() => openAsWindow(row)}
    >
      <Icon name="window" />
    </button>
    {#if !privateList(row.machineId)}
      <button
        type="button"
        class="action"
        title={many ? t.tree.remoteCopySelected(many) : t.tree.remoteCopy}
        aria-label={many ? t.tree.remoteCopySelected(many) : t.tree.remoteCopy}
        onclick={() => copy(row)}
      >
        <Icon name="keep" />
      </button>
    {/if}
  </span>
{/snippet}

{#snippet machineHead(remote: RemoteTree, windows: RemoteWindow[])}
  {@const key = machineKey(remote.machine.id)}
  <div class="machine">
    <button
      type="button"
      class="toggle"
      class:collapsed={!open.has(key)}
      aria-expanded={open.has(key)}
      onclick={() => toggle(key)}
    >
      <Icon name="chevron" />
      <span class="name">{nameOf(remote)}</span>
      <span class="count">
        {remote.error
          ? (own(errors, remote.error) ?? remote.error)
          : `${t.common.windows(windows.length)} · ${ago(remote.writtenAt)}`}
      </span>
    </button>
  </div>
{/snippet}

{#snippet windowRowOf(remote: RemoteTree, window: RemoteWindow)}
  {@const windowKey = remoteWindowKey(remote.machine.id, window.id)}
  {@const windowRow = { machineId: remote.machine.id, nodeId: window.id, window }}
  <div
    class="row"
    class:selected={selected.has(keyOf(windowRow))}
    class:current-hit={client.currentHit === remoteHitKey(remote.machine.id, window.id)}
    data-hit={remoteHitKey(remote.machine.id, window.id)}
  >
    <button
      type="button"
      class="chevron"
      class:collapsed={!open.has(windowKey)}
      aria-label={t.treeItem.toggleWindow(!open.has(windowKey), window.label)}
      onclick={() => toggle(windowKey)}
    >
      <Icon name="chevron" />
    </button>
    <button
      type="button"
      class="main"
      title={remote.machine.name}
      onclick={(event) => onRowClick(event, remote, windowRow)}
    >
      <span class="window-icon" class:named={window.named}>
        <Icon name={window.named ? 'window-named' : 'window'} />
      </span>
      <span
        class={window.named ? 'window-name' : 'window-auto-name'}
        title={window.named || client.windowLabel === 'active-tab'
          ? undefined
          : sitesList(window.tabs)}
      >
        {window.label}
      </span>
      <span class="tabs">{t.common.tabs(window.tabs.length)}</span>
    </button>
    {@render actions(windowRow)}
  </div>
{/snippet}

<!--
  A tab's row, an item of the flat list: indented as below its window, measured, with its
  line ending at the last tab.
-->
{#snippet tabRowOf(
  remote: RemoteTree,
  tab: TabNode,
  flat: { last: boolean; key: string; measure: Attachment<HTMLElement> },
)}
  {@const tabRow = { machineId: remote.machine.id, nodeId: tab.id, tab }}
  {@const icon = iconOf(remote, tab)}
  <li
    class="row flat-tab"
    class:last={flat.last}
    class:selected={selected.has(keyOf(tabRow))}
    class:current-hit={client.currentHit === remoteHitKey(remote.machine.id, tab.id)}
    data-hit={remoteHitKey(remote.machine.id, tab.id)}
    data-row={flat.key}
    {@attach flat.measure}
  >
    <button
      type="button"
      class="main"
      title={tab.url}
      onclick={(event) => onRowClick(event, remote, tabRow)}
    >
      {#if icon}
        <img
          class="favicon tone-{tones.get(icon) ?? 'none'}"
          src={icon}
          alt=""
          loading="lazy"
          onload={(event) => onIconLoad(event, remote, tab)}
        />
      {:else}
        <span class="favicon"></span>
      {/if}
      {#if tab.note}<span class="note">{tab.note}</span>{/if}
      <span class="label">{tab.title || tab.url}</span>
    </button>
    {@render actions(tabRow)}
  </li>
{/snippet}

{#if client.remotes.length > 0}
  <!-- Arrow keys between the rows inside; every row is a button of its own. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <section
    class="remotes saved"
    class:double={client.clickMode === 'double'}
    onkeydown={onKeydown}
    ondragover={() => client.dragging && client.drag.refuse('readOnly')}
    ondragleave={() => client.dragging && client.drag.refuse(undefined)}
  >
    <!-- Only the rows near the view are in the page. -->
    <ul
      class="flat-rows"
      bind:this={flatList}
      onfocusin={(event) =>
        (focusedRow = (event.target as HTMLElement).closest<HTMLElement>('[data-row]')?.dataset
          .row)}
    >
      {#each flatItems as item (item.key)}
        {#if item.gap}
          <li class="gap" role="none" style:height="{item.height}px"></li>
        {:else}
          {@const row = flatRows[item.index]!}
          {@const remote = remoteOf(row.machineId)!}
          {#if row.kind === 'machine'}
            <li class="flat-machine" data-row={row.key} {@attach flatView.measure(row)}>
              {@render machineHead(remote, shownWindows.get(row.machineId) ?? [])}
            </li>
          {:else if row.kind === 'window'}
            <li class="flat-window" data-row={row.key} {@attach flatView.measure(row)}>
              {@render windowRowOf(remote, row.window)}
            </li>
          {:else}
            {@render tabRowOf(remote, row.tab, {
              last: row.last,
              key: row.key,
              measure: flatView.measure(row),
            })}
          {/if}
        {/if}
      {/each}
    </ul>
    <p class="hint">{t.tree.remoteHint(client.clickMode === 'double')}</p>
  </section>
{/if}

<style>
  /* Nothing dragged may land here: grayed out while dragging. */
  :global(main.drop-greyed) .remotes {
    opacity: 0.38;
    filter: grayscale(1);
  }

  .remotes {
    margin: 0.5rem 0.5rem 1rem;
    border-top: 1px dashed var(--border);
    padding-top: 0.4rem;
  }

  ul {
    margin: 0;
    padding: 0 0 0 1rem;
    list-style: none;
  }

  /* Other computers' windows are not open here: grey lines, dashed names, as saved ones. */
  .remotes {
    --line-color: var(--tree-line);
    --chevron-color: var(--text-muted);
  }

  /*
   * Rows as in the tree: 1.6rem high, the whole row lights up (chevron included),
   * the chevron 1.1rem wide at -0.15rem with the icon right after it; tabs below their
   * window's icon, with dotted lines (in the accent colour for open windows).
   */
  .row {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 1.6rem;
    border-radius: 4px;
  }

  .row:hover {
    background: var(--row-hover);
  }

  .chevron {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.1rem;
    height: 1.1rem;
    margin-left: -0.15rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--chevron-color);
    cursor: pointer;
  }

  .main {
    display: flex;
    flex: 1;
    gap: 0.4rem;
    align-items: center;
    min-width: 0;
    min-height: 1.6rem;
    padding: 0 0.4rem 0 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .window-icon {
    display: grid;
    flex: none;
    place-items: center;
    color: var(--text-muted);
  }

  .window-icon.named {
    color: var(--named-window);
  }

  .window-name,
  .window-auto-name {
    overflow: hidden;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    outline: 1px solid var(--border);
    outline-offset: -1px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .window-auto-name {
    font-style: italic;
  }

  .window-name {
    outline: 1.5px solid var(--named-window);
    outline-offset: -1.5px;
    font-weight: 600;
  }

  .saved .window-name,
  .saved .window-auto-name {
    outline-style: dashed;
  }

  /* Windows and tabs indented as in the own tree. */
  ul.flat-rows {
    padding: 0;
  }

  .flat-window {
    padding-left: 1rem;
  }

  li.flat-tab {
    margin-left: 3rem;
  }

  .gap {
    overflow-anchor: none;
  }

  li.flat-tab::before {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -1.6rem;
    border-left: 1px dotted var(--line-color);
    content: '';
  }

  li.flat-tab.last::before {
    bottom: auto;
    height: 0.8rem;
  }

  li.flat-tab::after {
    position: absolute;
    top: 0.8rem;
    left: -1.6rem;
    width: 1.25rem;
    border-top: 1px dotted var(--line-color);
    content: '';
  }

  .toggle,
  .action {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .toggle {
    padding: 0.15rem 0.3rem;
    color: var(--text-muted);
    font-weight: 600;
  }

  .toggle .count {
    font-weight: 400;
  }

  .toggle:hover,
  .action:hover {
    background: var(--row-hover);
  }

  /* Down when open, right when shut, as in the tree. */
  .toggle :global(svg),
  .chevron :global(svg) {
    transform: rotate(90deg);
    transition: transform var(--motion);
  }

  .toggle.collapsed :global(svg),
  .chevron.collapsed :global(svg) {
    transform: none;
  }

  .row {
    color: var(--text-saved);
  }

  .row:hover .actions,
  .row.selected .actions {
    visibility: visible;
  }

  .row.selected {
    background: var(--selected-bg);
  }

  .actions {
    display: flex;
    margin-left: auto;
    visibility: hidden;
  }

  .action {
    padding: 0.15rem;
  }

  /* A double click opens; the hand would promise that a single click does. */
  .double .main {
    cursor: default;
  }

  .label {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tabs,
  .count {
    flex: none;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  .favicon {
    flex: none;
    width: 16px;
    height: 16px;
  }

  /* The cushion of icons that would vanish on the list's background. */
  .tone-light {
    --cushion: light-dark(color-mix(in srgb, var(--text) 45%, var(--bg)), transparent);
  }

  .tone-dark {
    --cushion: light-dark(transparent, color-mix(in srgb, var(--text) 45%, var(--bg)));
  }

  .tone-light,
  .tone-dark {
    border-radius: 5px;
    background: var(--cushion);
    box-shadow: 0 0 0 1.5px var(--cushion);
  }

  .note {
    flex: none;
    padding: 0 0.3rem;
    border: 1px solid var(--note);
    border-radius: 4px;
    color: var(--note);
    font-size: 0.9em;
  }

  .hint {
    margin: 0.4rem 0.3rem 0;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  /* The match Next/Previous is on. */
  .row.current-hit {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    border-radius: 4px;
  }
</style>
