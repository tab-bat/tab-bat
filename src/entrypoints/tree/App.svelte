<script lang="ts">
  import { freshRequest, helpRequestSetting } from '@/lib/help-links';
  import { freshSearch, searchRequestSetting } from '@/lib/omnibox';
  import { menuKeys } from '@/lib/ui/menu-keys';
  import { t } from '@/lib/i18n';
  import { hiddenBySections } from '@/lib/tree/sections';
  import { tabsOf } from '@/lib/tree/labels';
  import { revealTarget } from '@/lib/tree/quick-list';
  import { ROOT_ID, type WindowNode } from '@/lib/tree/types';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import Archive from './Archive.svelte';
  import Cleanup from './Cleanup.svelte';
  import ConfirmOpen from './ConfirmOpen.svelte';
  import ConfirmAcross from './ConfirmAcross.svelte';
  import Setup from './Setup.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import Icon from './Icon.svelte';
  import Help from './Help.svelte';
  import Menu from './Menu.svelte';
  import QuickList from './QuickList.svelte';
  import RemoteMachines from './RemoteMachines.svelte';
  import StickyWindow from './StickyWindow.svelte';
  import SyncBadge from './SyncBadge.svelte';
  import TreeItem from './TreeItem.svelte';
  import ListHead from './ListHead.svelte';
  import VirtualTree from './VirtualTree.svelte';
  import { handleTreeKey } from './keyboard';
  import { TreeClient } from './tree-client.svelte';

  const version = browser.runtime.getManifest().version;
  const client = new TreeClient();
  client.watchSettings();
  client.connect();

  let searchInput: HTMLInputElement;
  let cleanup: Cleanup;

  // Once the list is there, perhaps suggest cleaning up old tabs.
  let cleanupChecked = false;
  $effect(() => {
    if (!client.loaded || cleanupChecked) return;
    cleanupChecked = true;
    void client.suggestCleanup(() => void cleanup.open());
  });
  /** Whether the small menu for collapsing and expanding everything is open. */
  let collapseOpen = $state(false);

  function closeCollapseMenu(event: MouseEvent) {
    if (!(event.target as Element).closest('.collapse')) collapseOpen = false;
  }
  let help: Help;
  /** The height of the toolbar and search, under which the window head sticks. */
  let topHeight = $state(0);
  let main: HTMLElement;

  function focusSearch() {
    searchInput.focus();
    searchInput.select();
  }

  /**
   * Whether Shift is held. Chrome starts no drag when Shift is held over an element inside
   * the dragged row, so the rows' contents let the pointer through meanwhile (see TreeItem).
   */
  let shiftHeld = $state(false);

  function trackShift(event: KeyboardEvent) {
    shiftHeld = event.shiftKey;
  }

  function onKeydown(event: KeyboardEvent) {
    trackShift(event);
    releaseScroll();
    // The quick list handles its own keys.
    if (client.quickListOpen) return;
    const typing = (event.target as HTMLElement).closest('input, textarea');
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      focusSearch();
      return;
    }
    // Dialogs and the context menu handle their own keys.
    if (typing || document.querySelector('dialog[open]') || client.contextMenu) return;
    if (
      ctrl &&
      (event.key.toLowerCase() === 'y' || (event.shiftKey && event.key.toLowerCase() === 'z'))
    ) {
      event.preventDefault();
      if (client.redoLabel) client.send({ type: 'redo' });
    } else if (ctrl && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (client.undoLabel) client.send({ type: 'undo' });
    } else if (
      // A button, choice or link outside the row's own name gets its keys itself:
      // Enter on "⋯" opens the menu, not the row that had the focus before.
      !(event.target as HTMLElement).closest('button, select, a, summary, [role="menu"]') &&
      handleTreeKey(client, event, { openHelp: () => help.open(), focusSearch })
    ) {
      event.preventDefault();
    }
  }

  /** Ctrl+V in the list (not in a text field): pastes Markdown or addresses below the row. */
  function onPaste(event: ClipboardEvent) {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea') || document.querySelector('dialog[open]')) return;
    if (client.moveIds.length > 0) {
      // While moving: Ctrl+V puts the entries next to the focus, as Enter does.
      event.preventDefault();
      client.finishMoving('focus');
      return;
    }
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (client.paste(text)) event.preventDefault();
  }

  function onSearchKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && client.searchText) {
      // Enter and Shift+Enter go through the matches, as in the browser's own search.
      event.preventDefault();
      client.setSearch(client.searchText, { now: true });
      client.goToHit(event.shiftKey ? -1 : 1, { keepFocus: true });
    } else if (event.key === 'Escape' && client.searchText) {
      event.preventDefault();
      client.setSearch('', { now: true });
    } else if (event.key === 'ArrowDown') {
      // On into the results, once the search has caught up with the typing.
      client.setSearch(client.searchText, { now: true });
      if (client.order.length === 0) return;
      event.preventDefault();
      client.select(client.order[0]!);
      client.focusRow(client.order[0]);
    }
  }

  /** The selection rectangle, while it is being drawn on free space in the list. */
  let lasso = $state<{ x0: number; y0: number; x1: number; y1: number } | undefined>();
  let lassoBase: string[] = [];
  let lassoAdds = false;
  let lassoMoved = $state(false);

  function onMainPointerDown(event: PointerEvent) {
    if (event.button !== 0 || client.moveIds.length > 0) return;
    if ((event.target as Element).closest('.row, button, input, label, a, select')) return;
    event.preventDefault();
    lassoAdds = event.ctrlKey || event.metaKey || event.shiftKey;
    lassoBase = lassoAdds ? [...client.selection] : [];
    lassoMoved = false;
    lasso = { x0: event.clientX, y0: event.clientY, x1: event.clientX, y1: event.clientY };
    main.setPointerCapture(event.pointerId);
  }

  function onMainPointerMove(event: PointerEvent) {
    if (!lasso) return;
    lasso = { ...lasso, x1: event.clientX, y1: event.clientY };
    if (Math.hypot(lasso.x1 - lasso.x0, lasso.y1 - lasso.y0) > 4) lassoMoved = true;
    if (!lassoMoved) return;
    const box = lassoBox(lasso);
    const hits = [...main.querySelectorAll<HTMLElement>('.row[data-id]')]
      .filter((row) => {
        const rect = row.getBoundingClientRect();
        return (
          rect.height > 0 &&
          rect.right > box.left &&
          rect.left < box.left + box.width &&
          rect.bottom > box.top &&
          rect.top < box.top + box.height
        );
      })
      .map((row) => row.dataset.id!);
    client.selectAll([...lassoBase, ...hits]);
    client.showFocus = false;
  }

  /** A click on free space, without drawing a rectangle, clears the selection. */
  function onMainPointerUp() {
    if (!lasso) return;
    if (!lassoMoved && !lassoAdds) {
      client.clearSelection();
      client.showFocus = false;
    }
    lasso = undefined;
  }

  function lassoBox({ x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }) {
    return {
      left: Math.min(x0, x1),
      top: Math.min(y0, y1),
      width: Math.abs(x1 - x0),
      height: Math.abs(y1 - y0),
    };
  }

  const allWindowIds = $derived(client.nodes.get(ROOT_ID)?.children ?? []);
  const isArchived = (id: string) =>
    (client.nodes.get(id) as WindowNode | undefined)?.archivedAt !== undefined;
  const isVisible = (id: string) => !client.filter || client.filter.visible.has(id);
  /** Entries of collapsed sections; while searching, sections show their matches. */
  // Collapsed sections hide their windows, except while a search shows what is in them.
  const hiddenIds = $derived(
    client.filter && !client.inContext ? new Set<string>() : hiddenBySections(client.nodes),
  );
  const concealed = (id: string) =>
    hiddenIds.has(id) && !(client.filter !== undefined && client.filter.visible.has(id));
  /** The top level of the main list: windows, notes and separators. */
  /** All entries of the main list; the search and collapsed sections only hide some. */
  const windowIds = $derived(
    client.panel
      ? // In the side panel only the window it is in.
        allWindowIds.filter(
          (id) =>
            (client.nodes.get(id) as WindowNode | undefined)?.chromeWindowId ===
            client.panelWindowId,
        )
      : allWindowIds.filter((id) => !isArchived(id)),
  );
  /** The virtual tree (Settings → Labs); not in the side panel, which shows one window. */
  const virtual = $derived(client.labs.virtualTree && !client.panel);
  let treeList = $state<HTMLUListElement | undefined>();
  /** The parts of the virtual tree: under each list's head, or all. */
  const rowGroups = $derived(
    client.showListHeads && !client.panel
      ? client.shownLists.map((list) => ({
          listId: list.id,
          ids: windowIds.filter((id) => (client.nodes.get(id)?.listId ?? 'main') === list.id),
          collapsed: client.collapsedLists.includes(list.id) && !client.filter,
        }))
      : [{ ids: windowIds }],
  );
  const rowShown = (id: string) => !client.searchHides(id) && !concealed(id);
  const shownCount = $derived(
    windowIds.filter((id) => !client.searchHides(id) && !concealed(id)).length,
  );
  const archivedIds = $derived(
    allWindowIds.filter(
      (id) => isArchived(id) && (isVisible(id) || (client.inContext && client.archiveOpen)),
    ),
  );

  /** A short overview in the toolbar, where the window title already names Tab-Bat. */
  const overview = $derived.by(() => {
    let windows = 0;
    let tabs = 0;
    for (const id of allWindowIds) {
      if (isArchived(id)) continue;
      const node = client.nodes.get(id);
      if (node?.type !== 'window') continue;
      windows++;
      tabs += tabsOf(client.nodes, id).length;
    }
    return { windows, tabs };
  });
  const openWindowCount = $derived(
    windowIds.filter((id) => (client.nodes.get(id) as WindowNode | undefined)?.chromeWindowId)
      .length,
  );

  // A link in the settings asks for the help at a part: shown here, then forgotten.
  const showRequestedHelp = (request: Parameters<typeof freshRequest>[0]) => {
    if (!freshRequest(request, Date.now()) || !help) return;
    help.open(request.part);
    void helpRequestSetting.setValue(null);
  };
  void helpRequestSetting
    .getValue()
    .then((request) => setTimeout(() => showRequestedHelp(request), 300));
  helpRequestSetting.watch(showRequestedHelp);

  // Enter in the address bar without picking a suggestion: the hits here.
  const showRequestedSearch = (request: Parameters<typeof freshSearch>[0]) => {
    if (!freshSearch(request, Date.now())) return;
    client.setSearch(request.query, { now: true });
    void searchRequestSetting.setValue(null);
  };
  void searchRequestSetting
    .getValue()
    .then((request) => setTimeout(() => showRequestedSearch(request), 300));
  searchRequestSetting.watch(showRequestedSearch);

  /**
   * Selecting text in a part that stays in place over the list (the toolbar with its
   * overview, a notice): Chrome scrolls the page while the pointer of a text selection is
   * near the top or bottom edge, and these parts sit at the edges, so the list ran away to
   * its top. While such a selection is being made, the list keeps its place; also while
   * the selected text is dragged (the browser cancels the pointer then and ends with
   * `dragend`). The wheel, a key or a new press lets go.
   */
  let heldScroll: number | undefined;

  function holdScrollFrom(event: PointerEvent) {
    const target = event.target as Element | null;
    // Only in those parts: a press on the scrollbar (its target is the page) must scroll.
    const selectsText =
      event.button === 0 &&
      target?.closest('.top, .notice') &&
      !target.closest('input, textarea, button, a, select, summary, dialog, [role="menu"]');
    heldScroll = selectsText ? window.scrollY : undefined;
  }

  function releaseScroll() {
    heldScroll = undefined;
  }

  function keepHeldScroll() {
    if (heldScroll !== undefined && window.scrollY !== heldScroll) window.scrollTo(0, heldScroll);
  }

  /**
   * A link or file dropped beside the rows would take the whole page to it: the
   * browser's default. Rows that take the drop have handled it already.
   */
  function keepPage(event: DragEvent) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
  }
</script>

<svelte:window
  bind:innerHeight={client.viewportHeight}
  onkeydown={onKeydown}
  onclick={closeCollapseMenu}
  onkeyup={trackShift}
  onblur={() => {
    shiftHeld = false;
    releaseScroll();
  }}
  onpaste={onPaste}
  ondragover={keepPage}
  ondrop={keepPage}
  onpointerdowncapture={holdScrollFrom}
  onpointerup={releaseScroll}
  ondragend={releaseScroll}
  onwheel={releaseScroll}
  onscroll={keepHeldScroll}
/>

<div class="top" bind:clientHeight={topHeight}>
  <header class="toolbar">
    <span class="overview" title={t.tree.overviewTitle(version)}>
      {t.tree.overview(openWindowCount, overview.windows, overview.tabs)}
    </span>
    <button
      type="button"
      class="undo"
      title={client.undoLabel ? t.tree.undoTitle(client.undoLabel) : t.tree.nothingToUndo}
      aria-label={t.tree.undo}
      disabled={!client.undoLabel}
      onclick={() => client.send({ type: 'undo' })}
    >
      <Icon name="undo" />
    </button>
    <button
      type="button"
      class="undo redo"
      title={client.redoLabel ? t.tree.redoTitle(client.redoLabel) : t.tree.nothingToRedo}
      aria-label={t.tree.redo}
      disabled={!client.redoLabel}
      onclick={() => client.send({ type: 'redo' })}
    >
      <Icon name="redo" />
    </button>
    <button
      type="button"
      class="undo quick-button"
      title={t.quickList.open}
      aria-label={t.quickList.open}
      onclick={() => (client.quickListOpen = true)}
    >
      <Icon name="quick-list" />
    </button>
    <!-- The sync at a glance: only when a place is set up. -->
    <SyncBadge />
    <Help bind:this={help} {client} />
    <Menu {client} {openWindowCount} onCleanup={() => void cleanup.open()} />
    <Cleanup bind:this={cleanup} {client} />
  </header>

  <div class="search">
    <span class="search-field">
      <input
        bind:this={searchInput}
        type="search"
        placeholder={t.tree.searchPlaceholder}
        aria-label={t.tree.searchLabel}
        value={client.searchText}
        oninput={(event) => client.setSearch(event.currentTarget.value)}
        onkeydown={onSearchKeydown}
      />
      <!-- Our own ✕: Firefox shows none in a search field, Chrome's is hidden for the same look. -->
      {#if client.searchText}
        <button
          type="button"
          class="clear-search"
          aria-label={t.tree.clearSearch}
          title={t.tree.clearSearch}
          onclick={() => {
            client.setSearch('');
            searchInput?.focus();
          }}><Icon name="close" /></button
        >
      {/if}
    </span>
    {#if client.filter}
      <!-- While searching: the matches, Next/Previous and how they are shown. -->
      <span class="matches" title={t.tree.matches(client.filter.tabCount)}>
        {client.allHits.length === 0
          ? t.tree.matches(0)
          : client.currentHit && client.allHits.includes(client.currentHit)
            ? `${client.allHits.indexOf(client.currentHit) + 1}/${client.allHits.length}`
            : t.tree.matches(client.filter.tabCount)}{client.remoteHitOrder.length > 0
          ? ` · ${t.tree.readOnlyMatches(client.remoteHitOrder.length)}`
          : ''}
      </span>
      <button
        type="button"
        class="tool"
        title={t.tree.previousHit}
        aria-label={t.tree.previousHit}
        disabled={client.allHits.length === 0}
        onclick={() => client.goToHit(-1)}
      >
        <Icon name="hit-up" />
      </button>
      <button
        type="button"
        class="tool"
        title={t.tree.nextHit}
        aria-label={t.tree.nextHit}
        disabled={client.allHits.length === 0}
        onclick={() => client.goToHit(1)}
      >
        <Icon name="hit-down" />
      </button>
      <button
        type="button"
        class="tool mode"
        title={client.searchMode === 'context' ? t.tree.modeContextTitle : t.tree.modeFilterTitle}
        aria-label={t.tree.searchMode}
        aria-pressed={client.searchMode === 'context'}
        onclick={() => client.setSearchMode(client.searchMode === 'context' ? 'filter' : 'context')}
      >
        <Icon name={client.searchMode === 'context' ? 'search-context' : 'search-filter'} />
      </button>
    {:else}
      <!-- Moving around the list: the active tab, the open windows, folding. -->
      <button
        type="button"
        class="tool locate"
        class:following={client.followActive}
        title={t.tree.showActiveTitle}
        aria-label={t.tree.showActive}
        onclick={() => client.showActive()}
      >
        <Icon name="locate" />
      </button>
      <button
        type="button"
        class="tool"
        title={t.tree.previousOpenWindow}
        aria-label={t.tree.previousOpenWindow}
        onclick={() => client.jumpToOpenWindow(-1)}
      >
        <Icon name="window-up" />
      </button>
      <button
        type="button"
        class="tool"
        title={t.tree.nextOpenWindow}
        aria-label={t.tree.nextOpenWindow}
        onclick={() => client.jumpToOpenWindow(1)}
      >
        <Icon name="window-down" />
      </button>
      <div class="collapse">
        <button
          type="button"
          class="tool"
          title={t.tree.collapseMenu}
          aria-label={t.tree.collapseMenu}
          aria-haspopup="menu"
          aria-expanded={collapseOpen}
          onclick={() => (collapseOpen = !collapseOpen)}
        >
          <Icon name="collapse-all" />
        </button>
        {#if collapseOpen}
          <div
            class="collapse-items"
            role="menu"
            use:menuKeys={{ onClose: () => (collapseOpen = false) }}
          >
            {#each [['windows', true, t.tree.collapseWindows], ['windows', false, t.tree.expandWindows], ['sections', true, t.tree.collapseSections], ['sections', false, t.tree.expandSections]] as const as [scope, collapsed, label] (label)}
              <button
                type="button"
                role="menuitem"
                onclick={() => {
                  collapseOpen = false;
                  client.collapseAll(scope, collapsed);
                }}>{label}</button
              >
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
  <!-- The setup stays in view, however far down the list one is. -->
  {#if !client.panel}
    <Setup {client} />
  {/if}
</div>

<!-- Floats over the list, so that the list never jumps when a notice comes or goes. -->
{#if client.notice}
  <div class="notice" role="status">
    <span>{client.notice}</span>
    {#if client.noticeAction}
      {@const action = client.noticeAction}
      <button
        type="button"
        class="notice-action"
        onclick={() => {
          client.notice = undefined;
          action.run();
        }}>{action.label}</button
      >
    {/if}
    <button
      type="button"
      aria-label={t.tree.closeNotice}
      onclick={() => (client.notice = undefined)}
    >
      ×
    </button>
  </div>
{/if}

<main
  bind:this={main}
  class:shift-held={shiftHeld}
  class:skip-offscreen={client.labs.skipOffscreen}
  onpointerdown={onMainPointerDown}
  onpointermove={onMainPointerMove}
  onpointerup={onMainPointerUp}
  onpointercancel={onMainPointerUp}
>
  {#if !client.loaded || !client.labsKnown}
    <p class="hint">{t.tree.connecting}</p>
  {:else}
    {#if client.filter && client.filter.tabCount === 0}
      <p class="hint">{t.tree.nothingFound}</p>
    {:else if windowIds.length === 0 && !client.filter}
      <p class="hint">{t.tree.noWindowsBefore}<kbd>N</kbd>{t.tree.noWindowsAfter}</p>
    {/if}
    <!-- Always in the page: a search that finds nothing only hides the entries. -->
    <ul
      bind:this={treeList}
      class="tree"
      class:virtual
      role="tree"
      aria-label={t.tree.treeLabel}
      aria-multiselectable="true"
      hidden={shownCount === 0}
      onfocusin={(event) => {
        // Came by keyboard (Tab): the focus shows at once, not only after an arrow key.
        const target = event.target as HTMLElement;
        if (target.matches(':focus-visible')) client.showFocus = true;
        // The row Tab reached becomes the keyboard's row, so that the keys act on it.
        const rowId = target.matches('.main')
          ? target.closest<HTMLElement>('.row')?.dataset.id
          : undefined;
        if (rowId !== undefined && client.focusId !== rowId) client.focusId = rowId;
      }}
    >
      {#if virtual && treeList}
        <!-- An experiment (Settings → Labs): only the rows near the view are in the page. -->
        <VirtualTree {client} list={treeList} groups={rowGroups} shown={rowShown} />
      {:else if virtual}
        <!-- The list element comes first; the rows follow at once. -->
      {:else if client.showListHeads && !client.panel}
        <!-- Several lists in the tree: each under its head. -->
        {#each client.shownLists as list (list.id)}
          {@const ids = windowIds.filter(
            (id) => (client.nodes.get(id)?.listId ?? 'main') === list.id,
          )}
          {@const collapsed = client.collapsedLists.includes(list.id) && !client.filter}
          <ListHead
            {client}
            {list}
            {collapsed}
            count={ids.filter((id) => !isArchived(id)).length}
          />
          <!-- Collapsed: hidden, but kept in the page, so that opening it again is instant. -->
          {#each ids as id (id)}
            <TreeItem {client} {id} concealed={collapsed || concealed(id)} />
          {/each}
        {/each}
      {:else}
        {#each windowIds as id (id)}
          <TreeItem {client} {id} concealed={concealed(id)} />
        {/each}
      {/if}
    </ul>
    {#if client.panel}
      {#if windowIds.length === 0 && client.panelWindowId !== undefined}
        <p class="hint">{t.tree.panelNoWindow}</p>
      {/if}
      <!-- The side panel shows one window; the whole list is in Tab-Bat's own window. -->
      <button
        type="button"
        class="open-tree"
        onclick={() => client.send({ type: 'show-in-tree', nodeId: windowIds[0] })}
        >{t.tree.panelOpenTree}</button
      >
    {:else}
      <Archive {client} windowIds={archivedIds} top={topHeight} />
      <RemoteMachines {client} />
    {/if}
  {/if}
</main>

{#if client.loaded}
  <StickyWindow {client} top={topHeight} />
{/if}

<ContextMenu {client} />
<ConfirmOpen {client} />
<ConfirmAcross {client} />
<AskDialog />

{#if client.quickListOpen}
  <div class="quick-overlay">
    <QuickList
      {client}
      currentWindowId={client.currentWindowId}
      onClose={() => (client.quickListOpen = false)}
      revealOnClick={client.clickMode === 'double' && !client.panel}
      onReveal={(id) => client.reveal(revealTarget(client.nodes, id))}
    />
  </div>
{/if}

{#if lasso && lassoMoved}
  {@const box = lassoBox(lasso)}
  <div
    class="lasso"
    style:left="{box.left}px"
    style:top="{box.top}px"
    style:width="{box.width}px"
    style:height="{box.height}px"
  ></div>
{/if}

<style>
  .top {
    position: sticky;
    top: 0;
    z-index: 2;
  }

  .toolbar {
    position: relative;
    /* Above the search and the notice, so that the menu opens over them. */
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.5rem 0.4rem 0.75rem;
    background: var(--bg-raised);
    border-bottom: 1px solid var(--border);
  }

  /* Wraps between its parts in a narrow panel instead of being cut. */
  .overview {
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    color: var(--text-muted);
    font-size: 0.85em;
    line-height: 1.2;
  }

  .undo {
    display: grid;
    place-items: center;
    margin-left: auto;
    padding: 0.25rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    cursor: pointer;
  }

  .redo {
    margin-left: -0.3rem;
  }

  .undo.quick-button {
    margin-left: 0;
  }

  .quick-overlay {
    animation: tab-bat-appear var(--motion) ease-out;
    position: fixed;
    inset: 0;
    z-index: 7;
    display: flex;
    flex-direction: column;
  }

  .quick-overlay > :global(.quick) {
    flex: 1;
  }

  .tool {
    display: grid;
    flex: none;
    place-items: center;
    padding: 0.25rem 0.35rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    cursor: pointer;
  }

  .tool:hover:not(:disabled) {
    background: var(--row-hover);
  }

  .tool:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .tool.mode[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--accent);
  }

  .search .tool + .tool,
  .search .tool + .collapse {
    margin-left: -0.3rem;
  }

  /* While the list follows the active tab, the button says so. */
  .locate.following {
    border-color: var(--accent);
    color: var(--accent);
  }

  .collapse {
    position: relative;
  }

  .collapse-items {
    animation: tab-bat-appear var(--motion) ease-out;
    position: absolute;
    right: 0;
    top: calc(100% + 0.25rem);
    z-index: 3;
    display: flex;
    flex-direction: column;
    min-width: 13rem;
    padding: 0.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  .collapse-items button {
    padding: 0.35rem 0.6rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .collapse-items button:hover {
    background: var(--row-hover);
  }

  .undo:hover:not(:disabled) {
    background: var(--row-hover);
  }

  .undo:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .search {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.3rem 0.5rem;
    background: var(--bg-raised);
    border-bottom: 1px solid var(--border);
  }

  .search-field {
    position: relative;
    display: flex;
    flex: 1;
    min-width: 0;
  }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 0.2rem 1.6rem 0.2rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  .search input::-webkit-search-cancel-button {
    display: none;
  }

  .clear-search {
    position: absolute;
    top: 50%;
    right: 0.2rem;
    display: grid;
    place-items: center;
    min-width: 1.5rem;
    min-height: 1.5rem;
    padding: 0.15rem;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--text-muted);
    cursor: pointer;
    transform: translateY(-50%);
  }

  .clear-search:hover {
    background: var(--row-hover);
    color: inherit;
  }

  .matches {
    flex: none;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  .notice {
    animation: tab-bat-appear var(--motion) ease-out;
    position: fixed;
    right: 0.75rem;
    bottom: 0.75rem;
    left: 0.75rem;
    z-index: 6;
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--notice-bg);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  .notice span {
    flex: 1;
  }

  .notice button {
    border: 0;
    background: none;
    color: inherit;
    font-size: 1.1em;
    line-height: 1;
    cursor: pointer;
  }

  .notice .notice-action {
    flex: none;
    padding: 0.1rem 0.5rem;
    border: 1px solid currentColor;
    border-radius: 4px;
    font: inherit;
    font-weight: 600;
    white-space: nowrap;
  }

  .tree {
    margin: 0;
    padding: 0.25rem 0.5rem 1rem;
  }

  /* Room below the list to start a selection rectangle. */
  /* Room below the list, so that a notice at the bottom covers nothing. */
  main {
    min-height: calc(100vh - 6rem);
    padding-bottom: 4rem;
    user-select: none;
  }

  .lasso {
    position: fixed;
    z-index: 5;
    border: 1px solid var(--focus-ring);
    background: var(--selected-bg);
    pointer-events: none;
  }

  .hint {
    padding: 0.75rem;
    color: var(--text-muted);
  }

  .open-tree {
    display: block;
    margin: 0.5rem auto;
    padding: 0.3rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .open-tree:hover {
    background: var(--row-hover);
  }
</style>
