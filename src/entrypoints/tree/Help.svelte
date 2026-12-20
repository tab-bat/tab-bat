<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { HelpPart as TextPart } from '@/lib/i18n/messages/help';
  import { shownHelpParts, type HelpPart } from '@/lib/help-links';
  import { findInHelp, stepMatch, termRanges, type HelpFound } from '@/lib/help-search';
  import { composing } from '@/lib/ui/composing';
  import { LAB_IDS } from '@/lib/labs';
  import { isFirefox } from '@/lib/platform';
  import { allNews, type NewsCatalog } from '@/lib/news';
  import { devNewsSamplesSetting } from '@/lib/settings';
  import Icon from './Icon.svelte';
  import { newsCatalog } from './news-notice';
  import NewsList from './NewsList.svelte';

  /** Where bugs and wishes go: the project's issues, public. */
  const ISSUES_URL = 'https://github.com/tab-bat/tab-bat/issues';
  import Shortcuts from './Shortcuts.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  let dialog: HTMLDialogElement;
  let searchField: HTMLInputElement;

  const click = $derived(client.clickMode === 'double' ? t.help.doubleClick : t.help.click);

  /** Opens the help, at a part if given (a link from the settings). */
  export function open(part?: HelpPart) {
    if (!dialog.open) dialog.showModal();
    // A part the search hides is shown again: the link asked for it.
    if (part && !partShown(part)) search('');
    const target = part ? dialog.querySelector(`#help-${part}`) : undefined;
    if (target) target.scrollIntoView({ block: 'start' });
    else dialog.scrollTop = 0;
  }

  /** "Show what is new": every milestone's news, for this browser, newest first. */
  let newsOpen = $state(false);
  /** Read again each time it opens: the developer menu's samples may have been switched. */
  let catalog = $state<NewsCatalog>(t.news.milestones);
  $effect(() => {
    if (newsOpen) void newsCatalog(devNewsSamplesSetting).then((read) => (catalog = read));
  });
  const everyNews = $derived(allNews(catalog, isFirefox ? 'firefox' : 'chrome'));

  /** The parts it shows: no Labs while there is no experiment. */
  const shown = shownHelpParts(LAB_IDS.length);

  // --- The search in the help (see `findInHelp`) --------------------------------------

  /** The lines of a part the search looks at, each a match of its own. */
  const LINES = 'h3, h4, p, li, dt, dd, tr';

  let query = $state('');
  let found = $state<HelpFound>({ terms: [], matches: [], parts: [] });
  /** The match Enter went to, as an index into `found.matches`. */
  let current = $state<number | undefined>();
  /** The elements of the matches, in the order of `found.matches`. */
  let matchElements: HTMLElement[] = [];

  const searching = $derived(found.terms.length > 0);
  // Nothing found hides nothing: the status says so, and the help stays to read.
  const partShown = (part: HelpPart) =>
    !searching || found.matches.length === 0 || found.parts.includes(part);
  const status = $derived(
    !searching
      ? ''
      : current === undefined
        ? t.help.noMatches
        : t.help.matchOf(current + 1, found.matches.length),
  );

  /** Searches the help for the words typed, from the first match. */
  function search(value: string) {
    query = value;
    const lines = [...dialog.querySelectorAll<HTMLElement>('section[data-part]')].flatMap(
      (section) =>
        [...section.querySelectorAll<HTMLElement>(LINES)].map((element) => ({
          element,
          part: section.dataset.part ?? '',
          text: element.textContent ?? '',
        })),
    );
    found = findInHelp(lines, value);
    matchElements = found.matches.map((index) => lines[index]!.element);
    current = stepMatch(undefined, found.matches.length, 1);
  }

  function showCurrent() {
    if (current !== undefined) matchElements[current]?.scrollIntoView?.({ block: 'center' });
  }

  // Marks the matches (their words, where the browser can mark text) and the current one;
  // runs after the parts with a match are shown.
  $effect(() => {
    const { terms } = found;
    const at = current;
    if (terms.length === 0) return;
    // These elements, not the ones of the next search, lose their marks afterwards.
    const marked = matchElements;
    const ranges: Range[] = [];
    marked.forEach((element, index) => {
      element.setAttribute('data-help-match', '');
      if (index === at) element.setAttribute('data-help-current', '');
      ranges.push(...rangesIn(element, terms));
    });
    const highlights = textHighlights();
    highlights?.set('help-match', new Highlight(...ranges));
    showCurrent();
    return () => {
      highlights?.delete('help-match');
      for (const element of marked) {
        element.removeAttribute('data-help-match');
        element.removeAttribute('data-help-current');
      }
    };
  });

  /** The browser's registry of marked text; none where it has no such thing. */
  function textHighlights(): HighlightRegistry | undefined {
    return typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : undefined;
  }

  /** The words in an element as ranges of the page, also across its inner elements. */
  function rangesIn(element: HTMLElement, terms: string[]): Range[] {
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
    const text = nodes.map((node) => node.data).join('');
    /** The text node and offset of a place in the joined text; an end stays in its node. */
    const place = (offset: number, end: boolean): [Text, number] => {
      let start = 0;
      for (const node of nodes) {
        const length = node.data.length;
        if (end ? offset <= start + length : offset < start + length) return [node, offset - start];
        start += length;
      }
      const last = nodes.at(-1)!;
      return [last, last.data.length];
    };
    return termRanges(text, terms).map(([from, to]) => {
      const range = document.createRange();
      range.setStart(...place(from, false));
      range.setEnd(...place(to, true));
      return range;
    });
  }

  /** To the next (1) or previous (-1) match: Enter, Shift+Enter, or the arrows beside the field. */
  function step(by: 1 | -1) {
    current = stepMatch(current, found.matches.length, by);
    showCurrent();
  }

  /**
   * Enter and Shift+Enter go from match to match, as in the tree's search; Esc clears the
   * field first and closes the help only when it is empty, as the quick list does.
   */
  function onSearchKeydown(event: KeyboardEvent) {
    if (composing(event)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      search('');
    }
  }

  /** Ctrl+F (⌘F) anywhere in the help goes to its search, not to the tree's behind it. */
  function onDialogKeydown(event: KeyboardEvent) {
    if (composing(event) || event.altKey || !(event.ctrlKey || event.metaKey)) return;
    if (event.key.toLowerCase() !== 'f') return;
    event.preventDefault();
    searchField.focus();
    searchField.select();
  }

  /** The parts in the order they come, for the contents at the top. */
  const contents = $derived<[HelpPart, string][]>(
    (
      [
        ['states', t.help.statesHeading],
        ['controls', t.help.controlsHeading],
        ['search', t.help.searchHeading],
        ['quick-list', t.help.quickListHeading],
        ['private', t.help.privateHeading],
        ['tab-by-tab', t.help.tabByTabHeading],
        ['groups', t.help.groupsHeading],
        ['notes', t.help.notesHeading],
        ['lists', t.help.listsHeading],
        ['copy', t.help.copyHeading],
        ['safety', t.help.safetyHeading],
        ['bugs', t.help.bugsHeading],
        ['labs', t.help.labsHeading],
        ['shortcuts', t.help.shortcutsHeading],
      ] as [HelpPart, string][]
    ).filter(([part]) => shown.includes(part)),
  );

  function openSettings() {
    dialog.close();
    void browser.runtime.openOptionsPage();
  }
</script>

{#snippet rich(
  parts: TextPart[],
)}{#each parts as part, i (i)}{#if typeof part === 'string'}{part}{:else if 'kbd' in part}<kbd>
        {part.kbd}
      </kbd>{:else}<b>{part.b}</b>{/if}{/each}{/snippet}

<button
  type="button"
  class="help-button"
  title={t.help.button}
  aria-label={t.help.button}
  onclick={() => open()}
>
  ?
</button>

<!-- Ctrl+F is caught here for the help's own search (see onDialogKeydown). -->
<dialog
  aria-labelledby="help-title"
  bind:this={dialog}
  closedby="any"
  onkeydown={onDialogKeydown}
  onclose={() => search('')}
>
  <!-- Stays at the top while scrolling, with a way out and the search. -->
  <header class="help-head">
    <h2 id="help-title">{t.help.title}</h2>
    <button
      type="button"
      class="btn-icon close"
      aria-label={t.common.close}
      title={t.common.close}
      onclick={() => dialog.close()}
    >
      <Icon name="close" />
    </button>
    <div class="find">
      <input
        bind:this={searchField}
        type="search"
        placeholder={t.help.searchPlaceholder}
        aria-label={t.help.searchLabel}
        value={query}
        oninput={(event) => search(event.currentTarget.value)}
        onkeydown={onSearchKeydown}
      />
      <span class="found" role="status">{status}</span>
      <!-- As in the tree's search: not everyone knows Enter and Shift+Enter. -->
      <button
        type="button"
        class="btn-icon"
        title={t.tree.previousHit}
        aria-label={t.tree.previousHit}
        disabled={found.matches.length === 0}
        onclick={() => step(-1)}
      >
        <Icon name="hit-up" />
      </button>
      <button
        type="button"
        class="btn-icon"
        title={t.tree.nextHit}
        aria-label={t.tree.nextHit}
        disabled={found.matches.length === 0}
        onclick={() => step(1)}
      >
        <Icon name="hit-down" />
      </button>
    </div>
  </header>

  <nav class="contents" aria-label={t.help.contents}>
    {#each contents.filter(([part]) => partShown(part)) as [part, heading] (part)}
      <a
        href="#help-{part}"
        onclick={(event) => {
          event.preventDefault();
          open(part);
        }}
      >
        {heading}
      </a>
    {/each}
  </nav>

  <section data-part="states" hidden={!partShown('states')}>
    <h3 id="help-states">{t.help.statesHeading}</h3>
    <dl>
      <dt><span class="sample open">{t.help.open}</span></dt>
      <dd>{t.help.openText}</dd>
      <dt><span class="sample saved">{t.help.saved}</span></dt>
      <dd>{t.help.savedText(click)}</dd>
      <dt><span class="sample archived">{t.help.archive}</span></dt>
      <dd>{t.help.archiveText}</dd>
      <dt>{t.help.cleanup}</dt>
      <dd>{t.help.cleanupText}</dd>
      <dd>{t.help.cleanupDuplicatesText}</dd>
      <dd>{t.help.cleanupShowText}</dd>
      <dt>{t.help.head}</dt>
      <dd>{t.help.headText}</dd>
    </dl>
  </section>

  <section data-part="controls" hidden={!partShown('controls')}>
    <h3 id="help-controls">{t.help.controlsHeading}</h3>
    <ul>
      <li>{@render rich(t.help.clickItem(click))}</li>
      <li>{@render rich(t.help.selectItem(client.clickMode === 'double'))}</li>
      <li>{@render rich(t.help.rightClickItem)}</li>
      <li>{@render rich(t.help.dragItem)}</li>
      <li>{@render rich(t.help.moveItem)}</li>
      <li>{@render rich(t.help.addLinkItem)}</li>
      <li>
        <span class="icon" title={t.common.close}><Icon name="close" /></span>{t.help.closeText}
      </li>
      <li>{t.help.closeOthersText}</li>
      <li>
        <span class="icon" title={t.help.delete}><Icon name="delete" /></span>{@render rich(
          t.help.deleteText,
        )}
      </li>
      <li>
        <span class="icon" title={t.help.rename}><Icon name="rename" /></span>{t.help.renameText}
      </li>
      <li>
        <span class="icon" title={t.help.favorite}><Icon name="star" /></span>{@render rich(
          t.help.favoriteText,
        )}
      </li>
      <li>
        <span class="icon" title={t.help.lock}><Icon name="one-by-one" /></span>{t.help.lockText}
      </li>
      <li>
        <span class="icon" title={t.help.openAtStart}><Icon name="start" /></span>{t.help
          .openAtStartText}
      </li>
      <li>{@render rich(t.help.lastOpenItem)}</li>
      <li>{@render rich(t.help.splitItem)}</li>
      <li>{@render rich(t.help.soundItem)}</li>
      <li>{@render rich(t.help.unloadItem)}</li>
      <li>{@render rich(t.help.titlesItem)}</li>
      {#if isFirefox}
        <li>{@render rich(t.help.containerItem)}</li>
      {/if}
      <li>{@render rich(t.help.sidePanelItem(isFirefox))}</li>
      <li>{@render rich(t.help.profileItem(isFirefox))}</li>
      <li>{t.help.buttonsHint}</li>
      <li>
        <span class="icon" title={t.help.showActive}><Icon name="locate" /></span>{t.help
          .showActiveText}
      </li>
      <li>
        <span class="icon" title={t.help.openWindows}><Icon name="window-up" /></span><span
          class="icon"
          title={t.help.openWindows}
        >
          <Icon name="window-down" />
        </span>{t.help.openWindowsText}
      </li>
      <li>
        <span class="icon" title={t.help.collapseAll}><Icon name="collapse-all" /></span>{t.help
          .collapseAllText}
      </li>
      <li>{t.help.closeAllText}</li>
      <li>{t.help.placeholderItem}</li>
      <li>
        {t.help.newsText}
        <!-- Every milestone's news at any time; the line after an update stays as it is. -->
        <button
          type="button"
          class="news-toggle"
          aria-expanded={newsOpen}
          aria-controls="help-news"
          onclick={() => (newsOpen = !newsOpen)}
        >
          {t.news.showAll}
        </button>
        <div id="help-news" hidden={!newsOpen}>
          <!-- Only while open: the help's search does not find what is folded away. -->
          {#if newsOpen}
            {#if everyNews.length > 0}
              <NewsList milestones={everyNews} onHelp={open} headings="always" level={4} />
            {:else}
              <p>{t.news.nothingYet}</p>
            {/if}
          {/if}
        </div>
      </li>
    </ul>
  </section>

  <section data-part="search" hidden={!partShown('search')}>
    <h3 id="help-search">{t.help.searchHeading}</h3>
    <ul>
      <li>{@render rich(t.help.searchText)}</li>
      <li>
        <span class="icon" title={t.help.searchModes}><Icon name="search-context" /></span>{t.help
          .searchModesText}
      </li>
      <li>
        <span class="icon" title={t.help.stateFilter}><Icon name="state-filter" /></span>{t.help
          .stateFilterText}
      </li>
      <li>{t.help.searchWordsText}</li>
      <li>{t.help.searchPageTextText}</li>
      <li>{@render rich(t.help.omniboxItem)}</li>
      <li>{@render rich(t.help.helpSearchItem)}</li>
      <li>{@render rich(t.help.settingsSearchItem)}</li>
    </ul>
  </section>

  <section data-part="quick-list" hidden={!partShown('quick-list')}>
    <h3 id="help-quick-list">{t.help.quickListHeading}</h3>
    <ul>
      <li>
        <span class="icon" title={t.help.quickList}><Icon name="quick-list" /></span>{t.help
          .quickListText}
      </li>
      <li>{t.help.quickListIconText}</li>
    </ul>
  </section>

  <section data-part="private" hidden={!partShown('private')}>
    <h3 id="help-private">{t.help.privateHeading}</h3>
    <ul>
      <li>{t.help.privateText}</li>
      <li>{t.help.privateKeepText}</li>
    </ul>
  </section>

  <section data-part="tab-by-tab" hidden={!partShown('tab-by-tab')}>
    <h3 id="help-tab-by-tab">{t.help.tabByTabHeading}</h3>
    <p>{t.help.tabByTabText}</p>
    <ul>
      <li>{@render rich(t.help.readingMarkItem)}</li>
      <li>{@render rich(t.help.queueItem)}</li>
      <li>{@render rich(t.help.markAndQueueItem)}</li>
    </ul>
  </section>

  <section data-part="groups" hidden={!partShown('groups')}>
    <h3 id="help-groups">{t.help.groupsHeading}</h3>
    <ul>
      <li>{t.help.groupsSync}</li>
      <li>{@render rich(t.help.groupsNew)}</li>
      <li>{t.help.groupsClosed}</li>
    </ul>
  </section>

  <section data-part="notes" hidden={!partShown('notes')}>
    <h3 id="help-notes">{t.help.notesHeading}</h3>
    <ul>
      <li>{@render rich(t.help.notesItem(click))}</li>
      <li>{@render rich(t.help.separatorsItem)}</li>
      <li>{@render rich(t.help.sectionsItem)}</li>
      <li>{@render rich(t.help.sectionsMove)}</li>
    </ul>
  </section>

  <section data-part="lists" hidden={!partShown('lists')}>
    <h3 id="help-lists">{t.help.listsHeading}</h3>
    <ul>
      <li>{t.help.listsText}</li>
      <li>{t.help.listsSettingsText}</li>
      <li>{t.help.listsDeleteText}</li>
      <li>{t.help.storageText}</li>
      <li>{t.help.devicesText}</li>
      <li>{t.help.privateListsText}</li>
    </ul>
  </section>

  <section data-part="copy" hidden={!partShown('copy')}>
    <h3 id="help-copy">{t.help.copyHeading}</h3>
    <p>{@render rich(t.help.copyText)}</p>
    <p>{t.help.copyStructure}</p>
  </section>

  <section data-part="safety" hidden={!partShown('safety')}>
    <h3 id="help-safety">{t.help.safetyHeading}</h3>
    <ul>
      <li>{@render rich(t.help.undoText)}</li>
      <li>{t.help.backupsText}</li>
      <li>{t.help.bookmarksText}</li>
      <li>{t.help.importText}</li>
      <li>{@render rich(t.help.storedText)}</li>
      <li>{@render rich(t.help.permissionsText)}</li>
    </ul>
    <p>
      {t.help.privacyText}
      <a href={t.help.privacyUrl} target="_blank" rel="noopener noreferrer">{t.help.privacyLink}</a>
    </p>
  </section>

  <section data-part="bugs" hidden={!partShown('bugs')}>
    <h3 id="help-bugs">{t.help.bugsHeading}</h3>
    <p>{t.help.bugsText}</p>
    <p>
      {t.help.bugsReport}
      <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">{t.help.bugsLink}</a>
    </p>
  </section>

  {#if shown.includes('labs')}
    <section data-part="labs" hidden={!partShown('labs')}>
      <h3 id="help-labs">{t.help.labsHeading}</h3>
      <p>{t.help.labsText}</p>
      <p>{t.help.labsTitlesText}</p>
      <p>{t.help.labsMarkText}</p>
      <p>{t.help.labsDragText}</p>
      <ul>
        {#each t.help.labsDragItems as item (item)}<li>{item}</li>{/each}
      </ul>
    </section>
  {/if}

  <section data-part="shortcuts" hidden={!partShown('shortcuts')}>
    <h3 id="help-shortcuts">{t.help.shortcutsHeading}</h3>
    <Shortcuts heading="h4" />
  </section>

  <div class="actions">
    <button type="button" onclick={openSettings}>{t.help.settings}</button>
    <button type="button" onclick={() => dialog.close()}>{t.common.close}</button>
  </div>
</dialog>

<style>
  .help-button {
    display: grid;
    place-items: center;
    width: 1.7rem;
    padding: 0.2rem 0;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .help-button:hover {
    background: var(--row-hover);
  }

  dialog {
    width: min(30rem, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    /* The head reaches to the edges; nothing to scroll sideways. */
    overflow-x: hidden;
    padding: 1rem 1.2rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  .help-head {
    position: sticky;
    top: -1rem;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin: -1rem -1.2rem 0.5rem;
    padding: 0.75rem 1.2rem 0.5rem;
    border-bottom: 1px solid var(--border);
    background: var(--bg);
  }

  .help-head {
    flex-wrap: wrap;
  }

  h2 {
    margin: 0;
    font-size: 1.15rem;
  }

  /* The search, on a line of its own below the title. */
  .find {
    display: flex;
    flex-basis: 100%;
    /* Not as wide as the field would like to be: with a wider font it pushed the help sideways. */
    min-width: 0;
    align-items: center;
    gap: var(--space-2);
  }

  .find input {
    flex: 1;
    min-width: 0;
    min-height: 24px;
    padding: 0.2rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  .found {
    font-size: 0.9em;
    white-space: nowrap;
  }

  /* The lines with a match, the one Enter went to outlined; the words marked where the
     browser can mark text. */
  :global([data-help-current]) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 2px;
  }

  :global(::highlight(help-match)) {
    background: color-mix(in srgb, var(--accent) 30%, transparent);
    color: inherit;
  }

  /* The parts as links in a few wrapping lines: in a narrow panel the help is long. */
  .contents {
    display: flex;
    flex-wrap: wrap;
    gap: 0.1rem 0.8rem;
    font-size: 0.9em;
  }

  .contents a {
    display: inline-block;
    min-height: 24px;
    padding: 0.15rem 0;
    color: inherit;
  }

  h3 {
    /* Jumped to from the settings: below the head, not under it. */
    scroll-margin-top: 3.5rem;
    margin: 1rem 0 0.4rem;
    font-size: 1rem;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.4rem 0.8rem;
    margin: 0;
  }

  dt {
    grid-column: 1;
  }

  /* Always in the second column, also where a term has more than one explanation (clean-up). */
  dd {
    grid-column: 2;
    margin: 0;
  }

  /* Narrow (the side panel): each explanation below its term, not a sliver beside it. */
  @media (max-width: 30rem) {
    dl {
      display: block;
    }

    dd {
      margin: 0.2rem 0 0.6rem 0.8rem;
    }
  }

  .sample {
    display: inline-block;
    padding: 0 0.4rem;
    white-space: nowrap;
  }

  .icon {
    display: inline-grid;
    place-items: center;
    width: 1.3rem;
    height: 1.3rem;
    border-radius: 4px;
    background: var(--action-hover);
    vertical-align: -0.3rem;
  }

  .sample.open {
    background: var(--open-bg);
  }

  .sample.saved {
    color: var(--text-saved);
  }

  .sample.archived {
    color: var(--text-saved);
    opacity: 0.8;
  }

  ul {
    margin: 0;
    padding-left: 1.2rem;
  }

  li {
    margin: 0.3rem 0;
  }

  .news-toggle {
    min-height: 24px;
    margin-left: 0.3rem;
    padding: 0 0.5rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-raised);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  #help-news[hidden] {
    display: none;
  }

  kbd {
    padding: 0 0.3rem;
    border: 1px solid var(--border);
    border-radius: 3px;
    background: var(--bg-raised);
    font: inherit;
    font-size: 0.9em;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  .actions button {
    padding: 0.3rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-raised);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
</style>
