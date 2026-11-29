<script lang="ts">
  import DefaultHint from '../marks/DefaultHint.svelte';
  import { t } from '@/lib/i18n';
  import { pageTextSize } from '@/lib/page-text';
  import { neededOrigins, pageTextAccess, requestQuietly } from '@/lib/permissions';
  import {
    searchPageTextSetting,
    searchWordsSetting,
    serverSetting,
    syncSetting,
    syncTargets,
  } from '@/lib/settings';
  import { save } from './save.svelte';

  // Search in one's own words and in page texts.
  let searchWords = $state(false);
  let searchPageText = $state(false);
  void searchWordsSetting.getValue().then((on) => (searchWords = on));
  void searchPageTextSetting.getValue().then((on) => (searchPageText = on));
  searchWordsSetting.watch((on) => (searchWords = on));
  searchPageTextSetting.watch((on) => (searchPageText = on));
  /**
   * The page search is on but the browser does not allow it (any more): an install from
   * before `scripting` was optional, or access taken back in the browser. Nothing is read
   * then, what was read stays; asked again with a click.
   */
  let pageTextBlocked = $state(false);
  const checkPageTextAccess = () =>
    void browser.permissions
      .contains(pageTextAccess())
      .then((granted) => (pageTextBlocked = !granted))
      // ignore: unknown: no notice.
      .catch(() => undefined);
  checkPageTextAccess();
  browser.permissions.onAdded?.addListener(checkPageTextAccess);
  browser.permissions.onRemoved?.addListener(checkPageTextAccess);

  /** How much room the page texts take. */
  let pageTextUse = $state<{ pages: number; bytes: number } | undefined>();
  const refreshPageTextUse = () =>
    void pageTextSize()
      .then((use) => (pageTextUse = use))
      // ignore: unknown: no size is shown.
      .catch(() => undefined);
  refreshPageTextUse();

  /**
   * The access the storage locations and the server use, kept when the page texts' access
   * goes. Raw, a plain array: Chrome refuses Svelte's state proxy in `permissions.request`
   * (it throws at once, before any promise).
   */
  let syncOrigins = $state.raw<string[]>([]);
  const readOrigins = () =>
    Promise.all([syncSetting.getValue(), serverSetting.getValue()]).then(([sync, rooms]) => {
      const targets = syncTargets(sync);
      const server = Boolean(rooms.server && rooms.server.enabled !== false);
      syncOrigins = neededOrigins(
        targets.includes('webdav') ? sync.url : undefined,
        server ? rooms.server!.url : undefined,
        false,
      );
    });
  void readOrigins();
  syncSetting.watch(() => void readOrigins());
  serverSetting.watch(() => void readOrigins());

  /** The page texts need access to all pages; the browser asks when this is switched on. */
  async function changePageText(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    if (input.checked) {
      const granted = await browser.permissions
        .request(pageTextAccess())
        // ignore: refused counts as not granted: the switch stays off.
        .catch(() => false);
      if (!granted) {
        input.checked = false;
        return;
      }
      pageTextBlocked = false;
      void save(searchPageTextSetting.setValue((searchPageText = true)));
    } else {
      // Saved first: switching off never waits on the browser's answers below (a question
      // that stays open, a call it refuses).
      void save(searchPageTextSetting.setValue((searchPageText = false)));
      // The storage and the server keep their own access: asked for in this click
      // (granted at once), so that taking back all pages does not take theirs along.
      await requestQuietly((access) => browser.permissions.request(access), {
        origins: syncOrigins,
      });
      // ignore: not removed: the access stays until it is switched off again.
      await browser.permissions.remove(pageTextAccess()).catch(() => false);
      setTimeout(refreshPageTextUse, 500);
    }
  }

  /** The page search is on, the access missing: asked for again in this click. */
  async function allowPageTextAgain() {
    const granted = await browser.permissions
      .request(pageTextAccess())
      // ignore: refused counts as not granted: the notice stays.
      .catch(() => false);
    pageTextBlocked = !granted;
  }
</script>

<p class="intro">{t.options.searchIntro}</p>
<label>
  <input
    type="checkbox"
    checked={searchWords}
    onchange={(event) =>
      save(searchWordsSetting.setValue((searchWords = event.currentTarget.checked)))}
  />
  {t.options.searchWords}
  <span class="hint">{t.options.searchWordsHint}</span>
  <DefaultHint setting="searchWords" />
</label>
<label>
  <input type="checkbox" checked={searchPageText} onchange={changePageText} />
  {t.options.searchPageText}
  <span class="hint">
    {t.options.searchPageTextHint}{#if pageTextUse && pageTextUse.pages > 0}
      {` ${t.options.searchPageTextUse(
        pageTextUse.pages,
        Math.max(0.1, Math.round(pageTextUse.bytes / 100_000) / 10),
      )}`}{/if}
  </span>
  <DefaultHint setting="searchPageText" />
</label>
{#if searchPageText && pageTextBlocked}
  <p class="hint error">
    {t.options.searchPageTextBlocked}
    <button type="button" onclick={() => void allowPageTextAgain()}>
      {t.options.searchPageTextAllow}
    </button>
  </p>
{/if}

<style>
  .intro {
    margin: 0 0 0.6rem;
  }
</style>
