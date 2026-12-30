<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { menuKeys } from '@/lib/ui/menu-keys';
  import { composing } from '@/lib/ui/composing';
  import { onControl } from '@/lib/ui/controls';
  import { isGenericFavicon, loadableFavicon, storedFavicon } from '@/lib/favicon';
  import { SvelteSet } from 'svelte/reactivity';
  import { listOf } from '@/lib/tree/lists';
  import { t } from '@/lib/i18n';
  import { quickSortSetting } from '@/lib/settings';
  import {
    quickList,
    quickOrder,
    type QuickEntry,
    type QuickSection,
    type QuickSectionKey,
    type QuickSort,
    QUICK_SORT_BYS,
  } from '@/lib/tree/quick-list';
  import type { TabNode } from '@/lib/tree/types';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * The quick list: the favourites, the open windows and the closed named ones, to go
   * to one with a click or a few keys. Shown over the tree in the tree window and as the
   * toolbar popup.
   *
   * With `revealOnClick` (the tree window in double-click mode) a click shows the window in
   * the tree right away, and a double click goes to it as well; otherwise a click goes to it.
   *
   * With `onPick` it lists the targets of a link or page (`quickList` with `targets`) and a
   * click or Enter picks one ("Find a target …" of the browser's menu and of "Move ›" in the
   * tree); `pickHint` says so in each entry's tooltip. With `sections` it shows those until
   * something is searched for (the popup's targets), and is not sorted.
   */
  let {
    client,
    currentWindowId,
    popup = false,
    revealOnClick = false,
    onClose,
    onReveal,
    onPick,
    pickHint = t.linkMenu.pickHint,
    leaveOut,
    sections,
    focusSearch = true,
  }: {
    client: TreeClient;
    /** The browser window the user came from, marked in the list. */
    currentWindowId?: number;
    popup?: boolean;
    revealOnClick?: boolean;
    onClose: () => void;
    /** Shows a window in the tree instead of going to it. */
    onReveal: (id: string) => void;
    /** Picks a target instead of going to it. */
    onPick?: (entry: QuickEntry) => void;
    pickHint?: string;
    /** With `onPick`: windows not offered as targets (the one the moving entries are in). */
    leaveOut?: ReadonlySet<string>;
    /** With `onPick`: the targets shown before anything is searched for. */
    sections?: readonly QuickSection[];
    /** Whether the search field takes the focus when the list appears. */
    focusSearch?: boolean;
  } = $props();

  let query = $state('');
  let index = $state(0);
  /**
   * Set once a window was chosen: the list goes, but still catches the second click of a
   * double click, which then neither reaches the tree below nor chooses again.
   */
  let done = $state(false);
  /** The wait before closing after a choice; it ends with the list. */
  let closing: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(closing));
  /**
   * Whether it is gone at once rather than fading out. It goes at once when another window
   * comes to the front: the browser stops drawing this one, and a fade would still be
   * running when it is shown again.
   */
  let gone = $state(false);
  /** The window a click showed in the tree; a second click right after goes to it. */
  let revealed: QuickEntry | undefined;
  let listElement = $state<HTMLElement>();

  /** How the list is sorted; remembered in the settings. */
  let sort = $state<QuickSort>(quickSortSetting.fallback);
  let sortMenuOpen = $state(false);
  void quickSortSetting.getValue().then((value) => (sort = value));
  // Taken back when the list closes: it is mounted anew each time it opens.
  $effect(() => quickSortSetting.watch((value) => (sort = value)));

  function changeSort(change: Partial<QuickSort>) {
    sort = { ...sort, ...change };
    void quickSortSetting.setValue($state.snapshot(sort));
  }

  const headings: Record<QuickSectionKey, string | undefined> = $derived({
    recent: t.quickList.usedLast,
    favorites: t.quickList.favorites,
    locked: t.quickList.oneByOneOnly,
    open: sections ? t.linkMenu.openWindows : t.quickList.openWindows,
    // As targets, every saved window, named or not.
    named: onPick ? t.linkMenu.savedWindows : t.quickList.named,
    all: undefined,
  });

  const list = $derived(
    sections?.length && query.trim() === ''
      ? { sections: [...sections] }
      : quickList(client.nodes, {
          query,
          currentWindowId,
          sort,
          labelMode: client.windowLabel,
          targets: Boolean(onPick),
          ...(leaveOut ? { leaveOut } : {}),
          unnamedGroup: t.treeItem.unnamedGroup,
        }),
  );
  const order = $derived(quickOrder(list));
  /** One entry can stand in several sections: told apart by its key there. */
  const keyOf = (entry: QuickEntry) => entry.key ?? entry.id;

  $effect(() => {
    // A new search starts at the top.
    void query;
    index = 0;
  });

  $effect(() => {
    const entry = order[index];
    if (!entry || !listElement) return;
    listElement
      .querySelector(`#${CSS.escape(`quick-${keyOf(entry)}`)}`)
      ?.scrollIntoView({ block: 'nearest' });
  });

  function finish() {
    done = true;
    // A double click's second click lands here, not on the tree below.
    clearTimeout(closing);
    closing = setTimeout(onClose, 500);
  }

  function onEntryClick(entry: QuickEntry) {
    if (done) return;
    if (!revealOnClick) {
      choose(entry);
      return;
    }
    reveal(entry);
    revealed = entry;
  }

  /** The second click of a double click, after the first showed the window in the tree. */
  function onCatcherClick(event: MouseEvent) {
    if (!done || !revealed || event.detail < 2) return;
    if (revealed.kind === 'section') return;
    client.open(revealed.id);
    revealed = undefined;
    gone = true;
  }

  function choose(entry: QuickEntry) {
    if (done) return;
    if (onPick) {
      onPick(entry);
      return;
    }
    // A section is a place in the tree, not something to open.
    if (entry.kind === 'section') {
      reveal(entry);
      return;
    }
    // As in the tree: a partly open window opens its saved tabs too, if so set.
    client.open(entry.id);
    // Back in the tree, the active tab of that window is the current row. Not from the
    // popup: there showing it would bring the tree window to the front.
    if (entry.open && !popup) onReveal(entry.id);
    gone = true;
    finish();
  }

  function reveal(entry: QuickEntry) {
    // Picking a target shows nothing in the tree.
    if (done || onPick) return;
    onReveal(entry.id);
    finish();
  }

  function toggleFavorite(entry: QuickEntry) {
    client.send({ type: 'set-favorite', nodeIds: [entry.id], favorite: !entry.favorite });
  }

  function onKeydown(event: KeyboardEvent) {
    // A key of the input method (the search is being typed): not a choice.
    if (done || composing(event)) return;
    // On the sort button, in its menu or on the close button, only Escape is the list's. The
    // star of an entry takes the focus with a click only: the keys go on in the list.
    const target = event.target as Element;
    if (event.key !== 'Escape' && onControl(target) && !listElement?.contains(target)) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (order.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      index = (index + step + order.length) % order.length;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // Still held from the press that opened the list: not a choice.
      if (event.repeat) return;
      const entry = order[index];
      if (!entry) return;
      if (event.shiftKey) reveal(entry);
      else choose(entry);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (sortMenuOpen) sortMenuOpen = false;
      else if (query) query = '';
      else onClose();
    }
  }

  /** Icons the browser's store only had as its globe: the page's own one instead. */
  const generic = new SvelteSet<string>();
  function faviconOf(tab: TabNode): string | undefined {
    const store = storedFavicon(tab.url, 16);
    const offline = !client.iconFromSite(listOf(client.nodes, tab.id), tab.chromeTabId !== null);
    const own = loadableFavicon(tab.favIconUrl, offline) ? tab.favIconUrl : undefined;
    return store && !generic.has(store) ? store : own;
  }
  function onIconLoad(event: Event, tab: TabNode) {
    const image = event.currentTarget as HTMLImageElement;
    const store = storedFavicon(tab.url, 16);
    if (store && image.src === store && tab.favIconUrl) {
      void isGenericFavicon(image, 16).then((globe) => globe && generic.add(store));
    }
  }

  /** What a click (in double-click mode a double-click) on an entry does. */
  function clickLine(entry: QuickEntry, double: boolean): string {
    const q = t.quickList;
    if (entry.opens !== undefined) return q.opensOneByOne(entry.opens, double);
    if (double) return entry.open ? q.goToDouble : q.restoreDouble;
    return entry.open ? q.goTo : q.restore;
  }

  function tooltip(entry: QuickEntry): string {
    const lines = [...entry.titles];
    if (entry.moreTitles > 0) lines.push(t.quickList.more(entry.moreTitles));
    const q = t.quickList;
    if (onPick) lines.push('', pickHint);
    else if (entry.kind === 'section') lines.push('', q.showSection);
    else if (revealOnClick) lines.push('', clickLine(entry, true), q.showInTreeDouble);
    else lines.push('', clickLine(entry, false), q.showInTree);
    return lines.join('\n');
  }

  function focusOnOpen(input: HTMLInputElement) {
    if (untrack(() => focusSearch)) input.focus();
  }
</script>

<svelte:window
  onclick={(event) => {
    if (sortMenuOpen && !(event.target as Element).closest('.sort')) sortMenuOpen = false;
  }}
/>

<!-- Catches the keys of the whole quick list (the field and the list below it); the
     entries themselves are reachable as options. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="quick" class:popup class:done class:gone onkeydown={onKeydown} onclick={onCatcherClick}>
  <div class="search">
    <!-- The field leads the list: the marked entry is announced as it moves. -->
    <input
      type="search"
      role="combobox"
      aria-expanded="true"
      aria-controls="quick-entries"
      aria-activedescendant={order[index] ? `quick-${keyOf(order[index]!)}` : undefined}
      placeholder={sections ? t.linkMenu.find : t.quickList.searchPlaceholder}
      aria-label={sections ? t.quickList.findTarget : t.quickList.searchLabel}
      bind:value={query}
      {@attach focusOnOpen}
    />
    {#if !sections}
      <div class="sort">
        <button
          type="button"
          class="close"
          title={t.quickList.sortTitle}
          aria-label={t.quickList.sortTitle}
          aria-haspopup="menu"
          aria-expanded={sortMenuOpen}
          onclick={() => (sortMenuOpen = !sortMenuOpen)}
        >
          <Icon name="sort" />
        </button>
        {#if sortMenuOpen}
          <div
            class="sort-menu"
            role="menu"
            use:menuKeys={{ onClose: () => (sortMenuOpen = false) }}
          >
            {#each QUICK_SORT_BYS as by (by)}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={sort.by === by}
                onclick={() => changeSort({ by })}
              >
                {sort.by === by ? '● ' : ''}{t.quickList.sortBy[by]}
              </button>
            {/each}
            <hr />
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={sort.reversed}
              onclick={() => changeSort({ reversed: !sort.reversed })}
            >
              {sort.reversed ? '✓ ' : ''}{t.quickList.reversed}
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={sort.grouped}
              onclick={() => changeSort({ grouped: !sort.grouped })}
            >
              {sort.grouped ? '✓ ' : ''}{t.quickList.grouped}
            </button>
          </div>
        {/if}
      </div>
    {/if}
    {#if !popup}
      <button type="button" class="close" aria-label={t.common.close} onclick={onClose}>
        <Icon name="close" />
      </button>
    {/if}
  </div>
  <div
    class="entries"
    id="quick-entries"
    bind:this={listElement}
    role="listbox"
    aria-label={t.quickList.title}
  >
    {#each list.sections as { key, entries } (key)}
      {#if entries.length > 0}
        {#if headings[key]}
          <div class="heading">{headings[key]}</div>
        {/if}
        {#each entries as entry (keyOf(entry))}
          {@const position = order.indexOf(entry)}
          <div
            class="entry"
            class:highlighted={position === index}
            class:current={entry.current}
            class:saved={!entry.open}
            class:below={entry.below !== undefined}
            data-id={entry.id}
            id="quick-{keyOf(entry)}"
            role="option"
            tabindex="-1"
            aria-selected={position === index}
            aria-label={entry.below !== undefined
              ? `${entry.label} · ${entry.below}, ${t.common.tabs(entry.tabCount)}`
              : undefined}
            title={tooltip(entry)}
            onclick={() => onEntryClick(entry)}
            oncontextmenu={(event) => {
              event.preventDefault();
              reveal(entry);
            }}
            onmousemove={() => (index = position)}
            onkeydown={() => undefined}
          >
            <span class="text">
              <span class="line">
                {#if entry.color}
                  <span class="dot" style:background="var(--color-{entry.color})"></span>
                {/if}
                <span class="label" class:named={entry.named}>{entry.label}</span>
                {#if entry.kind === 'window' || entry.kind === 'group'}
                  <span class="count">{t.common.tabs(entry.tabCount)}</span>
                {:else if entry.kind === 'section'}
                  <span class="count">
                    {t.quickList.section} · {t.common.windows(entry.tabCount)}
                  </span>
                {/if}
                {#if entry.locked}
                  <span
                    class="locked"
                    role="img"
                    aria-label={t.treeItem.lockedTitle}
                    title={t.treeItem.lockedTitle}
                  >
                    <Icon name="one-by-one" />
                  </span>
                {/if}
                {#if entry.nextOnClose}
                  {@const title = t.treeItem.nextOnCloseTitle(entry.nextOnClose)}
                  <span class="locked" role="img" aria-label={title} {title}>
                    <Icon name="next" />
                  </span>
                {/if}
                {#if client.nodes.has(entry.id) && client.privacyOf(listOf(client.nodes, entry.id))}
                  {@const title = client.privacyOf(listOf(client.nodes, entry.id))}
                  <span class="locked" role="img" aria-label={title} {title}>
                    <Icon name="private" />
                  </span>
                {/if}
                <!-- The mouse's way; the keyboard marks with its key. Not where a target is picked. -->
                {#if !sections}
                  <button
                    type="button"
                    tabindex="-1"
                    class="star"
                    class:on={entry.favorite}
                    title={entry.favorite ? t.quickList.unmarkFavorite : t.quickList.markFavorite}
                    aria-label={entry.favorite
                      ? t.quickList.unmarkFavorite
                      : t.quickList.markFavorite}
                    aria-pressed={entry.favorite}
                    onclick={(event) => {
                      event.stopPropagation();
                      toggleFavorite(entry);
                    }}
                  >
                    <Icon name={entry.favorite ? 'star-filled' : 'star'} />
                  </button>
                {/if}
                <span class="icons" aria-hidden="true">
                  {#each entry.iconTabs as tab (tab.id)}
                    {@const src = faviconOf(tab)}
                    {#if src}
                      <img
                        {src}
                        alt=""
                        loading="lazy"
                        onload={(event) => onIconLoad(event, tab)}
                        onerror={(event) => (event.currentTarget as HTMLElement).remove()}
                      />
                    {/if}
                  {/each}
                </span>
              </span>
              {#if entry.matchedTab}
                <span class="match">{t.quickList.containsTab(entry.matchedTab)}</span>
              {/if}
            </span>
          </div>
        {/each}
      {/if}
    {/each}
    {#if order.length === 0}
      <p class="hint">{query ? t.quickList.nothingFound : t.quickList.nothing}</p>
    {/if}
  </div>
</div>

<style>
  .quick {
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--bg);
  }

  /* In the popup the list stays as it is until the popup closes (it waits for a possible
     question about many tabs); fading it would leave an empty popup for a moment. */
  .quick.done:not(.popup) {
    opacity: 0;
    transition: opacity calc(var(--motion) * 1.8) ease-out;
  }

  .quick.gone {
    transition: none;
  }

  .search {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.4rem 0.5rem;
    background: var(--bg-raised);
    border-bottom: 1px solid var(--border);
  }

  .search input {
    flex: 1;
    min-width: 0;
    padding: 0.25rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  .close {
    display: grid;
    place-items: center;
    padding: 0.25rem 0.35rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    cursor: pointer;
  }

  .sort {
    position: relative;
  }

  .sort-menu {
    animation: tab-bat-appear var(--motion) ease-out;
    position: absolute;
    right: 0;
    top: calc(100% + 0.25rem);
    z-index: 3;
    display: flex;
    flex-direction: column;
    min-width: 12rem;
    padding: 0.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  .sort-menu button {
    padding: 0.3rem 0.6rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }

  .sort-menu button:hover {
    background: var(--row-hover);
  }

  .sort-menu hr {
    width: 100%;
    margin: 0.2rem 0;
    border: 0;
    border-top: 1px solid var(--border);
  }

  .entries {
    overflow-y: auto;
    padding: 0.25rem 0.4rem 0.5rem;
  }

  /* The sections stand apart: a line above each, the heading a little stronger. */
  .heading {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin-top: 0.45rem;
    padding: 0.5rem 0.4rem 0.25rem;
    border-top: 1px solid var(--border);
    color: var(--text);
    font-size: 0.75em;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .heading:first-child {
    margin-top: 0;
    border-top: 0;
  }

  .heading::before {
    width: 3px;
    height: 0.9em;
    border-radius: 2px;
    background: var(--accent);
    content: '';
  }

  .entry {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.3rem 0.4rem;
    border-radius: 4px;
    cursor: pointer;
  }

  .entry.highlighted {
    background: var(--row-hover);
  }

  /* A group below its window. */
  .entry.below {
    margin-left: 1.2rem;
  }

  /* The group's color, as Chrome shows it in the tab strip. */
  .dot {
    flex: none;
    align-self: center;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    forced-color-adjust: none;
  }

  .entry.current .label {
    font-weight: 600;
  }

  .entry.saved .label {
    opacity: 0.75;
  }

  /* As in the tree: a favourite shows its star, other windows an outline under the mouse. */
  .star {
    display: grid;
    flex: none;
    place-items: center;
    align-self: center;
    padding: 0.1rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--text-muted);
    cursor: pointer;
    visibility: hidden;
  }

  .entry:hover .star,
  .entry.highlighted .star,
  .star.on {
    visibility: visible;
  }

  .star.on {
    color: var(--favorite);
  }

  .star:hover {
    background: var(--action-hover);
  }

  .locked {
    display: grid;
    flex: none;
    place-items: center;
    align-self: center;
    color: var(--text-muted);
  }

  .text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }

  .line {
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
    min-width: 0;
  }

  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .label:not(.named) {
    font-style: italic;
  }

  .count,
  .match {
    flex: none;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  .match {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .icons {
    display: flex;
    flex: none;
    gap: 2px;
    align-self: center;
  }

  .icons img {
    width: 14px;
    height: 14px;
  }

  .hint {
    padding: 0.5rem;
    color: var(--text-muted);
  }
</style>
