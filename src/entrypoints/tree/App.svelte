<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { freshRequest, helpRequestSetting } from '@/lib/help-links';
  import { appVersion } from '@/lib/version';
  import { freshSearch, searchRequestSetting } from '@/lib/omnibox';
  import { composing } from '@/lib/ui/composing';
  import { menuKeys } from '@/lib/ui/menu-keys';
  import { t } from '@/lib/i18n';
  import { hiddenBySections } from '@/lib/tree/sections';
  import { overviewCounts } from '@/lib/tree/overview';
  import { revealTarget } from '@/lib/tree/quick-list';
  import { isArchivedWindow, ROOT_ID } from '@/lib/tree/types';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import Archive from './Archive.svelte';
  import Cleanup from './Cleanup.svelte';
  import ConfirmOpen from './ConfirmOpen.svelte';
  import ConfirmAcross from './ConfirmAcross.svelte';
  import LinkQuestion from './LinkQuestion.svelte';
  import Setup from './Setup.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import DropLabel from './DropLabel.svelte';
  import Icon from './Icon.svelte';
  import Help from './Help.svelte';
  import Menu from './Menu.svelte';
  import News from './News.svelte';
  import QuickList from './QuickList.svelte';
  import RemoteMachines from './RemoteMachines.svelte';
  import StickyWindow from './StickyWindow.svelte';
  import ShowActiveButton from './ShowActiveButton.svelte';
  import StateFilterButton from './StateFilterButton.svelte';
  import SyncBadge from './SyncBadge.svelte';
  import ProfileStrip from './ProfileStrip.svelte';
  import TreeOverview from './TreeOverview.svelte';
  import UndoHistory from './UndoHistory.svelte';
  import VirtualTree from './VirtualTree.svelte';
  import { handleTreeKey, listHeadAt, onArchiveHead, ownsPaste, routeKey } from './keyboard';
  import { keepClearOfNotice, TreeClient } from './tree-client.svelte';
  import { ContainerOffer } from './container-offer';
  import { ArrivedNote } from './arrived-note';

  const version = appVersion();
  const client = new TreeClient();
  client.watchSettings();
  client.connect();
  // The view closes: what it waits for runs no more (see also `later` below).
  let destroyed = false;
  const laterTimers: ReturnType<typeof setTimeout>[] = [];
  onDestroy(() => {
    destroyed = true;
    client.stop();
    for (const timer of laterTimers) clearTimeout(timer);
  });
  /** Runs `run` after `ms`, unless the view closed meanwhile. */
  function later(run: () => void, ms: number): void {
    if (!destroyed) laterTimers.push(setTimeout(run, ms));
  }

  let searchInput: HTMLInputElement;
  let cleanup: Cleanup;

  // Once the list is there, perhaps suggest cleaning up old tabs.
  let cleanupChecked = false;
  $effect(() => {
    if (!client.loaded || cleanupChecked) return;
    cleanupChecked = true;
    void client.suggestCleanup(() => void cleanup.open());
  });
  // Firefox: tabs in containers while opening in them is off: offered once, in this window.
  const containerOffer = new ContainerOffer();
  $effect(() => {
    if (!client.loaded || client.panel) return;
    void containerOffer.check(client);
  });
  // Lists that arrived later, not loaded: said once, quietly, with the way to the settings.
  const arrivedNote = new ArrivedNote(client);
  $effect(() => {
    if (!client.loaded) return;
    return arrivedNote.watch();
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
  // While dragging: the pointer for the label, the scrolling at the edge of the list below
  // the toolbar.
  $effect(() =>
    client.drag.follow(window, {
      dragging: () => client.dragging,
      holds: () => client.dragIds.length > 0,
      edges: () => ({ top: topHeight, bottom: window.innerHeight }),
    }),
  );

  /**
   * While a notice floats at the bottom, what it covers is a covered part like the top
   * (--covered-bottom: its height and its distance from the edge): the page gets that much
   * room below its end, and the keyboard's focus in the tree, when the notice comes or grows
   * over it, comes up above it (see keepClearOfNotice for each later focus).
   */
  function coverBottom(floating: HTMLElement) {
    const root = document.documentElement.style;
    // The notice stays while its text changes: a longer one grows over the focus as well.
    let covered = 0;
    const observer = new ResizeObserver(() => {
      if (floating.offsetHeight === 0) {
        root.removeProperty('--covered-bottom');
        covered = 0;
        return;
      }
      const fromEdge = window.innerHeight - floating.getBoundingClientRect().bottom;
      const height = floating.offsetHeight + fromEdge + 4;
      root.setProperty('--covered-bottom', `${height}px`);
      const grew = height > covered;
      covered = height;
      if (!grew) return;
      const focused = document.activeElement;
      if (focused?.closest('.tree') && focused.matches(':focus-visible')) {
        keepClearOfNotice(focused);
      }
    });
    observer.observe(floating);
    return {
      destroy() {
        observer.disconnect();
        root.removeProperty('--covered-bottom');
      },
    };
  }

  let stopButton = $state<HTMLButtonElement>();

  /** Stops getting titles; the keyboard goes on in the tree, as the button goes. */
  function stopTitles() {
    client.send({ type: 'stop-titles' });
    focusTree();
  }

  function focusTree() {
    (main.querySelector<HTMLElement>('.tree [tabindex="0"]') ?? searchInput).focus();
  }

  // The same when the titles are there and the button goes by itself, with the focus on it:
  // before it is taken out, as the page would have the focus after that.
  $effect.pre(() => {
    if (client.titles) return;
    untrack(() => {
      if (stopButton && document.activeElement === stopButton) focusTree();
    });
  });

  /** What had the focus when the quick list opened over the tree. */
  let beforeQuickList: Element | null = null;
  const quickListShown = $derived(client.quickListOpen || client.movePicking !== undefined);
  // Before it is drawn or taken out: it takes the focus when it opens, and its field has it
  // until it closes.
  $effect.pre(() => {
    if (!quickListShown) return;
    beforeQuickList = document.activeElement;
    return () => void tick().then(leaveQuickList);
  });

  /**
   * The quick list closed: the focus goes back to what had it, unless it went elsewhere on
   * purpose (to the row of the window picked). Opened from an entry of a row's menu, which is
   * gone, it goes to that row.
   */
  function leaveQuickList() {
    if (destroyed || document.activeElement !== document.body) return;
    const before = beforeQuickList;
    if (before === document.body) return;
    if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    else client.focusRow(client.focusId, { show: client.showFocus });
  }

  function focusSearch() {
    searchInput.focus();
    searchInput.select();
  }

  /**
   * Whether Shift is held. Chrome starts no drag when Shift is held over an element inside
   * the dragged row, so the rows' contents let the pointer through meanwhile (see TreeItem).
   */
  let shiftHeld = $state(false);

  /** Whether undo and redo are for the private windows now: the two buttons show and say it. */
  const inPrivate = $derived(client.historyArea === 'private');
  const undoTexts = $derived.by(() => {
    const label = client.undoLabel;
    if (inPrivate) {
      return {
        name: t.tree.undoPrivate,
        title: label ? t.tree.undoPrivateTitle(label) : t.tree.nothingToUndoPrivate,
      };
    }
    return { name: t.tree.undo, title: label ? t.tree.undoTitle(label) : t.tree.nothingToUndo };
  });
  const redoTexts = $derived.by(() => {
    const label = client.redoLabel;
    if (inPrivate) {
      return {
        name: t.tree.redoPrivate,
        title: label ? t.tree.redoPrivateTitle(label) : t.tree.nothingToRedoPrivate,
      };
    }
    return { name: t.tree.redo, title: label ? t.tree.redoTitle(label) : t.tree.nothingToRedo };
  });

  function trackShift(event: KeyboardEvent) {
    shiftHeld = event.shiftKey;
  }

  /** Whether a dialog is open: it handles its own keys. */
  const dialogOpen = () => document.querySelector('dialog[open]') !== null;

  function onKeydown(event: KeyboardEvent) {
    trackShift(event);
    releaseScroll();
    // Which keys the tree takes, and which belong to what has them (see `routeKey`).
    const route = routeKey(event, event.target as Element | null, {
      quickListOpen: client.quickListOpen || client.movePicking !== undefined,
      dialogOpen: dialogOpen(),
      contextMenuOpen: client.contextMenu !== undefined,
      moving: client.moveIds.length > 0,
    });
    if (route === 'tree') client.goOn();
    if (route === 'search') {
      event.preventDefault();
      focusSearch();
    } else if (route === 'redo') {
      event.preventDefault();
      client.takeBack('redo');
    } else if (route === 'undo') {
      event.preventDefault();
      client.takeBack('undo');
    } else if (
      route === 'tree' &&
      handleTreeKey(client, event, { openHelp: () => help.open(), focusSearch })
    ) {
      event.preventDefault();
    }
  }

  /** Ctrl+V in the list (not in a text field): pastes Markdown or addresses below the row. */
  function onPaste(event: ClipboardEvent) {
    if (ownsPaste(event.target as Element | null, dialogOpen())) return;
    if (client.moveIds.length > 0) {
      // While moving: Ctrl+V puts the entries next to the focus, as Enter does; on a list's
      // head (also of an empty list), at the end of that list; on the archive's, there.
      event.preventDefault();
      const listId = listHeadAt(event.target as Element | null);
      if (listId !== undefined) client.finishMovingIntoList(listId);
      else if (onArchiveHead(event.target as Element | null)) client.finishMovingIntoArchive();
      else client.finishMoving('focus');
      return;
    }
    const text = event.clipboardData?.getData('text/plain') ?? '';
    // On a list's head: at the end of that list.
    if (client.paste(text, listHeadAt(event.target as Element | null))) event.preventDefault();
  }

  function onSearchKeydown(event: KeyboardEvent) {
    // A key of the input method: the word is still being composed.
    if (composing(event)) return;
    if (event.key === 'Enter' && (client.searchText || client.filter)) {
      // Enter and Shift+Enter go through the matches, as in the browser's own search; also
      // through what a state filter leaves while the field is empty.
      event.preventDefault();
      client.setSearch(client.searchText, { now: true });
      client.goToHit(event.shiftKey ? -1 : 1, { keepFocus: true });
    } else if (event.key === 'Escape' && (client.searchText || client.stateFilter !== 'all')) {
      // One key clears both: the search and the state filter next to it.
      event.preventDefault();
      client.clearSearch();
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
    client.goOn();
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
      client.selectNothing();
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
  const isArchived = (id: string) => isArchivedWindow(client.nodes.get(id));
  const isVisible = (id: string) => !client.filter || client.filter.visible.has(id);
  // Collapsed sections hide their windows, except while a search shows what is in them.
  const hiddenIds = $derived(
    client.filter && !client.inContext ? new Set<string>() : hiddenBySections(client.nodes),
  );
  const concealed = (id: string) =>
    hiddenIds.has(id) && !(client.filter !== undefined && client.filter.visible.has(id));
  /**
   * The top level of the main list (windows, notes and separators), also in the side panel;
   * the search and collapsed sections only hide some.
   */
  const windowIds = $derived(allWindowIds.filter((id) => !isArchived(id)));
  let treeList = $state<HTMLUListElement | undefined>();
  /** The parts of the tree: under each list's head, or all. */
  const rowGroups = $derived(
    client.showListHeads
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
  const overview = $derived(overviewCounts(client.nodes, allWindowIds));
  const openWindowCount = $derived(overview.openWindows);

  // A link in the settings asks for the help at a part: shown here, then forgotten.
  const showRequestedHelp = (request: Parameters<typeof freshRequest>[0]) => {
    if (!freshRequest(request, Date.now()) || !help) return;
    help.open(request.part);
    void helpRequestSetting.setValue(null);
  };
  void helpRequestSetting
    .getValue()
    .then((request) => later(() => showRequestedHelp(request), 300));
  helpRequestSetting.watch(showRequestedHelp);

  // Enter in the address bar without picking a suggestion: the hits here.
  const showRequestedSearch = (request: Parameters<typeof freshSearch>[0]) => {
    if (!freshSearch(request, Date.now())) return;
    client.setSearch(request.query, { now: true });
    void searchRequestSetting.setValue(null);
  };
  void searchRequestSetting
    .getValue()
    .then((request) => later(() => showRequestedSearch(request), 300));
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
    client.goOn();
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
  <!-- This profile's name and color, when shown (settings, "This profile"). -->
  <ProfileStrip />
  <header class="toolbar">
    <TreeOverview counts={overview} {version} />
    <!-- The buttons stay together: the counter goes below them, not between them. -->
    <div class="actions">
      <button
        type="button"
        class="undo"
        title={undoTexts.title}
        aria-label={undoTexts.name}
        disabled={!client.undoLabel}
        onclick={() => client.takeBack('undo')}
      >
        <Icon name="undo" />
        {#if inPrivate}<span class="private-mark"><Icon name="private" /></span>{/if}
      </button>
      <button
        type="button"
        class="undo redo"
        title={redoTexts.title}
        aria-label={redoTexts.name}
        disabled={!client.redoLabel}
        onclick={() => client.takeBack('redo')}
      >
        <Icon name="redo" />
        {#if inPrivate}<span class="private-mark"><Icon name="private" /></span>{/if}
      </button>
      <!-- Several steps at once: the history of undo and redo. -->
      <UndoHistory {client} onEmptied={focusTree} />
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
      <Menu
        {client}
        {openWindowCount}
        onCleanup={() => void cleanup.open()}
        onDuplicates={() => void cleanup.openDuplicates()}
      />
      <Cleanup bind:this={cleanup} {client} />
    </div>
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
      {#if client.searchText || client.stateFilter !== 'all'}
        {@const clearLabel =
          client.stateFilter === 'all' ? t.tree.clearSearch : t.tree.clearSearchAndFilter}
        <button
          type="button"
          class="clear-search"
          aria-label={clearLabel}
          title={clearLabel}
          onclick={() => {
            client.clearSearch();
            searchInput?.focus();
          }}
        >
          <Icon name="close" />
        </button>
      {/if}
    </span>
    <StateFilterButton {client} />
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
      <!-- A state filter always shows only what it leaves (see TreeSearch.inContext). -->
      {#if client.stateFilter === 'all'}
        <button
          type="button"
          class="tool mode"
          title={client.searchMode === 'context' ? t.tree.modeContextTitle : t.tree.modeFilterTitle}
          aria-label={t.tree.searchMode}
          aria-pressed={client.searchMode === 'context'}
          onclick={() =>
            client.setSearchMode(client.searchMode === 'context' ? 'filter' : 'context')}
        >
          <Icon name={client.searchMode === 'context' ? 'search-context' : 'search-filter'} />
        </button>
      {/if}
    {:else}
      <!-- Moving around the list: the active tab, the open windows, folding. -->
      <ShowActiveButton {client} />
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
                }}
              >
                {label}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
  <!-- The setup stays in view, however far down the list one is; it belongs to Tab-Bat's own
       window, so that it does not show twice when the side panel is open too. -->
  {#if !client.panel}
    <Setup {client} />
  {/if}
  <!-- What is new after a bigger update: stays in view under the search, however far down
       the list one is; its height counts in the top, so rows reached by keys or a jump do
       not end up under it. -->
  <News
    onHelp={(part) => help.open(part)}
    onClosed={() =>
      (main.querySelector<HTMLElement>('.tree [tabindex="0"]') ?? searchInput).focus()}
  />
</div>

<!--
  Floats over the list, so that the list never jumps when a notice comes or goes. The live
  region around it is always there, so that screen readers hear a notice when it comes. What
  goes on (titles being fetched) stands above it, outside of it: read aloud once, not with
  each number.
-->
<div class="floating" use:coverBottom>
  {#if client.titles}
    <div class="notice titles">
      <span>{t.tree.gettingTitles(client.titles.done, client.titles.total)}</span>
      <button type="button" class="notice-action" bind:this={stopButton} onclick={stopTitles}>
        {t.tree.stopTitles}
      </button>
    </div>
  {/if}
  <div role="status">
    <!-- No button closes it: it goes when the background answers. -->
    {#if client.noAnswer}
      <div class="notice"><span>{client.noAnswer}</span></div>
    {/if}
    {#each client.requestNotices as said (said)}
      <div class="notice">
        <span>{said}</span>
        <button
          type="button"
          aria-label={t.tree.closeNotice}
          onclick={() => client.closeRequestNotice(said)}
        >
          ×
        </button>
      </div>
    {/each}
    {#if client.notice}
      <div class="notice">
        <span>{client.notice}</span>
        {#if client.noticeAction}
          {@const action = client.noticeAction}
          <button
            type="button"
            class="notice-action"
            onclick={() => {
              client.notice = undefined;
              action.run();
            }}
          >
            {action.label}
          </button>
        {/if}
        {#if client.noticeMore}
          {@const more = client.noticeMore}
          <button
            type="button"
            class="notice-action"
            onclick={() => {
              client.notice = undefined;
              more.run();
            }}
          >
            {more.label}
          </button>
        {/if}
        <button type="button" aria-label={t.tree.closeNotice} onclick={() => client.closeNotice()}>
          ×
        </button>
      </div>
    {/if}
  </div>
</div>

<main
  bind:this={main}
  class:shift-held={shiftHeld}
  class:drop-preview={client.drag.previewing}
  class:drop-greyed={client.dragging}
  onpointerdown={onMainPointerDown}
  onpointermove={onMainPointerMove}
  onpointerup={onMainPointerUp}
  onpointercancel={onMainPointerUp}
>
  <!-- Also until the settings for dragging and Labs are read, so that the tree is drawn once. -->
  {#if !client.loaded || !client.drag.ready || !client.labsReady}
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
      role="tree"
      aria-label={t.tree.treeLabel}
      aria-multiselectable="true"
      hidden={shownCount === 0}
      onfocusin={(event) => {
        // Came by keyboard (Tab): the focus shows at once, not only after an arrow key.
        const target = event.target as HTMLElement;
        // A list's head shows its own focus: the keyboard's row keeps no mark meanwhile.
        if (target.matches(':focus-visible') && !target.closest('[data-list-head]')) {
          client.showFocus = true;
        }
        // The row Tab reached becomes the keyboard's row, so that the keys act on it.
        const rowId = target.matches('.main')
          ? target.closest<HTMLElement>('.row')?.dataset.id
          : undefined;
        if (rowId !== undefined && client.focusId !== rowId) {
          client.focusId = rowId;
          client.choseFocus(rowId);
        }
      }}
    >
      <!-- Only the rows near the view are in the page; the list element comes first. -->
      {#if treeList}
        <VirtualTree {client} list={treeList} groups={rowGroups} shown={rowShown} />
      {/if}
    </ul>
    <Archive {client} windowIds={archivedIds} top={topHeight} />
    <!-- A state filter shows only what it leaves: the other trees hide meanwhile. -->
    {#if client.stateFilter === 'all'}
      <RemoteMachines {client} />
    {/if}
  {/if}
</main>

{#if client.loaded}
  <StickyWindow {client} top={topHeight} />
{/if}

<ContextMenu {client} />
<DropLabel {client} />
<!-- Tab by tab: where a tab is in the queue after a change from the menu or a drop. -->
<span class="sr-only" role="status">{client.queueSaid}</span>
<!-- Undo and redo are for the other history now: the buttons show it, this says it. -->
<span class="sr-only" role="status">{client.areaSaid}</span>
<span class="sr-only" role="status">
  {client.titles ? t.tree.titlesRunning(client.titles.total) : ''}
</span>
<ConfirmOpen {client} />
<ConfirmAcross {client} />
<AskDialog />
<LinkQuestion {client} />

{#if client.movePicking}
  {@const moving = client.movePicking}
  <!-- "Find a target …" of "Move ›": the quick list picks where the entries go. -->
  <div class="quick-overlay" role="dialog" aria-labelledby="pick-heading">
    <div class="pick-head">
      <h2 id="pick-heading">{t.contextMenu.moveFindHeading(moving.length)}</h2>
    </div>
    <QuickList
      {client}
      currentWindowId={client.currentWindowId}
      onClose={() => (client.movePicking = undefined)}
      onReveal={() => undefined}
      pickHint={t.contextMenu.moveFindHint}
      leaveOut={client.ownWindowOf(moving)}
      onPick={(entry) => client.pickMoveTarget(entry.id)}
    />
  </div>
{:else if client.quickListOpen}
  <div class="quick-overlay" role="dialog" aria-label={t.quickList.title}>
    <QuickList
      {client}
      currentWindowId={client.currentWindowId}
      onClose={() => (client.quickListOpen = false)}
      revealOnClick={client.clickMode === 'double'}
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
    /*
     * Where the counter does not fit beside the buttons as one line (a narrow panel, longer
     * words, large numbers, the sync mark as a further button), it takes a line of its own
     * below them (the buttons are one item): the first line of a reversed wrap is the
     * lowest. Decided by the counter's own width, not by a width chosen for one language.
     */
    flex-wrap: wrap-reverse;
    align-items: center;
    gap: 0.25rem 0.5rem;
    padding: 0.4rem 0.5rem 0.4rem 0.75rem;
    background: var(--bg-raised);
    border-bottom: 1px solid var(--border);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }

  .undo {
    position: relative;
    display: grid;
    place-items: center;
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
    min-height: 0;
  }

  .pick-head {
    padding: var(--space-2, 0.5rem) 0.75rem;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
  }

  .pick-head h2 {
    margin: 0;
    font-size: 1rem;
  }

  /* Global within the search bar: some of its buttons are components of their own. */
  .search :global(.tool) {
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

  .search :global(.tool:hover:not(:disabled)) {
    background: var(--row-hover);
  }

  .search :global(.tool:disabled) {
    opacity: 0.4;
    cursor: default;
  }

  /* A switched-on button, such as the search mode, says so. */
  .search :global(.tool[aria-pressed='true']) {
    border-color: var(--accent);
    color: var(--accent);
  }

  /* A state filter that is on, or following the active tab: the accent color, and a bar under
     the icon so that color is not the only sign. */
  .search :global(.tool.on) {
    border-color: var(--accent);
    box-shadow: inset 0 -2px 0 var(--accent);
    color: var(--accent);
  }

  /* Forced colours drop the shadow and give every button the same system colours: a button
     that is on takes the colours of a selection, also under the pointer. */
  @media (forced-colors: active) {
    .search :global(.tool.on),
    .search :global(.tool.on:hover:not(:disabled)),
    .search :global(.tool[aria-pressed='true']),
    .search :global(.tool[aria-pressed='true']:hover:not(:disabled)) {
      forced-color-adjust: none;
      border-color: Highlight;
      background: Highlight;
      color: HighlightText;
    }
  }

  .search :global(.tool + .tool),
  .search :global(.tool + .collapse) {
    margin-left: -0.3rem;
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
    border-color: color-mix(in srgb, var(--border) 40%, transparent);
    cursor: default;
  }

  /* Not the whole button: the mark of the private windows stays as clear as before. */
  .undo:disabled > :global(svg) {
    opacity: 0.4;
  }

  /* In the corner of both buttons, over them, so that nothing moves when it comes or goes. */
  .private-mark {
    position: absolute;
    right: -6px;
    bottom: -6px;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 15px;
    height: 15px;
    box-sizing: border-box;
    border: 1px solid var(--text-muted);
    border-radius: 50%;
    background: var(--bg);
    color: var(--text);
    pointer-events: none;
  }

  .private-mark > :global(svg) {
    width: 11px;
    height: 11px;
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

  .floating {
    position: fixed;
    right: 0.75rem;
    bottom: 0.75rem;
    left: 0.75rem;
    z-index: 6;
    display: flex;
    flex-direction: column;
  }

  .floating .titles:has(+ div > .notice) {
    margin-bottom: 0.5rem;
  }

  .floating .notice:has(+ .notice) {
    margin-bottom: 0.5rem;
  }

  .notice {
    animation: tab-bat-appear var(--motion) ease-out;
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

  /* Two buttons go below the text where they do not fit beside it. */
  .notice:has(.notice-action + .notice-action) {
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .notice:has(.notice-action + .notice-action) span {
    flex: 1 1 14rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .notice:has(.notice-action + .notice-action) .notice-action {
    flex: 0 1 auto;
    white-space: normal;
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
  /*
   * Room below the list, so that a notice at the bottom covers nothing: as high as the
   * notice shown (taller in a narrow window), at least the usual one.
   */
  main {
    min-height: calc(100vh - 6rem);
    padding-bottom: max(4rem, var(--covered-bottom, 0px));
    user-select: none;
  }

  /*
   * What is focused or brought into view in the list stops below the top and the window's
   * head (--covered-top, set by StickyWindow). A margin of what is in the list, not a
   * padding of the page: the browser applies a page's padding to everything, also to the
   * toolbar, which stays in place within it, and scrolled the list by half its height for
   * each focus there (opening the menu, the search). Likewise above a notice at the
   * bottom (--covered-bottom, set while one shows).
   */
  main :global(*) {
    scroll-margin-top: var(--covered-top, 0);
    scroll-margin-bottom: var(--covered-bottom, 0);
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
</style>
