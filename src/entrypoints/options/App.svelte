<script lang="ts">
  import type { WindowLabelMode } from '@/lib/tree/labels';
  import Section from './Section.svelte';
  import More from './More.svelte';
  import SyncSettings from './SyncSettings.svelte';
  import ResetSettings from './ResetSettings.svelte';
  import Lists from './Lists.svelte';
  import Transfer from './Transfer.svelte';
  import Device from './Device.svelte';
  import { showTreeWindow } from '@/lib/tree-window';
  import { CHROME_SHORTCUTS_PAGE, isFirefox } from '@/lib/platform';
  import OptionImage from './OptionImage.svelte';
  import DockImage from './DockImage.svelte';
  import { pageTextSize } from '@/lib/page-text';
  import { LOCALES, localeFor, uiLanguage, type Locale } from '@/lib/i18n/locale';
  import {
    autostartSetting,
    clickModeSetting,
    windowLabelSetting,
    partialWindowSetting,
    moveIntoSavedSetting,
    privateMoveNoAskSetting,
    privateLeaveNoAskSetting,
    type MoveIntoSavedMode,
    dockModeSetting,
    quickListPopupSetting,
    downloadBackupSetting,
    downloadBackupKeepSetting,
    downloadBackupLastSetting,
    downloadBackupErrorSetting,
    setupPendingSetting,
    arrangeTabStripSetting,
    newTabBelowSetting,
    searchPageTextSetting,
    searchWordsSetting,
    motionSetting,
    type MotionChoice,
    privateCloseSetting,
    openWarningSetting,
    parseOpenWarning,
    MAX_OPEN_WARNING,
    themeSetting,
    BACKUP_INTERVALS,
    backupIntervalSetting,
    backupsKeptSetting,
    MAX_BACKUPS_KEPT,
    parseBackupsKept,
    type ClickMode,
    type DockMode,
    type PartialWindowMode,
    customColorsSetting,
    languageSetting,
    CLEANUP_AGES,
    CLEANUP_INTERVALS,
    cleanupAgeSetting,
    cleanupIntervalSetting,
    type LanguageChoice,
    type Theme,
    serverSetting,
    syncSetting,
    syncTargets,
    editValue,
    labsSetting,
  } from '@/lib/settings';
  import { LAB_IDS, LABS, labsOf, withLab, type LabId } from '@/lib/labs';
  import { neededOrigins, pageTextAccess, requestQuietly } from '@/lib/permissions';
  import { protection } from '@/lib/protection';
  import {
    activePreset,
    colorLabel,
    colorsOf,
    isMainPreset,
    MAIN_PRESETS,
    moreColorsInUse,
    presetLabel,
    THEME_COLORS,
    THEME_PRESETS,
    withColor,
    type CustomColors,
    type ThemeColor,
    type ThemePreset,
  } from '@/lib/themes';
  import { downloadJson, fileTimestamp } from '@/lib/download';
  import { exportFromBackground, leftOutOfExport } from '@/lib/export';
  import { when } from './time';
  import { countWindowsAndTabs, readSavedNodes } from '@/lib/storage/read';
  import Shortcuts from '../tree/Shortcuts.svelte';
  import { t } from '@/lib/i18n';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { COMMANDS } from '@/lib/tree-window';

  /** Each language by its own name, so that one finds it in any language. */
  const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', de: 'Deutsch' };
  const browserLocale = localeFor(uiLanguage());
  let language = $state<LanguageChoice>(languageSetting.fallback);
  void languageSetting.getValue().then((choice) => (language = choice));

  const version = browser.runtime.getManifest().version;

  let autostart = $state(autostartSetting.fallback);
  let openWarning = $state(openWarningSetting.fallback);
  void openWarningSetting.getValue().then((count) => (openWarning = count));
  openWarningSetting.watch((count) => (openWarning = count));

  async function changeOpenWarning(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const count = parseOpenWarning(input.value);
    if (count === undefined) {
      input.value = String(openWarning);
      return;
    }
    input.value = String(count);
    openWarning = count;
    await save(openWarningSetting.setValue(count));
  }
  let privateClose = $state(privateCloseSetting.fallback);
  void privateCloseSetting.getValue().then((mode) => (privateClose = mode));
  privateCloseSetting.watch((mode) => (privateClose = mode));
  /** Whether the browser lets Tab-Bat see private windows at all. */
  let privateAllowed = $state<boolean | undefined>();
  void browser.extension
    .isAllowedIncognitoAccess()
    .then((allowed) => (privateAllowed = allowed))
    // ignore: unknown: no hint about private windows is shown.
    .catch(() => undefined);
  let motion = $state<MotionChoice>(motionSetting.fallback);
  void motionSetting.getValue().then((value) => (motion = value));
  motionSetting.watch((value) => (motion = value));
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

  /** The page texts need access to all pages; the browser asks when this is switched on. */
  /**
   * The access the storage and the server use. Raw, a plain array: Chrome refuses Svelte's
   * state proxy in `permissions.request` (it throws at once, before any promise).
   */
  let syncOrigins = $state.raw<string[]>([]);
  /** Where copies go besides the browser, for what the backups protect against. */
  let places = $state({ localFolder: false, webdav: false, server: false });
  const readPlaces = () =>
    Promise.all([syncSetting.getValue(), serverSetting.getValue()]).then(([sync, rooms]) => {
      const targets = syncTargets(sync);
      const server = Boolean(rooms.server && rooms.server.enabled !== false);
      places = {
        localFolder: targets.includes('local'),
        webdav: targets.includes('webdav'),
        server,
      };
      syncOrigins = neededOrigins(
        targets.includes('webdav') ? sync.url : undefined,
        server ? rooms.server!.url : undefined,
        false,
      );
    });
  void readPlaces();
  syncSetting.watch(() => void readPlaces());
  serverSetting.watch(() => void readPlaces());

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

  // Docking; only where the browser tells the screens (Chrome).
  const canDock = Boolean(browser.system?.display);
  let dockMode = $state<DockMode>('off');
  void dockModeSetting.getValue().then((value) => (dockMode = value));
  dockModeSetting.watch((value) => (dockMode = value));

  // A backup into the download folder.
  let downloadBackup = $state<'off' | 'daily' | 'weekly'>('off');
  const covered = $derived(protection({ ...places, downloadBackup: downloadBackup !== 'off' }));
  let downloadBackupKeep = $state(10);
  /** The last download backup, and why the last try failed if it did. */
  let downloadBackupLast = $state<number | null>(null);
  let downloadBackupError = $state<string | null>(null);
  void downloadBackupLastSetting.getValue().then((value) => (downloadBackupLast = value));
  downloadBackupLastSetting.watch((value) => (downloadBackupLast = value));
  void downloadBackupErrorSetting.getValue().then((value) => (downloadBackupError = value));
  downloadBackupErrorSetting.watch((value) => (downloadBackupError = value));
  void downloadBackupSetting.getValue().then((value) => (downloadBackup = value));
  void downloadBackupKeepSetting.getValue().then((value) => (downloadBackupKeep = value));
  /** Switched on: the browser asks for the right to downloads, in this very click. */
  async function chooseDownloadBackup(select: HTMLSelectElement) {
    const value = select.value as 'off' | 'daily' | 'weekly';
    if (value !== 'off') {
      const granted = await browser.permissions
        .request({ permissions: ['downloads'] })
        // ignore: refused counts as not granted: the choice goes back.
        .catch(() => false);
      if (!granted) {
        select.value = downloadBackup;
        return;
      }
    }
    void save(downloadBackupSetting.setValue((downloadBackup = value)));
    // Off: the right to downloads goes back.
    if (value === 'off') {
      // ignore: not removed: the access stays, no download is made while off.
      await browser.permissions.remove({ permissions: ['downloads'] }).catch(() => false);
    }
  }

  /**
   * Firefox: saved tabs open in their container again. The permission is the switch: Firefox
   * wants `cookies` to pass a container to a new tab.
   */
  let containers = $state(false);
  if (isFirefox) {
    void browser.permissions
      .contains({ permissions: ['cookies'] })
      .then((on) => (containers = on))
      // ignore: unknown shows as off; switching it on asks again.
      .catch(() => undefined);
  }
  async function chooseContainers(input: HTMLInputElement) {
    const on = input.checked;
    const done = on
      ? // ignore: refused counts as not granted: the box goes back.
        await browser.permissions.request({ permissions: ['cookies'] }).catch(() => false)
      : // ignore: not given back: tabs keep opening in their containers; the box says so.
        await browser.permissions.remove({ permissions: ['cookies'] }).catch(() => false);
    containers = done ? on : !on;
    input.checked = containers;
  }

  let quickListPopup = $state(quickListPopupSetting.fallback);
  void quickListPopupSetting.getValue().then((popup) => (quickListPopup = popup));
  quickListPopupSetting.watch((popup) => (quickListPopup = popup));
  let arrangeTabStrip = $state(arrangeTabStripSetting.fallback);
  void arrangeTabStripSetting.getValue().then((on) => (arrangeTabStrip = on));
  arrangeTabStripSetting.watch((on) => (arrangeTabStrip = on));
  let newTabBelow = $state(newTabBelowSetting.fallback);
  void newTabBelowSetting.getValue().then((on) => (newTabBelow = on));
  newTabBelowSetting.watch((on) => (newTabBelow = on));
  // The key of "new tab, the other way": Chrome leaves Alt+Shift+T unset.
  let newTabOtherKey = $state<string | undefined>();
  void browser.commands
    ?.getAll()
    .then(
      (all) => (newTabOtherKey = all.find((c) => c.name === COMMANDS.newTabOther)?.shortcut || ''),
    );
  let clickMode = $state<ClickMode>(clickModeSetting.fallback);
  let windowLabel = $state<WindowLabelMode>(windowLabelSetting.fallback);
  void windowLabelSetting.getValue().then((mode) => (windowLabel = mode));
  windowLabelSetting.watch((mode) => (windowLabel = mode));
  let partialWindow = $state<PartialWindowMode>(partialWindowSetting.fallback);
  /** The question when a window goes between private and normal, off or on. */
  let privateMoveNoAsk = $state(false);
  void privateMoveNoAskSetting.getValue().then((value) => (privateMoveNoAsk = value));
  privateMoveNoAskSetting.watch((value) => (privateMoveNoAsk = value));
  /** The question when entries leave a private list, off or on. */
  let privateLeaveNoAsk = $state(false);
  void privateLeaveNoAskSetting.getValue().then((value) => (privateLeaveNoAsk = value));
  privateLeaveNoAskSetting.watch((value) => (privateLeaveNoAsk = value));
  let moveIntoSaved = $state<MoveIntoSavedMode>(moveIntoSavedSetting.fallback);
  void moveIntoSavedSetting.getValue().then((mode) => (moveIntoSaved = mode));
  moveIntoSavedSetting.watch((mode) => (moveIntoSaved = mode));
  let theme = $state<Theme>(themeSetting.fallback);
  let loaded = $state(false);
  /** Briefly confirms that a change was saved. */
  let saved = $state(false);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;

  void Promise.all([
    autostartSetting.getValue(),
    clickModeSetting.getValue(),
    partialWindowSetting.getValue(),
    themeSetting.getValue(),
  ]).then(([start, mode, partial, colors]) => {
    autostart = start;
    clickMode = mode;
    partialWindow = partial;
    theme = colors;
    loaded = true;
  });
  let cleanupInterval = $state(cleanupIntervalSetting.fallback);
  let cleanupAge = $state(cleanupAgeSetting.fallback);
  void cleanupIntervalSetting.getValue().then((days) => (cleanupInterval = days));
  void cleanupAgeSetting.getValue().then((days) => (cleanupAge = days));
  cleanupIntervalSetting.watch((days) => (cleanupInterval = days));
  cleanupAgeSetting.watch((days) => (cleanupAge = days));

  let backupInterval = $state(backupIntervalSetting.fallback);
  let backupsKept = $state(backupsKeptSetting.fallback);
  void backupIntervalSetting.getValue().then((minutes) => (backupInterval = minutes));
  void backupsKeptSetting.getValue().then((count) => (backupsKept = count));
  backupIntervalSetting.watch((minutes) => (backupInterval = minutes));
  backupsKeptSetting.watch((count) => (backupsKept = count));

  const intervalLabel = (minutes: number) =>
    minutes < 60
      ? t.options.everyMinutes(minutes)
      : minutes === 60
        ? t.options.hourly
        : minutes === 1440
          ? t.options.daily
          : t.options.everyHours(minutes / 60);

  async function changeBackupsKept(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const count = parseBackupsKept(input.value);
    if (count === undefined) {
      input.value = String(backupsKept);
      return;
    }
    input.value = String(count);
    backupsKept = count;
    await save(backupsKeptSetting.setValue(count));
  }

  // Follow changes made elsewhere, for example in a second settings tab.
  autostartSetting.watch((start) => (autostart = start));
  clickModeSetting.watch((mode) => (clickMode = mode));
  partialWindowSetting.watch((partial) => (partialWindow = partial));
  themeSetting.watch((colors) => (theme = colors));

  /** Colours the user changed, and whether the system is dark (for "like the system"). */
  let customColors = $state<CustomColors>(customColorsSetting.fallback);
  void customColorsSetting.getValue().then((colors) => (customColors = colors));
  customColorsSetting.watch((colors) => (customColors = colors));
  const darkScheme = matchMedia('(prefers-color-scheme: dark)');
  let systemDark = $state(darkScheme.matches);
  darkScheme.addEventListener('change', () => (systemDark = darkScheme.matches));

  /** The preset whose colours one edits: for "like the system" light or dark. */
  const editedPreset = $derived(activePreset(theme, systemDark));
  const editedColors = $derived(colorsOf(editedPreset, customColors));
  const hasChanges = (preset: ThemePreset) =>
    customColors[preset.id as keyof CustomColors] !== undefined;

  function setColor(key: ThemeColor, color: string) {
    customColors = withColor(customColors, editedPreset, key, color);
    void save(customColorsSetting.setValue($state.snapshot(customColors)));
  }

  function resetColors() {
    const next = { ...customColors };
    delete next[editedPreset.id as keyof CustomColors];
    customColors = next;
    void save(customColorsSetting.setValue(next));
  }

  // Labs: experiments, each on or off on this device.
  let labs = $state(labsOf(undefined));
  void labsSetting.getValue().then((value) => (labs = labsOf(value)));
  labsSetting.watch((value) => (labs = labsOf(value)));

  function setLab(id: LabId, on: boolean) {
    labs = { ...labs, [id]: on };
    void save(editValue(labsSetting, (now) => withLab(now, id, on)).then(() => undefined));
  }

  async function save(write: Promise<void>) {
    await write;
    saved = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (saved = false), 1500);
  }

  /** What "start over" reports after deleting. */
  let clearStatus = $state<string | undefined>();

  /** The export got no answer from the background (said under the button). */
  let exportFailed = $state(false);
  /** Private lists the export left out, as their key is not here (said under the button). */
  let exportLeftOut = $state(0);

  /** Saves the whole tree as a file, like "Export" in the tree window's menu. */
  async function exportAll() {
    // From the background: with the lists not loaded here, private ones sealed. No
    // answer: no file, never one from the database's plain nodes.
    const backup = await exportFromBackground();
    exportFailed = !backup;
    if (!backup) return;
    downloadJson(backup, `tab-bat-${fileTimestamp(new Date(backup.createdAt))}.json`);
    exportLeftOut = leftOutOfExport(backup);
  }

  /** Deletes all windows and tabs after asking; the tree window can undo it. */
  async function clearAll() {
    const { windows, tabs } = countWindowsAndTabs(await readSavedNodes());
    const ok = await confirmAction({
      title: t.options.confirmClearTitle,
      text: t.options.confirmClear(windows, tabs),
      action: t.options.confirmClearAction,
      danger: true,
    });
    if (!ok) return;
    clearStatus = t.options.deleting;
    await browser.runtime.sendMessage({ type: 'clear-all' });
    clearStatus = t.options.deleted;
  }
</script>

{#snippet swatch(preset: ThemePreset)}
  {@const colors = colorsOf(preset, customColors)}
  <span
    class="swatch"
    style:background={colors.bg}
    style:color={colors.text}
    style:border-color={colors.saved}
  >
    Aa
    <span class="dot" style:background={colors.accent}></span>
    <span class="dot" style:background={colors.open}></span>
    <span class="dot" style:background={colors.note}></span>
  </span>
{/snippet}

{#snippet themeChoice(preset: ThemePreset)}
  <label class="theme">
    <input
      type="radio"
      name="theme"
      checked={theme === preset.id}
      onchange={() => save(themeSetting.setValue((theme = preset.id as Theme)))}
    />
    {@render swatch(preset)}
    {hasChanges(preset) ? t.options.customized(presetLabel(preset.id)) : presetLabel(preset.id)}
  </label>
{/snippet}

<main class="settings">
  <header>
    <h1>{t.options.title}</h1>
    <span class="version">{version}</span>
    <span class="saved" class:visible={saved} role="status">{saved ? t.options.saved : ''}</span>
    <!-- The setup again: it shows at the top of Tab-Bat, with what is set now. -->
    <button
      type="button"
      class="setup"
      onclick={() => {
        void setupPendingSetting.setValue(true);
        void showTreeWindow();
      }}>{t.options.setupAgain}</button
    >
  </header>

  {#if loaded}
    <h2 class="group-title">{t.options.groupWorking}</h2>
    <Section id="usage" title={t.options.usage}>
      <fieldset>
        <legend>{t.options.openLegend}</legend>
        <label>
          <input
            type="radio"
            name="click-mode"
            checked={clickMode === 'double'}
            onchange={() => save(clickModeSetting.setValue((clickMode = 'double')))}
          />
          {t.options.doubleClick}
          <span class="hint">{t.options.doubleClickHint}</span>
        </label>
        <label>
          <input
            type="radio"
            name="click-mode"
            checked={clickMode === 'single'}
            onchange={() => save(clickModeSetting.setValue((clickMode = 'single')))}
          />
          {t.options.singleClick}
          <span class="hint">{t.options.singleClickHint}</span>
        </label>
      </fieldset>
      <fieldset>
        <legend>{t.options.partialLegend}</legend>
        <label>
          <input
            type="radio"
            name="partial-window"
            checked={partialWindow === 'open-all'}
            onchange={() => save(partialWindowSetting.setValue((partialWindow = 'open-all')))}
          />
          {t.options.openAll}
          <span class="hint">{t.options.openAllHint}</span>
        </label>
        <label>
          <input
            type="radio"
            name="partial-window"
            checked={partialWindow === 'focus'}
            onchange={() => save(partialWindowSetting.setValue((partialWindow = 'focus')))}
          />
          {t.options.focusOnly}
          <span class="hint">{t.options.focusOnlyHint}</span>
        </label>
      </fieldset>
      <label class="field">
        {t.options.openWarningLabel}
        <span class="control">
          <input
            type="number"
            min="0"
            max={MAX_OPEN_WARNING}
            value={openWarning}
            onchange={changeOpenWarning}
          />
          {t.options.openWarningUnit}
        </span>
        <span class="hint">{t.options.openWarningHint}</span>
      </label>
      <fieldset>
        <legend>{t.options.newTabLegend}</legend>
        {#each [true, false] as const as below (below)}
          <label>
            <input
              type="radio"
              name="new-tab"
              checked={newTabBelow === below}
              onchange={() => save(newTabBelowSetting.setValue((newTabBelow = below)))}
            />
            {below ? t.options.newTabBelowChoice : t.options.newTabEndChoice}
            <span class="hint">{below ? t.options.newTabBelowHint : t.options.newTabEndHint}</span>
            <OptionImage name={below ? 'new-tab-on' : 'new-tab-off'} />
          </label>
        {/each}
        {#if newTabOtherKey !== undefined}
          <p class="hint">
            {newTabOtherKey ? t.options.newTabOtherKey(newTabOtherKey) : t.options.newTabOtherUnset}
          </p>
          {#if !newTabOtherKey && !isFirefox}
            <!-- Extensions cannot link to the browser's shortcut page: the address to paste. -->
            <button
              class="btn"
              type="button"
              onclick={() => void navigator.clipboard.writeText(CHROME_SHORTCUTS_PAGE)}
              >{t.options.newTabCopyAddress}</button
            >
          {/if}
        {/if}
      </fieldset>
      <label>
        <input
          type="checkbox"
          checked={arrangeTabStrip}
          onchange={(event) =>
            save(arrangeTabStripSetting.setValue((arrangeTabStrip = event.currentTarget.checked)))}
        />
        {t.options.arrangeTabStrip}
        <span class="hint">{t.options.arrangeTabStripHint}</span>
      </label>
      {#if isFirefox}
        <label>
          <input
            type="checkbox"
            checked={containers}
            onchange={(event) => void chooseContainers(event.currentTarget)}
          />
          {t.options.containers}
          <span class="hint">{t.options.containersHint}</span>
        </label>
      {/if}
      <label>
        <input
          type="checkbox"
          checked={quickListPopup}
          onchange={(event) =>
            save(quickListPopupSetting.setValue((quickListPopup = event.currentTarget.checked)))}
        />
        {t.options.quickListPopup}
        <span class="hint">{t.options.quickListPopupOn}</span>
        <span class="hint">{t.options.quickListPopupOff}</span>
        <OptionImage name="quick-list" />
      </label>
      <fieldset>
        <legend>{t.options.moveIntoSavedLegend}</legend>
        <label>
          <input
            type="radio"
            name="move-into-saved"
            checked={moveIntoSaved === 'open-moved'}
            onchange={() => save(moveIntoSavedSetting.setValue((moveIntoSaved = 'open-moved')))}
          />
          {t.options.moveIntoSavedOpenMoved}
          <span class="hint">{t.options.moveIntoSavedOpenMovedHint}</span>
        </label>
        <label>
          <input
            type="radio"
            name="move-into-saved"
            checked={moveIntoSaved === 'open-all'}
            onchange={() => save(moveIntoSavedSetting.setValue((moveIntoSaved = 'open-all')))}
          />
          {t.options.moveIntoSavedOpenAll}
          <span class="hint">{t.options.moveIntoSavedOpenAllHint}</span>
        </label>
        <label>
          <input
            type="radio"
            name="move-into-saved"
            checked={moveIntoSaved === 'close'}
            onchange={() => save(moveIntoSavedSetting.setValue((moveIntoSaved = 'close')))}
          />
          {t.options.moveIntoSavedClose}
          <span class="hint">{t.options.moveIntoSavedCloseHint}</span>
        </label>
      </fieldset>
    </Section>

    <Section id="appearance" title={t.options.appearance}>
      <!-- Each choice with its picture, to see it before choosing. -->
      <fieldset>
        <legend>{t.options.windowLabel}</legend>
        {#each ['domains', 'favicons', 'active-tab'] as const as choice (choice)}
          <label>
            <input
              type="radio"
              name="window-label"
              checked={windowLabel === choice}
              onchange={() => save(windowLabelSetting.setValue((windowLabel = choice)))}
            />
            {t.options.windowLabelChoices[choice]}
            <OptionImage name={`window-label-${choice}`} />
          </label>
        {/each}
        <p class="hint">{t.options.windowLabelHint}</p>
      </fieldset>
      <label class="field">
        {t.options.motion}
        <select
          value={motion}
          onchange={(event) =>
            save(motionSetting.setValue((motion = event.currentTarget.value as MotionChoice)))}
        >
          {#each ['system', 'normal', 'short', 'off'] as const as choice (choice)}
            <option value={choice}>{t.options.motionChoices[choice]}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        {t.options.language}
        <select
          value={language}
          onchange={(event) =>
            save(languageSetting.setValue(event.currentTarget.value as LanguageChoice))}
        >
          <option value="browser">{t.options.languageBrowser(LANGUAGE_NAMES[browserLocale])}</option
          >
          {#each LOCALES as code (code)}
            <option value={code}>{LANGUAGE_NAMES[code]}</option>
          {/each}
        </select>
        <span class="hint">{t.options.languageHint}</span>
      </label>
      <fieldset>
        <legend>{t.options.colors}</legend>
        <div class="themes">
          <label class="theme">
            <input
              type="radio"
              name="theme"
              checked={theme === 'system'}
              onchange={() => save(themeSetting.setValue((theme = 'system')))}
            />
            <span class="pair">
              {@render swatch(THEME_PRESETS[0])}
              {@render swatch(THEME_PRESETS[1])}
            </span>
            {t.options.likeSystem}
          </label>
          <!-- Light and its high contrast side by side, below them dark and its high contrast. -->
          {#each MAIN_PRESETS as preset (preset.id)}
            {@render themeChoice(preset)}
          {/each}
        </div>
      </fieldset>

      <!-- The other presets and the editor: rarely changed after the first day. -->
      <div class="colors-more">
        <More label={t.options.moreColors} open={moreColorsInUse(theme, customColors)}>
          <div class="themes" role="group" aria-label={t.options.moreColors}>
            {#each THEME_PRESETS.filter((preset) => !isMainPreset(preset)) as preset (preset.id)}
              {@render themeChoice(preset)}
            {/each}
          </div>
          <details class="custom-colors">
            <summary>{t.options.customizeColors(presetLabel(editedPreset.id))}</summary>
            {#if theme === 'system'}
              <p class="hint-text">
                {systemDark
                  ? t.options.systemIsDark(presetLabel(editedPreset.id))
                  : t.options.systemIsLight(presetLabel(editedPreset.id))}
              </p>
            {/if}
            <div class="color-grid">
              {#each THEME_COLORS as color (color.key)}
                <label>
                  <input
                    type="color"
                    value={editedColors[color.key]}
                    oninput={(event) => setColor(color.key, event.currentTarget.value)}
                  />
                  {colorLabel(color.key)}
                  {#if editedColors[color.key] !== editedPreset.colors[color.key]}
                    <span class="changed">{t.options.changed}</span>
                  {/if}
                </label>
              {/each}
            </div>
            <button class="reset" disabled={!hasChanges(editedPreset)} onclick={resetColors}>
              {t.options.resetTo(presetLabel(editedPreset.id))}
            </button>
            <p class="hint-text">{t.options.mixedHint}</p>
          </details>
        </More>
      </div>
    </Section>

    <Section id="startup" title={t.options.startup}>
      <label>
        <input
          type="checkbox"
          checked={autostart}
          onchange={(event) =>
            save(autostartSetting.setValue((autostart = event.currentTarget.checked)))}
        />
        {t.options.autostart}
        <span class="hint">{t.options.autostartHint}</span>
      </label>
    </Section>

    {#if canDock}
      <Section id="dock" title={t.options.dockHeading}>
        <p class="intro">{t.options.dockIntro}</p>
        <fieldset>
          <legend class="visually-hidden">{t.options.dockHeading}</legend>
          {#each ['off', 'tree', 'all'] as const as value (value)}
            <label>
              <input
                type="radio"
                name="dock"
                checked={dockMode === value}
                onchange={() => save(dockModeSetting.setValue((dockMode = value)))}
              />
              {t.options.dockModes[value]}
              <span class="hint">{t.options.dockHints[value]}</span>
              <DockImage mode={value} />
            </label>
          {/each}
        </fieldset>
      </Section>
    {/if}

    <Section id="search" title={t.options.searchHeading}>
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
      </label>
      <label>
        <input type="checkbox" checked={searchPageText} onchange={changePageText} />
        {t.options.searchPageText}
        <span class="hint"
          >{t.options.searchPageTextHint}{#if pageTextUse && pageTextUse.pages > 0}
            {` ${t.options.searchPageTextUse(
              pageTextUse.pages,
              Math.max(0.1, Math.round(pageTextUse.bytes / 100_000) / 10),
            )}`}{/if}</span
        >
      </label>
      {#if searchPageText && pageTextBlocked}
        <p class="hint error">
          {t.options.searchPageTextBlocked}
          <button type="button" onclick={() => void allowPageTextAgain()}
            >{t.options.searchPageTextAllow}</button
          >
        </p>
      {/if}
    </Section>

    <h2 class="group-title">{t.options.groupLists}</h2>

    <Lists />

    <Section id="cleanup" title={t.options.cleanup}>
      <p class="intro">{t.options.cleanupIntro}</p>
      <label class="field">
        {t.options.cleanupSuggest}
        <select
          value={cleanupInterval}
          onchange={(event) => {
            cleanupInterval = Number(event.currentTarget.value);
            void save(cleanupIntervalSetting.setValue(cleanupInterval));
          }}
        >
          {#each CLEANUP_INTERVALS as days (days)}
            <option value={days}>{t.options.cleanupInterval(days)}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        {t.options.cleanupOldAfter}
        <select
          value={cleanupAge}
          onchange={(event) => {
            cleanupAge = Number(event.currentTarget.value);
            void save(cleanupAgeSetting.setValue(cleanupAge));
          }}
        >
          {#each CLEANUP_AGES as days (days)}
            <option value={days}>{t.options.cleanupAge(days)}</option>
          {/each}
        </select>
      </label>
    </Section>

    <Section id="private" title={t.options.privateHeading}>
      <p class="intro">
        {privateAllowed === false ? t.options.privateNotAllowed : t.options.privateIntro}
      </p>
      <label>
        <input
          type="checkbox"
          checked={privateClose === 'ask'}
          onchange={(event) =>
            save(
              privateCloseSetting.setValue(
                (privateClose = event.currentTarget.checked ? 'ask' : 'discard'),
              ),
            )}
        />
        {t.options.privateAsk}
        <span class="hint">{t.options.privateAskHint}</span>
      </label>
      <!-- "Understood, don't ask again" can be taken back here. -->
      <label>
        <input
          type="checkbox"
          checked={!privateMoveNoAsk}
          onchange={(event) =>
            save(
              privateMoveNoAskSetting.setValue((privateMoveNoAsk = !event.currentTarget.checked)),
            )}
        />
        {t.options.privateMoveAsk}
        <span class="hint">{t.options.privateMoveAskHint}</span>
      </label>
      <label>
        <input
          type="checkbox"
          checked={!privateLeaveNoAsk}
          onchange={(event) =>
            save(
              privateLeaveNoAskSetting.setValue((privateLeaveNoAsk = !event.currentTarget.checked)),
            )}
        />
        {t.options.privateLeaveAsk}
        <span class="hint">{t.options.privateLeaveAskHint}</span>
      </label>
    </Section>

    <h2 class="group-title">{t.options.groupData}</h2>

    <Section id="backups-local" title={t.options.backupHeading}>
      <p class="intro">{t.options.backupIntro}</p>
      <p class="intro">{t.options.backupIntroKept}</p>
      <!-- What all the ways of keeping copies add up to. -->
      <div class="protection">
        <p>{t.options.protectionLead}</p>
        <ul>
          {#each [[t.options.protectionMistake, covered.mistake], [t.options.protectionReinstall, covered.reinstall], [t.options.protectionDeviceLoss, covered.deviceLoss]] as const as [label, cover] (label)}
            <li class={cover}>
              <span class="mark" aria-hidden="true"
                >{cover === 'yes' ? '✓' : cover === 'maybe' ? '~' : '✗'}</span
              >
              <span
                >{label}{#if cover === 'maybe'}
                  <span class="hint">{t.options.protectionMaybe}</span>{/if}<span class="sr-only"
                  >: {cover === 'yes'
                    ? t.options.protectionYes
                    : cover === 'maybe'
                      ? t.options.protectionPartly
                      : t.options.protectionNo}</span
                ></span
              >
            </li>
          {/each}
        </ul>
      </div>
      <label class="field">
        {t.options.backUp}
        <select
          value={backupInterval}
          onchange={(event) => {
            backupInterval = Number(event.currentTarget.value);
            void save(backupIntervalSetting.setValue(backupInterval));
          }}
        >
          {#each BACKUP_INTERVALS as minutes (minutes)}
            <option value={minutes}>{intervalLabel(minutes)}</option>
          {/each}
        </select>
      </label>
      <label class="field">
        {t.options.keepBackupsLabel}
        <input
          type="number"
          min="1"
          max={MAX_BACKUPS_KEPT}
          value={backupsKept}
          onchange={changeBackupsKept}
        />
      </label>
      <p class="hint">{t.options.keepBackupsHint}</p>
      <!-- A file in the download folder now and then; asks for the right to it. -->
      <label class="field">
        {t.options.downloadBackup}
        <select
          value={downloadBackup}
          onchange={(event) => void chooseDownloadBackup(event.currentTarget)}
        >
          {#each ['off', 'daily', 'weekly'] as const as value (value)}
            <option {value}>{t.options.downloadBackupChoices[value]}</option>
          {/each}
        </select>
        <span class="hint">{t.options.downloadBackupHint}</span>
      </label>
      {#if downloadBackup !== 'off'}
        <!-- The last one, and why it failed if it did. -->
        <p class="hint" class:error={downloadBackupError !== null}>
          {downloadBackupError !== null
            ? t.options.downloadBackupError(downloadBackupError)
            : downloadBackupLast
              ? t.options.downloadBackupLast(when(downloadBackupLast))
              : t.options.downloadBackupNone}
        </p>
      {/if}
      {#if downloadBackup !== 'off'}
        <label class="field">
          {t.options.downloadBackupKeep}
          <input
            type="number"
            min="1"
            max="100"
            value={downloadBackupKeep}
            onchange={(event) => {
              const keep = Math.max(1, Math.min(100, Number(event.currentTarget.value) || 10));
              void save(downloadBackupKeepSetting.setValue((downloadBackupKeep = keep)));
            }}
          />
        </label>
      {/if}
      <div class="buttons">
        <button type="button" class="btn" onclick={exportAll}>{t.options.exportNow}</button>
      </div>
      {#if exportFailed}
        <p class="message error">{t.dialogs.exportFailed}</p>
      {:else if exportLeftOut > 0}
        <p class="message" role="status">{t.dialogs.exportLeftOut(exportLeftOut)}</p>
      {/if}
    </Section>
    <SyncSettings level={2} />
    <Device />
    <Transfer />

    <h2 class="group-title">{t.options.groupMore}</h2>

    <Section id="shortcuts" title={t.options.shortcuts}>
      <Shortcuts />
    </Section>
    <ResetSettings />
    <Section id="start-over" title={t.options.startOver} danger>
      <p class="intro">{t.options.startOverIntro}</p>
      <div class="danger-actions">
        <button class="btn" type="button" onclick={exportAll}>{t.options.exportFirst}</button>
        <button type="button" class="btn btn-danger" onclick={clearAll}
          >{t.options.deleteAll}</button
        >
      </div>
      {#if clearStatus}
        <p class="hint status" role="status">{clearStatus}</p>
      {/if}
    </Section>
    <!-- Last on the page: experiments, see decision 0069. -->
    <Section id="labs" title={t.options.labs}>
      <p class="intro">{t.options.labsIntro}</p>
      {#each LAB_IDS as id (id)}
        <label>
          <input
            type="checkbox"
            checked={labs[id]}
            onchange={(event) => setLab(id, event.currentTarget.checked)}
          />
          {t.options.labsNames[id]}
          <span class="hint"
            >{t.options.labsHints[id]}{LABS[id].default ? ` ${t.options.labsOnAtFirst}` : ''}</span
          >
        </label>
      {/each}
    </Section>
  {/if}
</main>
<AskDialog />

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  main {
    max-width: 46rem;
    margin: 0 auto;
    padding: 1.5rem 1rem 3rem;
  }

  header {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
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

  .version {
    color: var(--text-muted);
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

  .danger-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .status {
    margin: 0.6rem 0 0;
  }

  .intro {
    margin: 0 0 0.6rem;
  }

  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: 0.2rem 0.8rem;
  }

  /* The shown presets in pairs: light beside its high contrast, dark beside its own. */
  fieldset .themes {
    grid-template-columns: repeat(2, minmax(0, 15rem));
  }

  /* "Like the system" on a line of its own, above the pairs. */
  fieldset .themes > .theme:first-child {
    grid-column: 1 / -1;
  }

  .theme {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0.15rem 0;
  }

  .pair {
    display: inline-flex;
  }

  .pair .swatch:first-child {
    border-radius: 4px 0 0 4px;
  }

  .pair .swatch:last-child {
    border-left: 0;
    border-radius: 0 4px 4px 0;
  }

  .swatch {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 0.3rem;
    border: 1px solid;
    border-radius: 4px;
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.4rem;
  }

  .dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
  }

  .custom-colors summary {
    cursor: pointer;
  }

  .color-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
    gap: 0 1rem;
    margin: 0.4rem 0 0.6rem;
  }

  .color-grid label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.2rem 0;
  }

  input[type='color'] {
    width: 2.2rem;
    height: 1.5rem;
    padding: 0 2px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    cursor: pointer;
  }

  .changed {
    color: var(--text-muted);
    font-size: 0.85em;
  }

  .hint-text {
    margin: 0.4rem 0 0;
    color: var(--text-muted);
    font-size: 0.9em;
  }

  .reset {
    padding: 0.25rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-raised);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .reset:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  /* Between groups of sections. */
  /* The groups of sections: quiet titles that order, not compete. */
  .group-title {
    margin: 1.75rem 0 0.1rem;
    color: var(--text-muted);
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .group-title:first-of-type {
    margin-top: 0.5rem;
  }

  /* The first section of each group has no line above it. */
  .group-title + :global(section) {
    border-top: 0;
  }

  .protection {
    margin: 0 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    background: var(--bg-raised);
  }

  .protection p {
    margin: 0 0 var(--space-1);
  }

  .protection ul {
    margin: 0;
    padding: 0 0 0 var(--space-3);
    list-style: none;
  }

  .protection li {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
  }

  .protection .mark {
    width: 1rem;
    font-weight: 700;
    text-align: center;
  }

  .protection .yes .mark {
    color: var(--open);
  }

  .protection .maybe .mark {
    color: var(--favorite);
  }

  .protection .no .mark {
    color: var(--danger);
  }
</style>
