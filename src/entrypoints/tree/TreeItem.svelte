<script module lang="ts">
  import { FirstPress } from '@/lib/ui/first-press';
  import { composing } from '@/lib/ui/composing';

  /** Every press in the page, before a row handles it: a double-click is for its first. */
  const firstPress = new FirstPress();
  window.addEventListener('mousedown', (event) => firstPress.press(event), true);
</script>

<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { own } from '@/lib/guards';
  import { lastTabKeys } from '@/lib/tree-keys';
  import { autoWindowLabel, sitesList, sitesOf, tabsOf } from '@/lib/tree/labels';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import {
    loadableFavicon,
    faviconTone,
    isGenericFavicon,
    storedFavicon,
    type IconTone,
  } from '@/lib/favicon';
  import { dropTargetFor, linkDropTarget } from '@/lib/tree/drop-target';
  import { dropPlace, NO_AIDS, opensOnRest, previewShown } from '@/lib/tree/drop-place';
  import { droppedLinks, LINK_TYPES } from '@/lib/tree/dropped-links';
  import { isOpen, ROOT_ID, type NodeId } from '@/lib/tree/types';
  import { isKeptUnnamed } from '@/lib/tree/start-windows';
  import { listOf } from '@/lib/tree/lists';
  import { closesKept } from '@/lib/tree/tree-actions';
  import { splitNeighbour } from '@/lib/tree/split';
  import { intlLocale, t } from '@/lib/i18n';
  import Icon from './Icon.svelte';
  import KeptMark from './KeptMark.svelte';
  import NextOpeningMark from './NextOpeningMark.svelte';
  import { chipText, setDragChip } from './drag-chip';
  import ReadingMark from './ReadingMark.svelte';
  import { isFirefox, isMac } from '@/lib/platform';
  import { showsContainerMark } from '@/lib/tree/container';
  import type { TreeClient } from './tree-client.svelte';
  import type { Attachment } from 'svelte/attachments';
  import type { EntryRow } from '@/lib/tree/virtual-rows';
  import type { FaintPlaces } from '@/lib/tree/drop-place';

  let {
    client,
    id,
    level = 1,
    last = false,
    listBadge,
    flat,
  }: {
    client: TreeClient;
    id: NodeId;
    level?: number;
    /** The last visible child of its parent: its tree line stops at its row. */
    last?: boolean;
    /** The name of the list a window is in, shown next to it (in the archive). */
    listBadge?: string;
    /**
     * A row of the tree, which is a virtual list (see VirtualTree): drawn alone, without its
     * children, which are rows of their own; with its tree lines, its place among its
     * siblings, and whether the mark of a drop after an expanded entry above goes below it.
     */
    flat: {
      row: EntryRow;
      dropAfter: boolean;
      /** Inside an entry being dragged: dimmed with it. */
      dimmed?: boolean;
      measure: Attachment<HTMLElement>;
      /** The entries shown directly above and below (for the experiments for dragging). */
      above?: NodeId;
      below?: NodeId;
      /** Its drop places shown faintly while dragging (an experiment in Labs). */
      faint?: FaintPlaces;
      /** Nothing dragged may land here: grayed out (an experiment in Labs). */
      greyed?: boolean;
      /**
       * The mark of a drop after the end of a block starts this many levels further left: at
       * the level the entries land on.
       */
      endShift?: number;
      /**
       * Inside the block the dragged entries would land in (an experiment in Labs): the
       * block's level, for the bar at its indent, and whether this is its first or last row.
       */
      block?: { level: number; first: boolean; last: boolean };
      /** Dragged and folded away while the drag lasts (an experiment in Labs). */
      folded?: boolean;
    };
  } = $props();

  const node = $derived(client.nodes.get(id));
  /*
   * This row's share of what the view holds one or a few of (see row-marks.svelte.ts). A
   * row keeps its entry for as long as it lives: the lists of rows are keyed by it.
   */
  const watched = untrack(() => client.rows.watch(id));
  onDestroy(watched.stop);
  /*
   * Whether the row is still there: a lazy icon can finish loading after the virtual list
   * dropped its row, and what the row derived is gone then.
   */
  let alive = true;
  onDestroy(() => (alive = false));
  const marks = watched.marks;
  /** The titles of the tabs beside it in Chrome's split view. */
  const splitWith = $derived(
    client.splitPartners(id).map((other) => {
      const tab = client.nodes.get(other);
      return tab?.type === 'tab' ? tab.title : '';
    }),
  );
  /**
   * The pair of a split view as one unit: a frame around both rows, when they stand
   * next to each other and nothing is in between.
   */
  const splitFrame = $derived.by(() => {
    const partner = client.splitPartners(id)[0];
    const side = splitNeighbour(client.nodes, id, partner);
    // Not before: reading an id the map does not have (`''`) would run this again on every
    // change of any entry, for every row.
    if (!side) return undefined;
    const upper = side === 'next' ? node : client.nodes.get(partner!);
    if (upper && upper.children.length > 0 && !upper.collapsed) return undefined;
    return side === 'next' ? 'top' : 'bottom';
  });
  /** A tab whose icon may not come from its site (private lists, see `iconFromSite`). */
  const offlineIcon = (tab: { chromeTabId: number | null }) =>
    !client.iconFromSite(listOf(client.nodes, id), tab.chromeTabId !== null);
  /** The other devices this entry is open on (an entry's id may be any name). */
  const elsewhere = $derived(own(client.openElsewhere, id));
  /**
   * A window the browser just reported as closed is shown as closed right away, with all its
   * rows, even though the tree only decides a moment later whether it is kept or removed.
   */
  const closing = $derived.by(() => {
    const window = client.nodes.get(flat.row.windowId ?? id);
    return window?.type === 'window' && window.closingSince !== undefined;
  });
  const open = $derived(node && !closing ? isOpen(node) : false);
  /** Whether closing keeps it: not in the private windows, which are never kept. */
  const keeps = $derived(open && closesKept(client.nodes, id));
  /** All tabs of a window, including tabs nested under other tabs, in tree order. */
  const windowTabs = $derived(node?.type === 'window' ? tabsOf(client.nodes, id) : []);
  const tabCount = $derived(windowTabs.length);
  /** Saved tabs of an open window: the window is only partly open. */
  const savedTabCount = $derived(
    open ? windowTabs.filter((tab) => tab.chromeTabId === null).length : 0,
  );
  const selected = $derived(marks.selected);
  const kind = $derived(
    node?.type === 'window'
      ? t.treeItem.kindWindow
      : node?.type === 'note'
        ? t.treeItem.kindNote
        : node?.type === 'separator'
          ? t.treeItem.kindSeparator
          : node?.type === 'group'
            ? t.treeItem.kindGroup
            : t.treeItem.kindTab,
  );
  /** A window without tabs, kept for its notes, is labelled after its first note. */
  const firstNote = $derived.by(() => {
    if (node?.type !== 'window' || windowTabs.length > 0) return undefined;
    const note = node.children
      .map((childId) => client.nodes.get(childId))
      .find((n) => n?.type === 'note');
    return note?.type === 'note' ? note.text.split('\n')[0] : undefined;
  });
  const autoLabel = $derived(firstNote ?? autoWindowLabel(windowTabs, client.windowLabel));
  /**
   * Unnamed windows labelled with their sites' icons: one per site, the most frequent
   * first; generic icons (the globe) say nothing and are left out. Without any, the sites
   * are written out.
   */
  const MAX_SITE_ICONS = 6;
  const generic = new SvelteSet<string>();
  const siteIcons = $derived.by(() => {
    if (client.windowLabel !== 'favicons' || firstNote !== undefined) return [];
    return sitesOf(windowTabs)
      .map(({ host, tab }) => {
        // The browser's store first; where it only knows the globe, the page's own icon.
        const store = storedFavicon(tab.url);
        const own = loadableFavicon(tab.favIconUrl, offlineIcon(tab)) ? tab.favIconUrl : undefined;
        const src =
          store && !generic.has(store) ? store : own && !generic.has(own) ? own : undefined;
        return { host, src };
      })
      .filter((site): site is { host: string; src: string } => site.src !== undefined)
      .slice(0, MAX_SITE_ICONS);
  });
  const moreSites = $derived(
    siteIcons.length > 0 ? sitesOf(windowTabs).length - siteIcons.length : 0,
  );

  function onSiteIconLoad(event: Event, src: string) {
    if (!alive) return;
    void faviconTone(event.currentTarget as HTMLImageElement).then((tone) =>
      siteTones.set(src, tone),
    );
    void isGenericFavicon(event.currentTarget as HTMLImageElement).then((isGeneric) => {
      if (isGeneric) generic.add(src);
    });
  }
  /** Whether the node stands for something in the browser, as opposed to a note or line. */
  const browserEntry = $derived(
    node?.type === 'window' || node?.type === 'tab' || node?.type === 'group',
  );
  /** The tabs of a group, as its row shows their number. */
  const groupTabCount = $derived(node?.type === 'group' ? tabsOf(client.nodes, id).length : 0);
  /** A separator on the top level heads a section: the windows below it up to the next one. */
  const isSection = $derived(node?.type === 'separator' && node.parentId === ROOT_ID);
  const sectionCount = $derived(isSection ? client.sectionWindows(id).length : 0);
  /** Whether the row can be collapsed: it has children, or it is a section with windows. */
  const collapsible = $derived(
    node !== undefined && (node.children.length > 0 || sectionCount > 0),
  );

  const editing = $derived(marks.renaming);

  /** Its window was opened from the archive and goes back there when closed (`ghost.ts`). */
  const ghost = $derived(client.isGhost(flat.row.windowId ?? id));
  /**
   * Its window was just closed in the browser: what becomes of it (`closing.ts`), shown with
   * the dashed frame until it is decided. One from the archive keeps its ghost.
   */
  const closingAs = $derived(client.closingOutcome(flat.row.windowId ?? id));
  const closingTitle = $derived(client.closingTitle(flat.row.windowId ?? id));
  const closingGhost = $derived(closingAs !== undefined && client.isClosingGhost(id));
  /** Tab by tab: a window that opens again with its next tab in a moment (`opensNextShown`). */
  const opensNext = $derived(node?.type === 'window' && client.opensNext(id));
  /** Tab by tab: the tab such a window opens again with (`nextTabShown`). */
  const opensAsNext = $derived(node?.type === 'tab' && client.opensAsNext(id));
  /**
   * Tab by tab: the place of a saved tab among those that wait to be opened; 1 for the one that
   * opens next, also when nothing is in the queue (`TreeClient.queuePlace`).
   */
  const queuePlace = $derived(
    node?.type === 'tab' && !opensAsNext ? client.queuePlace(id, flat.row.windowId) : undefined,
  );
  /** Whether that mark takes the tabs being dragged: those of the same window that may wait. */
  const queueGrows = $derived(client.queueDrop(id, flat.row.windowId));
  const queueAimed = $derived(queueGrows && client.queueTarget === id);
  /** A row inside an open window has the window's tint. */
  const inOpenWindow = $derived.by(() => {
    const windowId = flat.row.windowId;
    if (windowId === undefined || windowId === id) return false;
    const window = client.nodes.get(windowId);
    return window?.type === 'window' && window.closingSince === undefined && isOpen(window);
  });
  /*
   * What the search decides for this row, each a value of its own: a new search (or a
   * change while searching) then re-runs the parts of a row that read them only where the
   * value changed, not in all of thousands of rows.
   */
  const expanded = $derived(node !== undefined && client.expandedNow(node));
  /** Whether folding shows now: not where a search or the state filter holds the row open. */
  const folds = $derived(node !== undefined && client.foldsNow(node));
  /**
   * Whether the row shows open, for the twisty and screen readers. A section's heading: a
   * filter that only shows what it leaves hides no window behind it, folded or not; a search
   * in the whole list hides its windows without a match while it is folded.
   */
  const shownOpen = $derived(
    node?.type === 'separator' && client.filter !== undefined
      ? !client.inContext || !node.collapsed
      : expanded,
  );
  const searchHit = $derived(client.inContext && client.filter?.hits.has(id) === true);
  const currentSearchHit = $derived(marks.currentHit);

  /**
   * A click selects, with Ctrl one more, with Shift a range. In single-click mode, a plain
   * click opens the entry as well.
   */
  function onMainClick(event: MouseEvent) {
    if (event.altKey && node?.type === 'window' && client.clickMode === 'single') {
      // Only the tabs that were open when the window was closed last.
      client.openLastOpen(id);
      return;
    }
    const toggle = event.ctrlKey || event.metaKey;
    const range = event.shiftKey;
    client.showFocus = false;
    client.select(id, { toggle, range });
    if (client.clickMode === 'single' && !toggle && !range) client.open(id);
  }

  /**
   * While Shift is held, a click goes past the row's contents to the row itself (see the
   * style below); it still selects.
   */
  function onRowClick(event: MouseEvent) {
    if (event.target === event.currentTarget) onMainClick(event);
  }

  function onMainDblclick(event: MouseEvent) {
    if (client.clickMode !== 'double' || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // The row under the first press: the list may have moved under the second one.
    const target = firstPress.row;
    if (target === undefined || !client.nodes.has(target)) return;
    if (event.altKey && client.nodes.get(target)?.type === 'window') client.openLastOpen(target);
    else client.open(target);
  }

  const deleteHint = $derived(
    isSection && sectionCount > 0
      ? t.treeItem.dissolveSectionHint
      : node?.type === 'group'
        ? t.treeItem.ungroupHint
        : (open
            ? keeps
              ? t.treeItem.closeAndDeleteHint(kind)
              : t.treeItem.closeHint(kind)
            : t.treeItem.deleteHint(kind)) +
          ((node?.type === 'tab' || node?.type === 'note') && node.children.length > 0
            ? t.treeItem.childrenMoveUpHint
            : ''),
  );

  const dateFormat = new Intl.DateTimeFormat(intlLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  /** "Zuletzt benutzt: …" for the tooltip, if the time is known. */
  function lastUsed(time: number | undefined): string {
    return time ? `${t.treeItem.lastUsed(dateFormat.format(time))}\n` : '';
  }

  /**
   * The tab's icon. First from the browser's own favicon store, which needs no network; if
   * that only knows a generic globe, the address the page gave; if that fails too (page
   * gone, offline, an address only another extension could load), the globe after all.
   */
  let faviconStep = $state(0);
  $effect.pre(() => {
    // A new page or icon address gets a fresh try.
    void (node?.type === 'tab' ? `${node.url} ${node.favIconUrl}` : undefined);
    faviconStep = 0;
  });
  const faviconCandidates = $derived.by(() => {
    if (node?.type !== 'tab') return [];
    const store = storedFavicon(node.url);
    const own = loadableFavicon(node.favIconUrl, offlineIcon(node)) ? node.favIconUrl : undefined;
    if (!store) return own ? [own] : [];
    return own ? [store, own, store] : [store];
  });
  const faviconSrc = $derived(faviconCandidates[faviconStep]);
  /** About the height of a row (1.6rem), to tell how tall an expanded window is. */
  const ROW_HEIGHT = 26;
  /** An expanded window taller than the page gets buttons to jump within it. */
  const tooTall = $derived(
    node?.type === 'window' &&
      !node.collapsed &&
      tabCount * ROW_HEIGHT > client.viewportHeight - 100,
  );

  /** All light or all dark icons get a backing on lists of their own tone. */
  let faviconToneOf = $state<IconTone | undefined>();
  const siteTones = new SvelteMap<string, IconTone | undefined>();

  function onFaviconLoad(event: Event) {
    if (!alive) return;
    void faviconTone(event.currentTarget as HTMLImageElement).then((tone) => {
      if (alive) faviconToneOf = tone;
    });
    if (faviconStep !== 0 || faviconCandidates.length < 2) return;
    const image = event.currentTarget as HTMLImageElement;
    void isGenericFavicon(image).then((generic) => {
      if (alive && generic && faviconStep === 0) faviconStep = 1;
    });
  }

  /** Whether the entry is a favourite of the quick list. */
  const favoriteOn = $derived(
    node !== undefined && 'favoriteAt' in node && node.favoriteAt !== undefined,
  );

  const clickHint = $derived(client.clickMode === 'double' ? t.treeItem.doubleClick : '');

  function onNameKeydown(event: KeyboardEvent) {
    // A key of the input method (Enter picks the candidate): the name is still being written.
    if (composing(event)) return;
    if (event.key === 'Enter') client.finishRename(true);
    else if (event.key === 'Escape') client.finishRename(false);
  }

  /** Notes have several lines: Enter adds one, Ctrl+Enter saves. */
  function onNoteKeydown(event: KeyboardEvent) {
    if (composing(event)) return;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) client.finishRename(true);
    else if (event.key === 'Escape') client.finishRename(false);
  }

  /** The note editor grows with its text. */
  function autoGrow(textarea: HTMLTextAreaElement) {
    const fit = () => {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight + 2}px`;
    };
    fit();
    textarea.addEventListener('input', fit);
    return () => textarea.removeEventListener('input', fit);
  }

  function toggleCollapsed() {
    // Where folding would show nothing, the twisty changes nothing either, as ← and → do.
    if (node && folds)
      client.send({ type: 'set-collapsed', nodeId: id, collapsed: !node.collapsed });
  }

  /** The row, for the spot left of it (the indent) and the check before it opens on rest. */
  let rowElement = $state<HTMLElement | undefined>();

  /**
   * Opens this collapsed entry after the pointer rested on it while dragging (an experiment
   * in Labs): only when it is not dragged itself, and only if the row is still under the
   * pointer when the wait is over (the list may have scrolled at the edge meanwhile).
   */
  function openOnRest(): (() => void) | undefined {
    if (!node || !folds || !opensOnRest(node, shownOpen) || marks.dragged || flat.dimmed) {
      return undefined;
    }
    return () => {
      const row = rowElement;
      if (!row?.isConnected || !client.dragging || marks.dragged || flat.dimmed) return;
      const { x, y } = client.drag.pointer();
      const rect = row.getBoundingClientRect();
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
      client.send({ type: 'set-collapsed', nodeId: id, collapsed: false });
    };
  }

  /** How far right a row without a chevron starts, in levels (0.95rem, see `.no-toggle`). */
  const NO_TOGGLE = 0.95 / 1.05;

  /** One level of indent in pixels (1.05rem), measured once. */
  let indent: number | undefined;
  function indentPx(): number {
    indent ??= 1.05 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    return indent;
  }

  // The view's drop target is read only by the row it is at; no mark while a drop goes elsewhere.
  const dropPosition = $derived(
    marks.dropTarget && client.dropLands ? client.dropTarget?.position : undefined,
  );

  /**
   * "After" an expanded entry with children means after all of them, so the mark goes
   * below the last row of its block (`flat.dropAfter` there) instead of below this row.
   */
  const dropAfterBlock = $derived(
    dropPosition === 'after' && node !== undefined && node.children.length > 0 && expanded,
  );

  /** Ctrl (⌥ on a Mac, as in the Finder) copies instead of moving. */
  const copyKey = (event: MouseEvent) => (isMac ? event.altKey : event.ctrlKey);
  /** Shift (also ⌘ on a Mac) moves a section heading without its windows. */
  const aloneKey = (event: MouseEvent) => event.shiftKey || (isMac && event.metaKey);

  function onDragStart(event: DragEvent) {
    if (!node || node.type === 'root') return;
    // Dragging a row outside the selection drags just that row, and selects it.
    if (!selected) client.select(id);
    client.dragIds = client.targetsFor(id);
    // Shift held when the drag starts counts, too (see onDragOver).
    client.dragAlone = aloneKey(event);
    const labs = client.drag.labs;
    if (labs.dropFold) {
      // The dragged rows fold away right after the start; the place is then found anew
      // from where the pointer is, by the next "dragover" (so it does not jump).
      client.drag.foldSoon(copyKey(event), () => {
        client.dropTarget = undefined;
        client.drag.hoverId = undefined;
      });
    }
    if (event.dataTransfer && labs.dropChip) {
      // A small chip at the pointer instead of the browser's picture of the row.
      const ids = client.dragIds;
      const icon =
        ids.length === 1
          ? (rowElement?.querySelector(
              'img.favicon, .favicon.placeholder, .window-icon svg, .note-icon svg',
            ) ?? null)
          : null;
      setDragChip(event.dataTransfer, chipText(client.nodes, ids, client.windowLabel), icon);
    }
    if (event.dataTransfer) {
      // Moving, or copying with Ctrl (⌥ on a Mac).
      event.dataTransfer.effectAllowed = 'copyMove';
      event.dataTransfer.setData(
        'text/plain',
        node.type === 'tab'
          ? node.url
          : node.type === 'note'
            ? node.text
            : node.type === 'separator'
              ? (node.text ?? '')
              : autoLabel,
      );
    }
  }

  function onDragEnd() {
    client.dragIds = [];
    client.dropTarget = undefined;
    client.queueTarget = undefined;
    client.drag.reset();
  }

  /**
   * Over the place of a queued tab with tabs that may wait there: they go into the queue, not to
   * another place in the tree. The preview of an experiment stays where it is, as a row that
   * goes would move this one away from under the pointer.
   */
  function aimQueue(event: DragEvent): boolean {
    const over =
      queueGrows && client.dragging && (event.target as Element).closest('[data-queue-place]');
    if (!over) {
      if (client.queueTarget === id) client.queueTarget = undefined;
      return false;
    }
    if (client.queueTarget !== id) client.queueTarget = id;
    if (!previewShown(client.drag.labs.dropPlaces)) client.dropTarget = undefined;
    client.drag.hover(id);
    client.drag.refuse(undefined);
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    return true;
  }

  /**
   * Where the dragged nodes would land: before or after the row, or into it (a window into
   * a window merges them). The pointer's place over the row decides; where the first
   * dragged node may not go (see `canMove`), the nearest place it may go counts instead.
   */
  function onDragOver(event: DragEvent) {
    // Links from outside: nothing of the tree is dragged, but addresses are.
    if (client.dragIds.length === 0) {
      if (!carriesLinks(event) || !aimLinks(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      return;
    }
    if (aimQueue(event)) return;
    // With Shift, a section heading moves without its windows; with Ctrl, a copy.
    const copying = copyKey(event);
    const alone = !copying && (client.dragAlone || aloneKey(event));
    if (client.dragging) {
      // A collapsed entry opens after the pointer rests on it (when that experiment is on).
      client.drag.hover(id, openOnRest());
    }
    const aimed = aim(event, alone);
    if (client.dragging) client.drag.refuse(aimed ? undefined : 'here');
    if (!aimed) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = copying ? 'copy' : 'move';
    }
  }

  /**
   * Sets the drop mark for the pointer over this row; for dragging and for moving without
   * dragging. Returns whether the entries may land there.
   */
  function aim(
    event: MouseEvent,
    alone: boolean,
    rect = (event.currentTarget as HTMLElement).getBoundingClientRect(),
  ): boolean {
    const draggedId = client.dragIds[0];
    if (!node) return false;
    if (draggedId === undefined) return false;
    // Inside a dragged entry nothing lands: the mark of the gap above it goes, too. The preview
    // of an experiment stays as an empty row, as rows moving up would take this one away from
    // under the pointer.
    if (client.dragIds.includes(id) || flat.dimmed) {
      if (client.dragging && !previewShown(client.drag.labs.dropPlaces)) {
        client.dropTarget = undefined;
      }
      return false;
    }
    const ratio = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    // The experiments for finding a place apply to a drag, not to moving with Ctrl+X.
    const rules = client.dragging ? client.drag.rules : NO_AIDS;
    const target =
      rules === NO_AIDS
        ? dropTargetFor(client.nodes, client.dragIds, id, ratio, { alone })
        : dropPlace(
            client.nodes,
            client.dragIds,
            {
              rowId: id,
              ratio,
              height: rect.height,
              // From where the row's chevron would be: a row without one starts at its icon.
              dx: (event.clientX - rect.left) / indentPx() + (collapsible ? 0 : NO_TOGGLE),
              indent: indentPx(),
              above: flat.above,
              below: flat.below,
            },
            rules,
            { alone, previous: client.dropTarget },
          );
    if (!target) {
      // A whole section's mark may sit on another row: it goes in any case.
      const dragged = client.nodes.get(draggedId);
      const section = dragged?.type === 'separator' && dragged.parentId === ROOT_ID && !alone;
      if (section || client.dropTarget?.id === id) client.dropTarget = undefined;
      return false;
    }
    const current = client.dropTarget;
    if (current?.id !== target.id || current.position !== target.position) {
      client.dropTarget = target;
    }
    return true;
  }

  /** Whether a drag from outside may carry addresses (its data is readable only on drop). */
  function carriesLinks(event: DragEvent): boolean {
    const types = event.dataTransfer?.types ?? [];
    return LINK_TYPES.some((type) => types.includes(type));
  }

  /** The drop mark for links from outside: only where a saved tab may go. */
  function aimLinks(event: DragEvent): boolean {
    if (!node) return false;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const target = linkDropTarget(client.nodes, id, (event.clientY - rect.top) / rect.height);
    if (!target) {
      if (client.dropTarget?.id === id) client.dropTarget = undefined;
      return false;
    }
    const current = client.dropTarget;
    if (current?.id !== target.id || current.position !== target.position) {
      client.dropTarget = target;
    }
    return true;
  }

  /** While moving without dragging: the mark follows the pointer. */
  function onMovePointer(event: PointerEvent) {
    if (client.moveIds.length === 0) return;
    if (!aim(event, event.shiftKey) && client.dropTarget?.id === id) client.dropTarget = undefined;
  }

  /** While moving without dragging, a click places the entries instead of acting. */
  function onClickWhileMoving(event: MouseEvent) {
    if (client.moveIds.length === 0) return;
    // The arrow still folds, to reach the inside of a window.
    if ((event.target as Element).closest('.toggle')) return;
    event.preventDefault();
    event.stopPropagation();
    if (client.dropTarget) client.finishMoving('mark');
  }

  /**
   * Whether the item itself (with the indent left of the row) takes a drag, as the row at
   * the same height: while an experiment for dragging is on. With the level at the end of a
   * block, the pointer moves left over the indent to go a level or more up; with the others
   * the indent is no spot of its own that takes nothing (which cleared the mark there, so
   * that the place changed with the pointer's horizontal place).
   */
  const itemTakesDrag = () => client.dragging && client.drag.active;

  function onDragLeave(event: DragEvent) {
    const related = event.relatedTarget as Element | null;
    const unit = itemTakesDrag()
      ? (event.currentTarget as HTMLElement).closest('li')
      : (event.currentTarget as HTMLElement);
    if (related && unit?.contains(related)) return;
    if (client.queueTarget === id) client.queueTarget = undefined;
    // Onto the copy of the dragged entries where they land (Labs): it holds the place, so
    // that the rows making room for it do not move the place away from under the pointer.
    if (related?.closest('[data-drop-ghost]')) {
      client.drag.leave(id);
      return;
    }
    // With an experiment on, the mark and the label go when the pointer leaves the rows for a
    // spot that takes nothing; between two rows the next row sets its own (keeping 2c's hold).
    const next = related?.closest(itemTakesDrag() ? 'li.flat' : '.row');
    const away = client.dragging && client.drag.active && !next;
    // Onto a row inside a dragged entry, the preview keeps its room (see `aim`).
    const keeps =
      previewShown(client.drag.labs.dropPlaces) &&
      related?.closest('li.flat')?.querySelector('.row.dragging') != null;
    if ((client.dropTarget?.id === id && !keeps) || away) client.dropTarget = undefined;
    if (away) client.drag.refuse(undefined);
    client.drag.leave(id);
  }

  /** Whether a drag event comes from the row (it has handlers of its own) or its item. */
  const fromRow = (event: DragEvent) => (event.target as Element | null)?.closest('.row') != null;

  /**
   * The pointer over the indent left of the row (or the gap above it), while an experiment
   * for dragging is on: as over the row at its nearest edge, the horizontal place from the
   * row's left edge (negative over the indent, which only the level at the end of a block
   * asks for).
   */
  function onItemDragOver(event: DragEvent) {
    if (fromRow(event) || !itemTakesDrag() || !rowElement) return;
    client.drag.hover(id, openOnRest());
    const copying = copyKey(event);
    const alone = !copying && (client.dragAlone || aloneKey(event));
    const aimed = aim(event, alone, rowElement.getBoundingClientRect());
    client.drag.refuse(aimed ? undefined : 'here');
    if (!aimed) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = copying ? 'copy' : 'move';
  }

  function onItemDragLeave(event: DragEvent) {
    if (fromRow(event) || !itemTakesDrag()) return;
    onDragLeave(event);
  }

  function onItemDrop(event: DragEvent) {
    if (fromRow(event) || !itemTakesDrag()) return;
    onDrop(event);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const nodeIds = client.dragIds;
    const place = queueAimed ? queuePlace : undefined;
    const queued = [...client.queueDragIds];
    // The drop mark may sit on another row than the pointer (a whole section).
    const target = client.dropTarget;
    const copying = copyKey(event);
    const alone = client.dragAlone || aloneKey(event);
    onDragEnd();
    if (place !== undefined) {
      client.send({ type: 'queue', nodeIds: queued, move: place });
      return;
    }
    if (nodeIds.length === 0 && target && event.dataTransfer) {
      // Links from outside become tabs at the mark, open ones in an open window; one step
      // for Undo.
      const data = event.dataTransfer;
      const items = droppedLinks({
        uriList: data.getData('text/uri-list') || undefined,
        mozUrl: data.getData('text/x-moz-url') || undefined,
        html: data.getData('text/html') || undefined,
        plain: data.getData('text/plain') || undefined,
      });
      if (items.length > 0) {
        client.send({
          type: 'paste',
          items,
          rowId: target.id,
          position: target.position,
          open: true,
        });
      } else client.showNotice(t.tree.dropNoLinks, { transient: true });
      return;
    }
    if (nodeIds.length > 0 && target) {
      if (copying) client.copyMany(nodeIds, target.id, target.position);
      else client.moveMany(nodeIds, target.id, target.position, { alone });
    }
  }

  /** Right-clicking a row outside the selection selects just that row, like a file manager. */
  function openContextMenu(event: MouseEvent) {
    // With Shift, the browser's own menu (as in TO), for example to inspect the page.
    if (event.shiftKey) return;
    event.preventDefault();
    if (!selected) client.select(id);
    // On the place of a queued tab, the menu opens with what "Queue ›" offers.
    const queue = (event.target as Element).closest('[data-queue-place]') !== null;
    client.contextMenu = {
      nodeId: id,
      x: event.clientX,
      y: event.clientY,
      ...(queue ? { choosing: 'queue' as const } : {}),
    };
  }

  function focusAndSelect(input: HTMLInputElement | HTMLTextAreaElement) {
    input.focus();
    input.select();
  }
</script>

{#snippet favoriteStar()}
  <!-- One star for both: it shows a favourite and switches the mark (also F). It sits
         inside the row's button, so it is no button itself; keyboards use F. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <span
    class="favorite"
    class:on={favoriteOn}
    title={favoriteOn ? t.quickList.unmarkFavorite : t.quickList.markFavorite}
    onclick={(event) => {
      event.stopPropagation();
      client.toggleFavorite([id]);
    }}
    ondblclick={(event) => event.stopPropagation()}
  >
    <Icon name={favoriteOn ? 'star-filled' : 'star'} />
  </span>
{/snippet}

{#if node && node.type !== 'root'}
  <li
    role="none"
    class="flat"
    class:last
    class:saved={!open && browserEntry}
    class:window-item={node.type === 'window'}
    class:open-window={open && node.type === 'window'}
    class:section-item={isSection}
    class:top-item={node.parentId === ROOT_ID && node.type !== 'window'}
    class:leaf={!collapsible || !expanded}
    class:no-toggle={!collapsible}
    data-window={flat.row.windowId}
    class:in-open-window={inOpenWindow}
    class:window-end={flat.row.windowEnd}
    class:ghost={ghost || closingAs !== undefined}
    class:in-block={flat.block !== undefined}
    class:folded={flat.folded}
    style:--indent="{(level - 1) * 1.05}rem"
    style:--end-shift={flat.endShift ? `${flat.endShift * 1.05}rem` : undefined}
    {@attach flat.measure}
    ondragover={onItemDragOver}
    ondragleave={onItemDragLeave}
    ondrop={onItemDrop}
  >
    {#if level > 1}
      <!-- The tree lines of the levels above, and the row's own with its connector. -->
      {#each flat.row.guides as on, column (column)}
        {#if on}<span class="guide" style:left="{0.9 + column * 1.05}rem"></span>{/if}
      {/each}
      <span class="guide own" class:end={last} style:left="{0.9 + (level - 2) * 1.05}rem"></span>
      <span class="connector" style:left="{0.9 + (level - 2) * 1.05}rem"></span>
    {/if}
    <!-- The click only covers Shift+click (see onRowClick); keys are handled for the whole tree in keyboard.ts. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      class="row"
      class:window={node.type === 'window'}
      class:note={node.type === 'note'}
      class:separator={node.type === 'separator'}
      class:section={isSection}
      class:menu-target={marks.menuTarget}
      class:selected
      class:split-top={splitFrame === 'top'}
      class:split-bottom={splitFrame === 'bottom'}
      class:hit={searchHit}
      class:current-hit={currentSearchHit}
      class:focused={marks.focused}
      class:dragging={marks.dragged || flat.dimmed}
      class:takes-queue={queueGrows}
      class:drop-before={dropPosition === 'before'}
      class:drop-after={(dropPosition === 'after' && !dropAfterBlock) || flat.dropAfter}
      class:drop-inside={dropPosition === 'inside'}
      class:greyed={flat.greyed}
      style:--section-color={(node.type === 'separator' || node.type === 'group') && node.color
        ? `var(--color-${node.color})`
        : undefined}
      style:--on-section={(node.type === 'separator' || node.type === 'group') && node.color
        ? `var(--on-color-${node.color})`
        : undefined}
      class:group={node.type === 'group'}
      class:colored={node.type === 'separator' && node.color !== undefined}
      draggable={!editing}
      ondragstart={onDragStart}
      ondragend={onDragEnd}
      ondragover={onDragOver}
      ondragleave={onDragLeave}
      ondrop={onDrop}
      onclick={onRowClick}
      onclickcapture={onClickWhileMoving}
      ondblclickcapture={(event) => client.moveIds.length > 0 && event.stopPropagation()}
      onpointermove={onMovePointer}
      oncontextmenu={openContextMenu}
      data-id={id}
      role="none"
      bind:this={rowElement}
    >
      {#if collapsible}
        <button
          tabindex="-1"
          type="button"
          class="toggle"
          class:collapsed={!shownOpen}
          aria-label={node.type === 'window'
            ? t.treeItem.toggleWindow(!shownOpen, node.name || autoLabel)
            : shownOpen
              ? t.treeItem.collapse
              : t.treeItem.expand}
          aria-expanded={shownOpen}
          aria-disabled={folds ? undefined : 'true'}
          title={folds ? undefined : t.treeItem.heldOpen}
          onclick={toggleCollapsed}
        >
          <Icon name="chevron" />
        </button>
      {:else}
        <span class="toggle-space"></span>
      {/if}

      {#if editing && node.type === 'note'}
        <textarea
          class="note-input"
          placeholder={t.treeItem.notePlaceholder}
          aria-label={t.treeItem.note}
          rows="1"
          bind:value={client.renameDraft}
          onkeydown={onNoteKeydown}
          onblur={() => client.finishRename(true)}
          {@attach focusAndSelect}
          {@attach autoGrow}></textarea>
      {:else if editing}
        <input
          class="name-input"
          placeholder={node.type === 'window'
            ? autoLabel
            : node.type === 'tab'
              ? t.treeItem.tabNotePlaceholder
              : node.type === 'group'
                ? t.treeItem.groupNamePlaceholder
                : isSection
                  ? t.treeItem.sectionNamePlaceholder
                  : t.treeItem.textPlaceholder}
          aria-label={node.type === 'window'
            ? t.treeItem.windowName
            : node.type === 'tab'
              ? t.treeItem.tabNote
              : node.type === 'group'
                ? t.treeItem.groupName
                : t.treeItem.separatorText}
          bind:value={client.renameDraft}
          onkeydown={onNameKeydown}
          onblur={() => client.finishRename(true)}
          {@attach focusAndSelect}
        />
      {:else}
        <div
          role="treeitem"
          class="main"
          class:double={client.clickMode === 'double'}
          title={node.type === 'tab'
            ? `${node.url}\n${lastUsed(node.lastAccessed)}${clickHint}${open ? t.treeItem.showTab : t.treeItem.openTab}`
            : node.type === 'note'
              ? `${clickHint}${t.treeItem.editNote}`
              : node.type === 'separator'
                ? `${clickHint}${isSection ? t.treeItem.renameSection : t.treeItem.changeText}`
                : node.type === 'group'
                  ? `${clickHint}${open ? t.treeItem.showFirstTabOfGroup : t.treeItem.openGroup}`
                  : node.type === 'window' && node.locked && !open
                    ? t.treeItem.lockedTitle
                    : `${clickHint}${
                        !open
                          ? t.treeItem.openWindow
                          : savedTabCount > 0 && client.partialWindow === 'open-all'
                            ? t.treeItem.openRemainingTabsAndFocus
                            : t.treeItem.bringWindowToFront
                      }`}
          tabindex={marks.tabStop ? 0 : -1}
          aria-level={level}
          aria-selected={selected}
          aria-expanded={collapsible ? shownOpen : undefined}
          aria-setsize={flat.row.setsize}
          aria-posinset={flat.row.posinset}
          onclick={onMainClick}
          ondblclick={onMainDblclick}
        >
          {#if node.type === 'window'}
            <span class="window-icon" class:named={node.name !== undefined}>
              <Icon name={node.name !== undefined ? 'window-named' : 'window'} />
            </span>
            {#if node.name}
              <span class="window-label">{node.name}</span>
            {:else}
              <span
                class="auto-label"
                class:icons={siteIcons.length > 0}
                title={client.windowLabel === 'active-tab' || firstNote !== undefined
                  ? autoLabel
                  : (sitesList(windowTabs) ?? autoLabel)}
              >
                {#if siteIcons.length > 0}
                  {#each siteIcons as site (site.host)}
                    <img
                      class="site-icon tone-{siteTones.get(site.src) ?? 'none'}"
                      src={site.src}
                      alt={site.host}
                      onload={(event) => onSiteIconLoad(event, site.src)}
                      onerror={() => generic.add(site.src)}
                    />
                  {/each}
                  {#if moreSites > 0}<span class="more-sites">+{moreSites}</span>{/if}
                {:else}
                  {autoLabel}
                {/if}
              </span>
            {/if}
            <span class="count">
              {#if savedTabCount > 0}
                {t.treeItem.openOfTotal(tabCount - savedTabCount, tabCount)}
              {:else}
                {t.common.tabs(tabCount)}
              {/if}
            </span>
            {#if ghost}
              <!-- The mark of a window opened from the archive. A click keeps it in the list;
                   it sits inside the row's tree item, so it is no button itself: keyboards
                   reach "Keep in the list" in the context menu, as for the star. -->
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <span
                class="ghost-mark"
                role="img"
                aria-label={`${t.treeItem.fromArchive}: ${t.treeItem.fromArchiveState}`}
                title={t.treeItem.fromArchiveTitle}
                onclick={(event) => {
                  event.stopPropagation();
                  client.keepFromArchive([id]);
                }}
                ondblclick={(event) => event.stopPropagation()}
              >
                <Icon name="ghost" /><span class="ghost-word">{t.treeItem.fromArchive}</span>
              </span>
            {:else if opensNext}
              <!-- Tab by tab: the window went with its last open tab and opens again with the
                   next in a moment. -->
              <NextOpeningMark text={t.treeItem.nextOpening} title={t.treeItem.nextOpeningTitle} />
            {:else if closingAs !== undefined}
              <!-- The mark of a window just closed: what becomes of it, until that is done. -->
              <span
                class="ghost-mark closing-mark"
                role="img"
                aria-label={t.treeItem.closing[closingAs]}
                title={t.treeItem.closingTitle[closingTitle ?? closingAs]}
              >
                {#if closingGhost}<Icon name="ghost" />{/if}
                <span class="ghost-word">{t.treeItem.closing[closingAs]}</span>
              </span>
            {/if}
            {#if isKeptUnnamed(node)}
              <KeptMark />
            {/if}
            {#if node.locked}
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.lockedTitle}
                title={t.treeItem.lockedTitle}
              >
                <Icon name="one-by-one" />
              </span>
            {/if}
            {#if node.openAtStart && node.archivedAt === undefined}
              {@const title = t.treeItem.openAtStartTitle}
              <span class="locked" role="img" aria-label={title} {title}>
                <Icon name="start" />
              </span>
            {/if}
            {#if node.nextOnClose}
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.nextOnCloseTitle(node.nextOnClose)}
                title={t.treeItem.nextOnCloseTitle(node.nextOnClose)}
              >
                <Icon name="next" />
              </span>
            {/if}
            {#if listBadge}
              <span class="list-badge">{listBadge}</span>
              {#if client.privacyOf(listOf(client.nodes, id))}
                <!-- A private list in the archive too. -->
                <span
                  class="locked"
                  role="img"
                  aria-label={client.privacyOf(listOf(client.nodes, id))}
                  title={client.privacyOf(listOf(client.nodes, id))}
                >
                  <Icon name="private" />
                </span>
              {/if}
            {/if}
            {#if elsewhere}
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.openElsewhere(elsewhere.join(', '))}
                title={t.treeItem.openElsewhere(elsewhere.join(', '))}
              >
                <Icon name="elsewhere" />
              </span>
            {/if}
            {@render favoriteStar()}
          {:else if node.type === 'group'}
            <span class="group-chip" class:unnamed={!node.title}>
              {node.title || t.treeItem.unnamedGroup}
            </span>
            <span class="count">{t.common.tabs(groupTabCount)}</span>
          {:else if node.type === 'note'}
            <span class="note-icon"><Icon name="note" /></span>
            <span class="note-text">{node.text}</span>
          {:else if node.type === 'separator'}
            <span class="line"></span>
            {#if node.text}
              <span class="separator-text">{node.text}</span>
              <span class="line"></span>
            {/if}
            {#if isSection && (node.collapsed || node.text)}
              <span class="count">{t.common.windows(sectionCount)}</span>
            {/if}
            {#if isSection && node.openAtStart}
              {@const title = t.treeItem.openAtStartSectionTitle}
              <span class="locked" role="img" aria-label={title} {title}>
                <Icon name="start" />
              </span>
            {/if}
            {#if isSection}
              {@render favoriteStar()}
            {/if}
          {:else}
            {#if faviconSrc}
              <img
                class="favicon tone-{faviconToneOf ?? 'none'}"
                src={faviconSrc}
                alt=""
                loading="lazy"
                decoding="async"
                onload={onFaviconLoad}
                onerror={() => faviconStep++}
              />
            {:else}
              <span class="favicon placeholder"></span>
            {/if}
            {#if node.note}
              <!-- The tab's own note, in the colour of notes. -->
              <span class="inline-note">{node.note}</span>
            {/if}
            <span class="title" class:active={open && node.active}>{node.title}</span>
            {#if opensAsNext}
              <!-- Tab by tab: the tab its window opens again with in a moment. -->
              <NextOpeningMark text={t.treeItem.nextTabSoon} title={t.treeItem.nextTabSoonTitle} />
            {:else if queuePlace !== undefined}
              <!-- Tab by tab: the saved tab that opens next, and the places in the queue. -->
              <ReadingMark
                place={queuePlace}
                text={queuePlace === 1 ? t.treeItem.opensNext : String(queuePlace)}
                title={queuePlace === 1
                  ? t.treeItem.opensNextTitle
                  : t.treeItem.queuePlaceTitle(queuePlace)}
                grows={queueGrows}
                aimed={queueAimed ? t.treeItem.queueAt(client.queueLands(queuePlace)) : undefined}
                aimedShort={queueAimed
                  ? t.treeItem.queueAtShort(client.queueLands(queuePlace))
                  : undefined}
              />
            {/if}
            {#if open && node.discarded}
              <!-- Unloaded: in the browser's tab strip, its page loads when it comes to the front. -->
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.unloadedTitle}
                title={t.treeItem.unloadedTitle}
              >
                <Icon name="unloaded" />
              </span>
            {/if}
            {#if showsContainerMark(node, isFirefox)}
              <!-- Firefox: in a container. Neutral, without its name or color. -->
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.containerTitle}
                title={t.treeItem.containerTitle}
              >
                <Icon name="container" />
              </span>
            {/if}
            {#if node.pinned}
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.pinnedTitle}
                title={t.treeItem.pinnedTitle}
              >
                <Icon name="pin" />
              </span>
            {/if}
            {#if client.opensWithWindow(id, flat.row.windowId)}
              <!-- Beside the pin, the tooltip says what the mark is for there. -->
              {@const title = node.pinned
                ? t.treeItem.opensWithWindowPinnedTitle
                : t.treeItem.opensWithWindowTitle}
              <span class="locked" role="img" aria-label={title} {title}>
                <Icon name="with-window" />
              </span>
            {/if}
            {#if open && (node.audible || node.muted)}
              <!-- Plays sound, or muted; a click switches. Inside the row's button
                   like the star, so no button itself; keyboards use the context menu. -->
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <span
                class="locked sound"
                class:muted={node.muted}
                title={node.muted ? t.treeItem.mutedTitle : t.treeItem.soundTitle}
                onclick={(event) => {
                  event.stopPropagation();
                  if (node.type === 'tab') {
                    client.send({ type: 'set-muted', nodeId: id, muted: !node.muted });
                  }
                }}
                ondblclick={(event) => event.stopPropagation()}
              >
                <Icon name={node.muted ? 'muted' : 'sound'} /><span class="sr-only">
                  {node.muted ? t.treeItem.mutedTitle : t.treeItem.soundTitle}
                </span>
              </span>
            {/if}
            {#if splitWith.length > 0 && splitFrame === undefined}
              <!-- Side by side in Chrome's split view. -->
              <span
                class="locked"
                role="img"
                aria-label={t.treeItem.splitWith(splitWith.join(', '))}
                title={t.treeItem.splitWith(splitWith.join(', '))}
              >
                <Icon name="split" />
              </span>
            {/if}
            <!-- Like at windows: shown on hover, always for a favourite. -->
            {@render favoriteStar()}
          {/if}
        </div>
      {/if}
      {#if flat.faint}
        <!-- Where the dragged entries could go, faintly (an experiment in Labs). -->
        {#if flat.faint.frame}
          <span class="faint-frame" style:opacity={flat.faint.opacity}></span>
        {/if}
        {#if flat.faint.lineAbove}
          <span class="faint-line top" style:opacity={flat.faint.opacity}></span>
        {/if}
        {#if flat.faint.lineBelow}
          <span class="faint-line bottom" style:opacity={flat.faint.opacity}></span>
        {/if}
      {/if}
      {#if splitFrame === 'top'}
        <!-- On the line between the two rows of a split view, at the left, away from the
             buttons; dragging it (like either row) moves both tabs. -->
        <span class="split-mark" title={t.treeItem.splitMark(splitWith.join(', '))}>
          <Icon name="split" />
        </span>
      {/if}

      <!-- Always in this order, so that each button is in the same place on every row. -->
      <span class="actions">
        {#if !browserEntry || node.type === 'group'}
          <button
            tabindex="-1"
            type="button"
            class="action"
            title={node.type === 'note'
              ? t.treeItem.editNote
              : node.type === 'group'
                ? t.treeItem.nameGroup
                : t.treeItem.changeText}
            aria-label={node.type === 'note'
              ? t.treeItem.editNote
              : node.type === 'group'
                ? t.treeItem.nameGroup
                : t.treeItem.changeText}
            onclick={() => client.startRename(id)}
          >
            <Icon name="rename" />
          </button>
        {:else if node.type === 'window'}
          {#if tooTall}
            <!-- Only for windows that do not fit into the page. -->
            {#if open}
              <button
                tabindex="-1"
                type="button"
                class="action"
                title={t.tree.toActiveTab}
                aria-label={t.tree.toActiveTab}
                onclick={() => client.jumpInWindow('active', id)}
              >
                <Icon name="to-active" />
              </button>
            {/if}
            <button
              tabindex="-1"
              type="button"
              class="action"
              title={t.tree.toLastTab(lastTabKeys())}
              aria-label={t.tree.toLastTab(lastTabKeys())}
              onclick={() => client.jumpInWindow('last', id)}
            >
              <Icon name="to-last" />
            </button>
          {/if}
          <button
            tabindex="-1"
            type="button"
            class="action"
            title={t.treeItem.nameWindow}
            aria-label={t.treeItem.nameWindow}
            onclick={() => client.startRename(id)}
          >
            <Icon name="rename" />
          </button>
        {/if}
        {#if node.type === 'window' && node.archivedAt !== undefined}
          <!-- Where an open window has "Close and keep": an archived one is closed. -->
          <button
            tabindex="-1"
            type="button"
            class="action"
            title={t.contextMenu.takeFromArchive}
            aria-label={t.contextMenu.takeFromArchive}
            onclick={() => client.takeFromArchive([id])}
          >
            <Icon name="from-archive" />
          </button>
        {/if}
        {#if keeps}
          <button
            tabindex="-1"
            type="button"
            class="action"
            title={t.treeItem.closeKeepSaved(kind)}
            aria-label={t.treeItem.closeKeepSaved(kind)}
            onclick={() => client.send({ type: 'save-close', nodeId: id })}
          >
            <Icon name="close" />
          </button>
        {/if}
        <button
          tabindex="-1"
          type="button"
          class="action danger"
          title={deleteHint}
          aria-label={deleteHint}
          onclick={(event) =>
            client.send({ type: 'delete', nodeId: id, withChildren: event.shiftKey })}
        >
          <Icon name="delete" />
        </button>
      </span>
    </div>
    {#if flat.block}
      <!-- The block the entries would land in (an experiment in Labs): behind the rows. -->
      {@const shown = client.drag.labs.dropBlock}
      {#if shown === 'tint' || shown === 'barTint'}
        <span class="block-tint" class:light={shown === 'barTint'}></span>
      {/if}
      {#if shown === 'bar' || shown === 'barTint'}
        <span
          class="block-bar"
          class:first={flat.block.first}
          class:last={flat.block.last}
          style:left="calc({(flat.block.level - 1) * 1.05}rem + 0.5rem - 5px)"
        ></span>
      {/if}
    {/if}
    {#if dropPosition === 'before' || (dropPosition === 'after' && !dropAfterBlock) || flat.dropAfter}
      <!-- The mark as a line of its own, shown only where an experiment asks for it: beside
           the row, not in it, so that it is not dimmed with a dragged row. -->
      <span class="drop-line" class:top={dropPosition === 'before'}></span>
    {/if}
  </li>
{/if}

<style>
  li {
    /* Anchors the open marks below. */
    position: relative;
    list-style: none;
  }

  /* Open windows: their chevrons in the accent colour (their tabs': see in-open-window). */
  .open-window .toggle {
    color: var(--accent);
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 1.6rem;
    border-radius: 4px;
  }

  /* A search in the whole list marks its matches; Next/Previous the current one. */
  /* The two tabs of a split view as one unit, drawn over the rows without moving them. */
  .row.split-top::after,
  .row.split-bottom::after {
    content: '';
    position: absolute;
    inset: 0;
    pointer-events: none;
    border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
  }

  .split-mark {
    position: absolute;
    top: 100%;
    /* Just left of the frame, over the tree lines: the row itself has no room there, its
       icon starts at the edge. */
    right: calc(100% - 0.1rem);
    z-index: 1;
    display: inline-flex;
    padding: 0 0.1rem;
    transform: translateY(-50%);
    background: var(--bg);
    color: color-mix(in srgb, var(--accent) 70%, var(--text));
    line-height: 1;
    cursor: grab;
  }

  .row.split-top::after {
    border-bottom: none;
    border-radius: 6px 6px 0 0;
  }

  .row.split-bottom::after {
    border-top: 1px dashed color-mix(in srgb, var(--accent) 30%, transparent);
    border-radius: 0 0 6px 6px;
  }

  .row.hit {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }

  .row.current-hit {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .row:hover,
  .row.menu-target {
    background: var(--row-hover);
  }

  .row.selected {
    background: var(--selected-bg);
  }

  .row.focused {
    outline: 1px solid var(--focus-ring);
    outline-offset: -1px;
  }

  .main:focus-visible {
    outline: none;
  }

  /* What is dragged or moved: the row and everything below it (see `flat.dimmed`). */
  .row.dragging:not(.takes-queue) {
    opacity: 0.5;
  }

  /* All but the place in the queue that takes the drop. As a filter, so that what has an
     opacity of its own (the icon, the star that shows on hover) keeps it beside this one. */
  .row.dragging.takes-queue > :not(.main),
  .row.dragging.takes-queue > .main > :not([data-queue-place]) {
    filter: opacity(0.5);
  }

  /* The drop mark; 2 px unless an experiment in Labs makes it wider (`--drop-width`). */
  .row.drop-before {
    box-shadow: inset 0 var(--drop-width, 2px) 0 var(--drop);
  }

  .row.drop-after {
    box-shadow: inset 0 calc(-1 * var(--drop-width, 2px)) 0 var(--drop);
  }

  .row.drop-inside {
    outline: var(--drop-width, 2px) solid var(--drop);
    outline-offset: calc(-1 * var(--drop-width, 2px));
  }

  /*
   * Experiments in Labs for dragging (the classes on the tree's `main`, see App.svelte).
   * With the gap as one place or the level at the end of a block (`drop-lines`), the line of before and after is an element of its own with a dot at its
   * start, centred on the border between the rows. It starts at the level the entries land
   * on: the dot sits at the start of the icons of that level, on the end of their tree
   * line's connector, so that it reads as "beside these", not "inside this one".
   */
  .drop-line {
    display: none;
  }

  :global(main.drop-lines) .row.drop-before,
  :global(main.drop-lines) .row.drop-after {
    box-shadow: none;
  }

  :global(main.drop-lines) .drop-line {
    position: absolute;
    right: 0.5rem;
    bottom: calc(var(--pad-bottom) - var(--drop-width, 2px) / 2);
    /* The item's indent, then the icon after the chevron's room (see `.toggle`). */
    left: calc(0.5rem + var(--indent) + 0.95rem - 2px + var(--end-shift, 0rem));
    z-index: 2;
    display: block;
    height: var(--drop-width, 2px);
    border-radius: 2px;
    background: var(--drop);
    pointer-events: none;
  }

  :global(main.drop-lines) .drop-line.top {
    top: calc(var(--pad-top) - var(--drop-width, 2px) / 2);
    bottom: auto;
  }

  :global(main.drop-lines) .drop-line::before {
    content: '';
    position: absolute;
    top: 50%;
    left: -4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--drop);
    transform: translateY(-50%);
  }

  /* With the preview at the landing spot, the copy shows the place: no line. */
  :global(main.drop-preview) .row.drop-before,
  :global(main.drop-preview) .row.drop-after {
    box-shadow: none;
  }

  :global(main.drop-preview) .drop-line {
    display: none;
  }

  /*
   * The block the entries would land in (experiment 8), shown softly: lightly tinted behind
   * the text, which keeps its contrast (`--drop-block`, see contrast.test.ts), and/or a bar
   * at the block's indent along its rows. Below the gap above a window's row.
   */
  li.flat.in-block {
    isolation: isolate;
  }

  .block-tint,
  .block-bar {
    position: absolute;
    pointer-events: none;
    animation: block-in var(--motion) ease-out;
  }

  .block-tint {
    inset: var(--pad-top) 0 0;
    z-index: -1;
    background: var(--drop-block);
  }

  .block-tint.light {
    background: var(--drop-block-light);
  }

  .block-bar {
    top: 0;
    bottom: 0;
    z-index: 2;
    width: 3px;
    background: var(--drop);
  }

  .block-bar.first {
    top: calc(var(--pad-top) + 3px);
    border-start-start-radius: 2px;
    border-start-end-radius: 2px;
  }

  .block-bar.last {
    bottom: 3px;
    border-end-start-radius: 2px;
    border-end-end-radius: 2px;
  }

  @keyframes block-in {
    from {
      opacity: 0;
    }
  }

  /* Forced colors drop backgrounds and shadows: the same places, drawn in the system's colors.
     Selected rows are in app.css, with those of the other lists. */
  @media (forced-colors: active) {
    .row.hit:not(.current-hit, .focused) {
      outline: 1px dashed Highlight;
      outline-offset: -1px;
    }

    .row.menu-target {
      outline: 2px dashed Highlight;
      outline-offset: -2px;
    }

    .row.drop-before::before,
    .row.drop-after::before {
      forced-color-adjust: none;
      position: absolute;
      right: 0;
      left: 0;
      z-index: 2;
      height: var(--drop-width, 2px);
      background: CanvasText;
      content: '';
      pointer-events: none;
    }

    .row.drop-before::before {
      top: 0;
    }

    .row.drop-after::before {
      bottom: 0;
    }

    :global(main:is(.drop-lines, .drop-preview)) .row:is(.drop-before, .drop-after)::before {
      content: none;
    }

    :global(main.drop-lines) .drop-line,
    :global(main.drop-lines) .drop-line::before,
    .block-bar {
      forced-color-adjust: none;
      background: CanvasText;
    }

    .block-tint {
      border-inline-start: 3px solid CanvasText;
    }
  }

  /*
   * Dragged and folded away (experiment 10): no height, nothing to see or hit, but still in
   * the page, as the browser ends the drag on this row.
   */
  li.flat.folded {
    --pad-top: 0rem;
    --pad-bottom: 0rem;
    height: 0;
    overflow: hidden;
    pointer-events: none;
  }

  /* The places a row offers, faintly, around the pointer: dashed, in a pale accent. */
  .faint-frame,
  .faint-line {
    position: absolute;
    left: 1.15rem;
    right: 0.25rem;
    z-index: 1;
    pointer-events: none;
  }

  .faint-frame {
    top: 4px;
    bottom: 4px;
    border: 1.5px dashed var(--drop-faint);
    border-radius: 5px;
  }

  .faint-line {
    left: 1.4rem;
    height: 0;
    border-top: 1.5px dashed var(--drop-faint);
  }

  .faint-line.top {
    top: -0.75px;
  }

  .faint-line.bottom {
    bottom: -0.75px;
  }

  /* Nothing dragged may land here (an experiment in Labs). */
  .row.greyed {
    opacity: 0.38;
    filter: grayscale(1);
  }

  /*
   * The tree is a virtual list: each row is an item of its own in one flat list, indented by
   * its level, reaching to both edges of the list, so that the tint of an open window spans
   * the full width. Gaps above windows, notes and sections are padding, not margin, so that
   * a row's measured height is all the room it takes.
   */
  li.flat {
    --pad-top: 0rem;
    --pad-bottom: 0rem;
    margin: 0 -0.5rem;
    padding: var(--pad-top) 0.5rem var(--pad-bottom) calc(0.5rem + var(--indent));
  }

  li.flat.window-item,
  li.flat.top-item {
    --pad-top: 0.4rem;
  }

  li.flat.section-item {
    --pad-top: 0.8rem;
  }

  /* The gap below a window's block. */
  li.flat.window-end {
    --pad-bottom: 0.1rem;
  }

  li.flat.open-window {
    background: linear-gradient(transparent 0.3rem, var(--open-bg) 0.3rem);
  }

  li.flat.in-open-window {
    background: var(--open-bg);
  }

  /*
   * A window opened from the archive: a dashed frame around its block, like the outline of
   * something not quite there. Drawn over the rows, so that nothing moves.
   */
  li.flat.ghost::before {
    position: absolute;
    inset: 0 0.15rem;
    border-inline: 1.5px dashed var(--ghost-line);
    content: '';
    pointer-events: none;
  }

  li.flat.ghost.window-item::before {
    top: 0.3rem;
    border-top: 1.5px dashed var(--ghost-line);
    border-start-start-radius: 6px;
    border-start-end-radius: 6px;
  }

  li.flat.ghost.window-end::before {
    border-bottom: 1.5px dashed var(--ghost-line);
    border-end-start-radius: 6px;
    border-end-end-radius: 6px;
  }

  .ghost-mark {
    display: inline-flex;
    flex: none;
    gap: 0.2rem;
    align-items: center;
    padding: 0 0.35rem;
    border: 1px dashed var(--ghost-line);
    border-radius: 999px;
    color: var(--text-muted);
    font-size: 0.75rem;
    line-height: 1.35;
    white-space: nowrap;
    cursor: pointer;
  }

  .closing-mark {
    cursor: default;
  }

  /*
   * The click on the mark changes something: its target is at least 24 px high (as small
   * targets should be), more than the small mark it covers, without making the row higher.
   */
  .ghost-mark:not(.closing-mark) {
    position: relative;
  }

  .ghost-mark:not(.closing-mark)::after {
    content: '';
    position: absolute;
    inset-inline: 0;
    top: 50%;
    height: max(24px, 100%);
    translate: 0 -50%;
  }

  .ghost-mark:not(.closing-mark):hover {
    border-color: var(--accent);
    color: var(--accent-text);
  }

  li.flat.in-open-window .toggle {
    color: var(--accent);
  }

  /*
   * Tree lines: each row draws the vertical lines of the levels above it and a connector to
   * itself; the last child's line stops at the middle of its row. A level is 1.05rem: the
   * line runs below the middle of the parent's chevron (0.4rem), and a child's chevron sits
   * below the parent's icon (the chevron 1.1rem wide at -0.15rem, the icon right after it).
   */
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

  .guide.own.end {
    bottom: auto;
    height: 0.8rem;
  }

  .connector {
    top: 0.8rem;
    width: 0.45rem;
    border-top: 1px dotted var(--tree-line);
  }

  li.leaf > .connector {
    width: 1.25rem;
  }

  li.in-open-window > .guide,
  li.in-open-window > .connector {
    border-color: var(--accent);
  }

  button {
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .toggle,
  .toggle-space {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.1rem;
    height: 1.1rem;
    margin-left: -0.15rem;
    padding: 0;
    color: var(--text-muted);
  }

  /*
   * Small to look at, 24 × 24 px to hit: the area around the symbol counts too,
   * without moving the tree.
   */
  .toggle,
  .favorite {
    position: relative;
  }

  .toggle::after,
  .favorite::after {
    position: absolute;
    inset: -0.2rem;
    content: '';
  }

  .toggle :global(svg) {
    transform: rotate(90deg);
    transition: transform var(--motion);
  }

  .toggle.collapsed :global(svg) {
    transform: none;
  }

  /* Held open by a search or the state filter: shown as it is, not clickable. */
  .toggle[aria-disabled='true'] {
    cursor: default;
  }

  .locked {
    display: grid;
    flex: none;
    place-items: center;
    color: var(--text-muted);
  }

  /* Playing stands out; muted steps back, as many tabs may be muted at once. */
  .sound {
    color: var(--accent);
    cursor: pointer;
  }

  .sound.muted {
    color: var(--text-muted);
    opacity: 0.65;
  }

  .sound:hover {
    color: var(--text);
    opacity: 1;
  }

  /* A favourite shows its star; other windows show an outline only under the mouse. */
  .favorite {
    display: grid;
    flex: none;
    place-items: center;
    padding: 0.1rem;
    border-radius: 4px;
    color: var(--text-muted);
    cursor: pointer;
    visibility: hidden;
  }

  .favorite.on {
    color: var(--favorite);
    visibility: visible;
  }

  .row:hover .favorite,
  .row:focus-within .favorite {
    visibility: visible;
  }

  .favorite:hover {
    background: var(--action-hover);
  }

  .name-input {
    flex: 1;
    min-width: 0;
    margin: 0.1rem 0.4rem;
    padding: 0.05rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  /*
   * Window labels are framed alike, so that every window looks like one: named ones
   * in the colour of named windows, unnamed ones (italic) in grey; saved ones dashed.
   */
  .auto-label {
    overflow: hidden;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    outline: 1px solid var(--border);
    outline-offset: -1px;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-style: italic;
  }

  .auto-label.icons {
    display: inline-flex;
    flex: none;
    gap: 0.25rem;
    align-items: center;
    padding: 0.15rem 0.5rem;
  }

  .site-icon {
    width: 16px;
    height: 16px;
  }

  /*
   * An all-light icon on a light list (or all-dark on a dark one) would vanish. It
   * sits on a small rounded cushion instead, the logo itself untouched, as brand rules ask
   * for. light-dark() follows color-scheme.
   */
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

  .more-sites {
    color: var(--text-muted);
    font-size: 0.85em;
    font-style: normal;
  }

  .saved > .row .auto-label {
    outline-style: dashed;
  }

  .main {
    display: flex;
    flex: 1;
    cursor: pointer;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    min-height: 1.6rem;
    padding: 0 0.4rem 0 0;
    text-align: left;
  }

  /*
   * Chrome starts no drag when Shift is held over an element inside the dragged row, so
   * while Shift is held, the row's main part lets the pointer through to the row.
   */
  :global(main.shift-held) .main {
    pointer-events: none;
  }

  /* A double click opens; the hand would promise that a single click does. */
  .main.double {
    cursor: default;
  }

  .actions {
    display: none;
    flex: none;
    gap: 2px;
    padding-right: 0.2rem;
  }

  .row:hover .actions,
  .row:focus-within .actions {
    display: flex;
  }

  /* At least 24 × 24 px. */
  .action {
    display: grid;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 4px;
    color: var(--text-muted);
  }

  /* Deleting stands a little apart from the others. */
  .action.danger {
    margin-left: 0.4rem;
  }

  .action:hover {
    background: var(--action-hover);
    color: var(--text);
  }

  .action.danger:hover {
    color: var(--danger);
  }

  .active {
    font-weight: 600;
  }

  /* A long name is cut short rather than pushing the tab count onto a second line. */
  .window-label {
    overflow: hidden;
    padding: 0.05rem 0.5rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    border-radius: 999px;
    outline: 1.5px solid var(--named-window);
    outline-offset: -1.5px;
    font-weight: 600;
  }

  .count {
    flex: none;
    color: var(--text-muted);
    font-size: 0.85em;
    white-space: nowrap;
  }

  /*
   * Rows without a chevron start at their icon, so that hover and selection do not
   * light up an empty space; the icon stays where it was.
   */
  li.no-toggle > .row {
    margin-left: 0.95rem;
  }

  li.no-toggle > .row > .toggle-space {
    display: none;
  }

  .favicon {
    flex: none;
    width: 16px;
    height: 16px;
  }

  .placeholder {
    border-radius: 3px;
    background: var(--border);
  }

  .title {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .inline-note {
    flex: none;
    max-width: 50%;
    overflow: hidden;
    padding: 0 0.4rem;
    border: 1px solid var(--note);
    border-radius: 4px;
    color: var(--note);
    font-size: 0.9em;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .window-icon {
    display: grid;
    flex: none;
    place-items: center;
    color: var(--text-muted);
  }

  /* Named windows stand out: their icon has a filled title bar in the accent colour. */
  .window-icon.named {
    color: var(--named-window);
  }

  .saved > .row .window-icon.named {
    opacity: 0.7;
  }

  .saved > .row .main {
    color: var(--text-saved);
  }

  /* Tab groups: a chip in the group's colour, as in Chrome. */
  .group-chip {
    overflow: hidden;
    padding: 0.05rem 0.5rem;
    border-radius: 4px;
    background: var(--section-color);
    /* Readable on every colour. */
    color: var(--on-section, var(--bg));
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .group-chip.unnamed {
    font-style: italic;
    font-weight: 400;
  }

  /* Saved: the colour as a frame, the text in the colour of saved entries. */
  .saved > .row .group-chip {
    background: none;
    outline: 2px solid var(--section-color);
    outline-offset: -2px;
    color: var(--text-saved);
  }

  /* Notes: their own colour, several lines. */
  .note .main {
    align-items: flex-start;
    padding-top: 0.2rem;
    padding-bottom: 0.2rem;
    color: var(--note);
  }

  .note-icon {
    display: grid;
    flex: none;
    place-items: center;
    height: 1.2rem;
  }

  .note-text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .note-input {
    flex: 1;
    min-width: 0;
    margin: 0.1rem 0.4rem;
    padding: 0.15rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    resize: none;
  }

  /* Separators: a line, with the text in the middle. */
  .separator {
    --section-color: var(--tree-line);
  }

  .separator .main {
    gap: 0.5rem;
    color: var(--text-muted);
  }

  .line {
    flex: 1;
    min-width: 1rem;
    border-top: 1px solid var(--section-color);
  }

  .separator-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* A section heads the windows below it: bolder, in its colour. */
  .section .main {
    color: var(--text);
  }

  .section .line {
    border-top-width: 2px;
  }

  .section .separator-text {
    font-weight: 600;
    color: var(--text);
  }

  /* The name in the text colour, the line in the section's colour. */
  .section.colored .separator-text {
    color: var(--text);
  }

  .separator:not(.section) .line:first-child {
    max-width: 1.5rem;
  }

  .section .line:first-child {
    max-width: 0.75rem;
  }

  .saved > .row .favicon {
    filter: grayscale(1);
    opacity: 0.6;
  }

  .saved > .row .window-label {
    outline-style: dashed;
  }

  /* The list of an archived window: a quiet tag, not a note. */
  .list-badge {
    flex: none;
    padding: 0 0.35rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--text-muted);
    font-size: 0.8em;
    white-space: nowrap;
  }
</style>
