<script lang="ts">
  import { tick } from 'svelte';
  import { appVersion, isDevBuild } from '@/lib/version';
  import { storageProblem } from '@/lib/backup-overview';
  import { devMenuShown, versionClick, type ClickRun } from '@/lib/dev-menu';
  import { devMenuSetting, syncStatusSetting } from '@/lib/settings';
  import { t } from '@/lib/i18n';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import { showMarks } from './marks/marks';
  import { syncView } from './marks/sync-view.svelte';
  import { pageOf, PAGES, type Page } from './pages';
  import { savedNote } from './parts/save.svelte';
  import { focusSetting } from './search/read-settings';
  import SearchField from './search/SearchField.svelte';
  import SearchMatches from './search/SearchMatches.svelte';
  import { provideSearch } from './search/settings-search.svelte';
  import { setupAgain } from './setup-again';
  import SettingsPage from './pages/SettingsPage.svelte';
  import DataPage from './pages/DataPage.svelte';
  import AdvancedPage from './pages/AdvancedPage.svelte';
  import ShortcutsPage from './pages/ShortcutsPage.svelte';
  import NewsPage from './pages/NewsPage.svelte';
  import DevPage from './pages/DevPage.svelte';
  import { follow } from './follow';

  /**
   * The settings: five pages (six with the developer menu) with a navigation on the left (above the content on a narrow
   * page), chosen by the hash, a page's own or one of its sections' (decision 0013). All
   * pages stay mounted and are only hidden, so that what is under way on one (a join
   * waiting for another device, a settings file read in) is not lost by switching.
   */
  const version = appVersion();

  // The marks at the settings: the sync switch per section, "this device only", only
  // while a storage location is set up.
  showMarks(syncView());

  // The hidden developer menu (decision 0021): in a test build always, else once opened here.
  const devBuild = isDevBuild();
  let devShown = $state(devMenuShown(undefined, devBuild));
  void devMenuSetting.getValue().then((value) => (devShown = devMenuShown(value, devBuild)));
  follow(devMenuSetting, (value) => (devShown = devMenuShown(value, devBuild)));

  let page = $state<Page>(pageOf(location.hash));
  $effect(() => {
    const readHash = () => (page = pageOf(location.hash, devShown));
    readHash();
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  });

  // The search across all pages: while something is typed, its matches show in their place.
  const search = provideSearch();
  let content: HTMLElement;
  $effect(() => {
    if (!search.searching) return;
    // Read once the sections have their content in the page, and again when that changes, once
    // per frame: a part reads its setting first, a storage location comes or goes.
    search.read(content);
    let frame: number | undefined;
    const observer = new MutationObserver(() => {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        search.read(content);
      });
    });
    observer.observe(content, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  });
  // A link to a page or a section, also from elsewhere, shows it instead of the matches.
  $effect(() => {
    const leave = () => search.type('');
    window.addEventListener('hashchange', leave);
    return () => window.removeEventListener('hashchange', leave);
  });

  /** Shows the page of a match with its section open, and gives it the focus. */
  async function choose(index: number) {
    const setting = search.matches[index]?.setting;
    if (!setting) return;
    search.open(setting);
    page = setting.page;
    if (pageOf(location.hash, devShown) !== page) location.hash = page;
    search.type('');
    await tick();
    focusSetting(setting.element);
  }

  const pageName = (id: Page) => (id === 'developer' ? t.devMenu.page : t.options.pages[id]);

  /** Seven clicks on the version in a row (or Enter on it) open the developer menu. */
  let clicks: ClickRun | undefined;
  let versionNote = $state('');
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  function clickVersion() {
    const { run, note } = versionClick(clicks, Date.now(), devShown);
    clicks = run;
    if (note.kind === 'opened') {
      devShown = true;
      void devMenuSetting.setValue(true);
      location.hash = 'developer';
    }
    versionNote =
      note.kind === 'left'
        ? t.devMenu.clicksLeft(note.left)
        : note.kind === 'opened'
          ? t.devMenu.opened
          : note.kind === 'already'
            ? t.devMenu.already
            : '';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (versionNote = ''), 4000);
  }
  $effect(() => () => clearTimeout(noteTimer));

  /** A storage location reports a problem: a red dot at "Data and devices". */
  let problem = $state(false);
  void syncStatusSetting.getValue().then((status) => (problem = storageProblem(status)));
  follow(syncStatusSetting, (status) => (problem = storageProblem(status)));
</script>

<main class="settings">
  <header>
    <h1>{t.options.title}</h1>
    <button type="button" class="version" onclick={clickVersion}>{version}</button>
    <span class="version-note" role="status">{versionNote}</span>
    <span class="saved" class:visible={savedNote.visible} role="status">
      {savedNote.visible ? t.options.saved : ''}
    </span>
    <!-- The setup again: it shows at the top of Tab-Bat, with what is set now. -->
    <button type="button" class="setup" onclick={() => void setupAgain()}>
      {t.options.setupAgain}
    </button>
  </header>

  <div class="pages">
    <div class="side">
      <SearchField {search} onChoose={(index) => void choose(index)} />
      <nav aria-label={t.options.pagesLabel}>
        {#each PAGES.filter((id) => id !== 'developer' || devShown) as id (id)}
          {#if id === 'shortcuts'}<hr />{/if}
          <a
            href={`#${id}`}
            class:current={page === id}
            aria-current={page === id ? 'page' : undefined}
            onclick={() => search.type('')}
          >
            {pageName(id)}
            {#if id === 'data' && problem}
              <span class="dot" title={t.options.pageProblem}></span>
              <span class="visually-hidden">{t.options.pageProblem}</span>
            {/if}
          </a>
        {/each}
      </nav>
    </div>

    <div class="content">
      <SearchMatches {search} onChoose={(index) => void choose(index)} />
      <div bind:this={content} hidden={search.searching}>
        <div class="page" data-page="settings" hidden={page !== 'settings'}>
          <h2 class="page-title">{t.options.pages.settings}</h2>
          <SettingsPage />
        </div>
        <div class="page" data-page="data" hidden={page !== 'data'}>
          <h2 class="page-title">{t.options.pages.data}</h2>
          <DataPage />
        </div>
        <div class="page" data-page="advanced" hidden={page !== 'advanced'}>
          <h2 class="page-title">{t.options.pages.advanced}</h2>
          <AdvancedPage />
        </div>
        <div class="page" data-page="shortcuts" hidden={page !== 'shortcuts'}>
          <h2 class="page-title">{t.options.pages.shortcuts}</h2>
          <ShortcutsPage />
        </div>
        <div class="page" data-page="news" hidden={page !== 'news'}>
          <h2 class="page-title">{t.options.pages.news}</h2>
          <NewsPage />
        </div>
        {#if devShown}
          <div class="page" data-page="developer" hidden={page !== 'developer'}>
            <h2 class="page-title">{t.devMenu.page}</h2>
            <DevPage />
          </div>
        {/if}
      </div>
    </div>
  </div>
</main>
<AskDialog />

<style>
  main {
    max-width: 62rem;
    margin: 0 auto;
    padding: 1.5rem 1rem 3rem;
  }

  /* Narrow: the button goes to a line of its own instead of past the page. */
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.75rem;
    margin-bottom: 1rem;
  }

  h1 {
    margin: 0;
    font-size: 1.4rem;
  }

  header .setup {
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-raised);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  /* The version reads as text; seven clicks on it open the developer menu. */
  .version {
    min-height: 24px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-muted);
    font: inherit;
    cursor: default;
  }

  .version:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .version-note {
    color: var(--text-muted);
    font-size: 0.9em;
  }

  .saved {
    margin-left: auto;
    color: var(--text-muted);
    opacity: 0;
    transition: opacity calc(var(--motion) * 1.5);
  }

  .saved.visible {
    opacity: 1;
  }

  .pages {
    display: grid;
    grid-template-columns: 12rem minmax(0, 46rem);
    gap: 2rem;
  }

  .side {
    position: sticky;
    top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    align-self: start;
  }

  nav {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  nav hr {
    width: 100%;
    margin: 0.4rem 0;
    border: 0;
    border-top: 1px solid var(--border);
  }

  nav a {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.7rem;
    border-radius: 6px;
    color: inherit;
    text-decoration: none;
  }

  nav a:hover {
    background: var(--row-hover);
  }

  nav a.current {
    background: var(--bg-raised);
    font-weight: 600;
    box-shadow: inset 3px 0 0 var(--accent);
  }

  nav a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--danger);
  }

  .page-title {
    margin: 0 0 0.5rem;
    font-size: 1.2rem;
  }

  .page-title + :global(section) {
    border-top: 0;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  /* Narrow: no menu to open, the four entries go above the content. */
  @media (width < 48rem) {
    .pages {
      grid-template-columns: minmax(0, 1fr);
      gap: 1rem;
    }

    .side {
      position: static;
    }

    nav {
      flex-flow: row wrap;
    }

    nav hr {
      display: none;
    }

    nav a.current {
      box-shadow: inset 0 -3px 0 var(--accent);
    }
  }

  /* Forced colors drop the background and the bar of the page shown, and the dot. */
  @media (forced-colors: active) {
    nav a.current {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
      box-shadow: none;
    }

    .dot {
      forced-color-adjust: none;
      background: currentColor;
    }
  }
</style>
