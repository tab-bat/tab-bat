<script lang="ts">
  import { untrack } from 'svelte';
  import {
    BIG_TREE_SIZES,
    placeRows,
    type BigTreeSize,
    type DevBackupDone,
    type InsideView,
    type PlaceRow,
  } from '@/lib/dev-menu';
  import { diagnosticsFileName, type DiagnosticsFile } from '@/lib/diagnostics';
  import { downloadJson } from '@/lib/download';
  import { explainError } from '@/lib/errors';
  import { intlLocale, t } from '@/lib/i18n';
  import { LAB_IDS } from '@/lib/labs';
  import type { DevMenuMessage, SettingsAnswer } from '@/lib/messages';
  import {
    milestoneBefore,
    milestoneOf,
    pendingRange,
    rangeChoices,
    rangeFits,
    rangePending,
    withSamples,
  } from '@/lib/news';
  import {
    containerOfferAnsweredSetting,
    devMenuSetting,
    devNewsSamplesSetting,
    devTestListSetting,
    listsSetting,
    newsPendingSetting,
    nextOnCloseKnownSetting,
    serverSetting,
    syncSetting,
    syncStatusSetting,
    syncTargets,
    type SyncTarget,
  } from '@/lib/settings';
  import type { ListInfo } from '@/lib/tree/lists';
  import { showTreeWindow } from '@/lib/tree-window';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { isDevBuild } from '@/lib/version';
  import Section from '../Section.svelte';
  import Labs from '../parts/Labs.svelte';
  import { save } from '../parts/save.svelte';
  import { setupAgain } from '../setup-again';

  /**
   * The hidden developer menu (decision 0021): what otherwise needs a real update, a failing
   * storage location or days of waiting. Nothing here shows more than the settings do; what
   * changes data asks first.
   */
  const devBuild = isDevBuild();
  const version = browser.runtime.getManifest().version;

  async function ask<T>(request: DevMenuMessage): Promise<T> {
    const reply = (await browser.runtime.sendMessage(request)) as SettingsAnswer<T> | undefined;
    if (!reply) throw new Error(t.options.syncNotRunning);
    if (!reply.ok) throw new Error(reply.error);
    return reply.value;
  }

  /** Runs a step and says how it went in its section's status line. */
  async function run(say: (text: string) => void, step: () => Promise<string>) {
    try {
      say(await step());
    } catch (error) {
      say(explainError(error));
    }
  }

  const time = (at: number | undefined) =>
    at === undefined ? t.devMenu.never : new Date(at).toLocaleString(intlLocale());

  // --- What is new ------------------------------------------------------------------------

  let samples = $state(false);
  void devNewsSamplesSetting.getValue().then((value) => (samples = value === true));
  $effect(() => devNewsSamplesSetting.watch((value) => (samples = value === true)));
  const choices = $derived(
    rangeChoices(withSamples(t.news.milestones, t.devMenu.sampleNews, samples)),
  );
  let from = $state('');
  let to = $state('');
  // The oldest and the newest, at first and again when the samples come or go.
  $effect(() => {
    const now = choices;
    untrack(() => {
      from = now[0] ?? '';
      to = now.at(-1) ?? '';
    });
  });
  const fits = $derived(rangeFits(from, to));
  let waiting = $state<string | null>(null);
  void newsPendingSetting.getValue().then((value) => (waiting = value));
  $effect(() => newsPendingSetting.watch((value) => (waiting = value)));
  const waitingText = $derived.by(() => {
    const range = pendingRange(waiting);
    if (!range) return t.devMenu.newsNothingWaiting;
    return t.devMenu.newsWaiting(
      milestoneOf(range.from) ?? range.from,
      milestoneOf(range.until ?? version) ?? version,
    );
  });
  const before = milestoneBefore(version);
  let newsNote = $state('');

  async function showNews(value: string) {
    await run(
      (text) => (newsNote = text),
      async () => {
        await newsPendingSetting.setValue(value);
        await showTreeWindow();
        return t.devMenu.newsSet;
      },
    );
  }

  // --- Setup and hints --------------------------------------------------------------------

  let setupNote = $state('');
  function runSetup() {
    void run(
      (text) => (setupNote = text),
      async () => {
        await setupAgain();
        return '';
      },
    );
  }
  function hintsAgain() {
    void run(
      (text) => (setupNote = text),
      async () => {
        await containerOfferAnsweredSetting.setValue(false);
        await nextOnCloseKnownSetting.setValue(false);
        return t.devMenu.hintsDone;
      },
    );
  }

  // --- Sync -------------------------------------------------------------------------------

  let rows = $state<PlaceRow[]>([]);
  async function readPlaces() {
    const settings = await syncSetting.getValue();
    const server = (await serverSetting.getValue()).server;
    const places: (SyncTarget | 'server')[] = [
      ...syncTargets(settings),
      ...(server && server.enabled !== false ? (['server'] as const) : []),
    ];
    rows = placeRows(await syncStatusSetting.getValue(), places);
  }
  void readPlaces();
  $effect(() => syncStatusSetting.watch(() => void readPlaces()));
  let syncNote = $state('');

  function syncNow() {
    void run(
      (text) => (syncNote = text),
      async () => {
        await browser.runtime.sendMessage({ type: 'sync-now' });
        return t.devMenu.syncStarted;
      },
    );
  }

  function failOnce(place: SyncTarget | 'server') {
    void run(
      (text) => (syncNote = text),
      async () => {
        await ask({ type: 'dev-fail-round', place });
        return t.devMenu.failStarted(t.devMenu.placeNames[place]);
      },
    );
  }

  // --- Backups ----------------------------------------------------------------------------

  let backupNote = $state('');
  function backup(kind: 'automatic' | 'update') {
    void run(
      (text) => (backupNote = text),
      async () => {
        const done = await ask<DevBackupDone>({ type: 'dev-backup', kind });
        return done.stored ? t.devMenu.backupStored(done.count) : t.devMenu.backupNothing;
      },
    );
  }

  // --- Look inside ------------------------------------------------------------------------

  let lists = $state<ListInfo[]>([]);
  void listsSetting.getValue().then((value) => (lists = value));
  $effect(() => listsSetting.watch((value) => (lists = value)));
  const listName = (id: string) => {
    const list = lists.find((candidate) => candidate.id === id);
    const name = list?.name || t.options.listMain;
    return list?.private ? `${name} ${t.devMenu.privateMark}` : name;
  };
  let inside = $state<InsideView | undefined>();
  let insideNote = $state('');
  const size = (bytes: number) =>
    `${(bytes / 1024).toLocaleString(intlLocale(), { maximumFractionDigits: 1 })} KB`;

  function count() {
    void run(
      (text) => (insideNote = text),
      async () => {
        inside = await ask<InsideView>({ type: 'dev-inside' });
        return '';
      },
    );
  }
  function saveLog() {
    void run(
      (text) => (insideNote = text),
      async () => {
        const file = await ask<DiagnosticsFile>({ type: 'dev-diagnostics' });
        downloadJson(file, diagnosticsFileName(file.createdAt));
        return '';
      },
    );
  }

  // --- Big trees --------------------------------------------------------------------------

  let testList = $state<string | null>(null);
  void devTestListSetting.getValue().then((value) => (testList = value));
  $effect(() => devTestListSetting.watch((value) => (testList = value)));
  let bigNote = $state('');
  let bigBusy = $state(false);

  async function fill(size: BigTreeSize) {
    const yes = await confirmAction({
      title: t.devMenu.bigFillTitle,
      text: t.devMenu.bigFillText,
      action: t.devMenu.bigFillAction,
    });
    if (!yes) return;
    bigBusy = true;
    await run(
      (text) => (bigNote = text),
      async () => {
        await ask({ type: 'dev-big-tree', size });
        return t.devMenu.bigFilled;
      },
    );
    bigBusy = false;
  }

  async function removeTestList() {
    const yes = await confirmAction({
      title: t.devMenu.bigRemoveTitle,
      text: t.devMenu.bigRemoveText,
      action: t.devMenu.bigRemoveAction,
      danger: true,
    });
    if (!yes) return;
    bigBusy = true;
    await run(
      (text) => (bigNote = text),
      async () => {
        await ask({ type: 'dev-big-tree-remove' });
        return t.devMenu.bigRemoved;
      },
    );
    bigBusy = false;
  }

  // --- Hiding it --------------------------------------------------------------------------

  async function hide() {
    // The samples first: they belong to the menu and go with it.
    await devNewsSamplesSetting.setValue(false);
    await devMenuSetting.setValue(false);
    location.hash = 'settings';
  }
</script>

<p class="intro">{t.devMenu.intro}</p>

<Section id="dev-news" title={t.devMenu.newsHeading} initiallyOpen>
  <p class="hint">{t.devMenu.newsIntro}</p>
  <div class="row">
    <label class="field">
      {t.devMenu.newsFrom}
      <select bind:value={from}>
        {#each choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
      </select>
    </label>
    <label class="field">
      {t.devMenu.newsTo}
      <select bind:value={to}>
        {#each choices as choice (choice)}<option value={choice}>{choice}</option>{/each}
      </select>
    </label>
  </div>
  {#if !fits}<p class="hint">{t.devMenu.newsBadRange}</p>{/if}
  <label class="check">
    <input
      type="checkbox"
      checked={samples}
      aria-describedby="dev-news-samples-hint"
      onchange={(event) =>
        void save(devNewsSamplesSetting.setValue((samples = event.currentTarget.checked)))}
    />
    {t.devMenu.newsSamples}
  </label>
  <p class="hint" id="dev-news-samples-hint">{t.devMenu.newsSamplesHint}</p>
  <div class="actions">
    <button
      type="button"
      class="btn"
      disabled={!fits}
      onclick={() => void showNews(rangePending(from, to))}
    >
      {t.devMenu.newsShow}
    </button>
    {#if before}
      <button type="button" class="btn" onclick={() => void showNews(before)}>
        {t.devMenu.newsForget}
      </button>
    {/if}
    <button
      type="button"
      class="btn"
      disabled={waiting === null}
      onclick={() => void newsPendingSetting.setValue(null)}
    >
      {t.devMenu.newsClear}
    </button>
  </div>
  {#if before}<p class="hint">{t.devMenu.newsForgetHint}</p>{/if}
  <p class="hint waiting">{waitingText}</p>
  <p class="hint" role="status">{newsNote}</p>
</Section>

<Section id="dev-setup" title={t.devMenu.setupHeading} initiallyOpen>
  <div class="actions">
    <button type="button" class="btn" onclick={runSetup}>{t.options.setupAgain}</button>
    <button type="button" class="btn" onclick={hintsAgain}>{t.devMenu.hintsAgain}</button>
  </div>
  <p class="hint" role="status">{setupNote}</p>
</Section>

<Section id="dev-sync" title={t.devMenu.syncHeading} initiallyOpen>
  <div class="actions">
    <button type="button" class="btn" onclick={syncNow}>{t.options.syncNow}</button>
  </div>
  {#if rows.length === 0}
    <p class="hint">{t.devMenu.noPlaces}</p>
  {:else}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th scope="col">{t.devMenu.placeColumn}</th>
            <th scope="col">{t.devMenu.lastSync}</th>
            <th scope="col">{t.devMenu.lastBackup}</th>
            <th scope="col">{t.devMenu.failedAt}</th>
            <th scope="col">{t.devMenu.problem}</th>
            <th scope="col"><span class="visually-hidden">{t.devMenu.failOnce}</span></th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.place)}
            <tr>
              <th scope="row">{t.devMenu.placeNames[row.place]}</th>
              <td data-no-search>{time(row.lastSync)}</td>
              <td data-no-search>{time(row.lastBackup)}</td>
              <td data-no-search>{time(row.failedAt)}</td>
              <td data-no-search>
                {row.error ? explainError(row.error) : t.devMenu.never}
                {#if row.liveRefused}<br />{t.devMenu.liveRefused}{/if}
              </td>
              <td>
                <button
                  type="button"
                  class="btn"
                  aria-label="{t.devMenu.failOnce}: {t.devMenu.placeNames[row.place]}"
                  onclick={() => failOnce(row.place)}
                >
                  {t.devMenu.failOnce}
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="hint">{t.devMenu.failHint}</p>
  {/if}
  <p class="hint" role="status">{syncNote}</p>
</Section>

<Section id="dev-backups" title={t.devMenu.backupsHeading} initiallyOpen>
  <div class="actions">
    <button type="button" class="btn" onclick={() => backup('automatic')}>
      {t.devMenu.backupNow}
    </button>
    <button type="button" class="btn" onclick={() => backup('update')}>
      {t.devMenu.updateBackup}
    </button>
  </div>
  <p class="hint" role="status">{backupNote}</p>
</Section>

<Section id="dev-inside" title={t.devMenu.insideHeading} initiallyOpen>
  <div class="actions">
    <button type="button" class="btn" onclick={count}>{t.devMenu.insideCount}</button>
    <button type="button" class="btn" onclick={saveLog}>{t.devMenu.saveLog}</button>
  </div>
  {#if inside}
    <div class="table" data-no-search>
      <table class="lists">
        <thead>
          <tr>
            <th scope="col">{t.devMenu.listColumn}</th>
            <th scope="col">{t.devMenu.windows}</th>
            <th scope="col">{t.devMenu.tabs}</th>
            <th scope="col">{t.devMenu.entries}</th>
          </tr>
        </thead>
        <tbody>
          {#each inside.lists as list (list.listId)}
            <tr>
              <th scope="row">{listName(list.listId)}</th>
              <td>{list.windows}</td>
              <td>{list.tabs}</td>
              <td>{list.entries}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="hint">{t.devMenu.insideNote}</p>
    <div class="table">
      <table class="parts">
        <thead>
          <tr>
            <th scope="col">{t.devMenu.partColumn}</th>
            <th scope="col">{t.devMenu.records}</th>
            <th scope="col">{t.devMenu.size}</th>
          </tr>
        </thead>
        <tbody>
          {#each inside.parts as part (part.part)}
            <tr>
              <th scope="row">{part.part}</th>
              <td>{part.records}</td>
              <td>{size(part.bytes)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="hint">{t.devMenu.logEntries(inside.logEntries)}</p>
  {/if}
  <p class="hint" role="status">{insideNote}</p>
</Section>

<Section id="dev-big-tree" title={t.devMenu.bigHeading} initiallyOpen>
  <p class="hint">{t.devMenu.bigIntro}</p>
  <div class="actions">
    {#each Object.entries(BIG_TREE_SIZES) as [size, { windows, tabs }] (size)}
      <button
        type="button"
        class="btn"
        disabled={bigBusy || testList !== null}
        onclick={() => void fill(size as BigTreeSize)}
      >
        {t.devMenu.bigFill(windows, tabs)}
      </button>
    {/each}
    <button
      type="button"
      class="btn btn-danger"
      disabled={bigBusy || testList === null}
      onclick={() => void removeTestList()}
    >
      {t.devMenu.bigRemove}
    </button>
  </div>
  <p class="hint" role="status">{bigNote}</p>
</Section>

<Section id="dev-labs" title={t.options.labs} initiallyOpen>
  {#if LAB_IDS.length > 0}
    <Labs />
  {:else}
    <p class="hint">{t.devMenu.labsNone}</p>
  {/if}
</Section>

<div class="hide">
  <button type="button" class="btn" onclick={() => void hide()} disabled={devBuild}>
    {t.devMenu.hide}
  </button>
  <p class="hint">{devBuild ? t.devMenu.devBuild : t.devMenu.hideHint}</p>
</div>

<style>
  .intro {
    margin: 0 0 0.6rem;
  }

  .row,
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    align-items: end;
    margin: 0.4rem 0;
  }

  .table {
    overflow-x: auto;
  }

  .check {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    min-height: 24px;
    margin: 0.4rem 0 0;
  }

  table {
    border-collapse: collapse;
    margin: 0.4rem 0;
  }

  th,
  td {
    padding: 0.2rem 0.6rem 0.2rem 0;
    text-align: left;
    vertical-align: top;
  }

  .lists td,
  .parts td {
    text-align: right;
  }

  .hide {
    margin-top: 1.5rem;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
