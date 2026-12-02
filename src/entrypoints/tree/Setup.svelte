<script lang="ts">
  import { t } from '@/lib/i18n';
  import { LANGUAGE_NAMES, LOCALES, localeFor, uiLanguage } from '@/lib/i18n/locale';
  import { openOptions } from '@/lib/options-link';
  import { browserFeatures, isFirefox } from '@/lib/platform';
  import { isDefaultValue, type DefaultedSetting } from '@/lib/setting-defaults';
  import {
    arrangeTabStripSetting,
    autostartSetting,
    clickModeSetting,
    dockModeSetting,
    languageSetting,
    newTabBelowSetting,
    partialWindowSetting,
    quickListPopupSetting,
    setupPendingSetting,
    type ClickMode,
    type DockMode,
    type LanguageChoice,
    type PartialWindowMode,
  } from '@/lib/settings';
  import { localFoldersSupported } from '@/lib/sync/local-folder';
  import { hasContainerTabs } from '@/lib/tree/container';
  import { COMMANDS } from '@/lib/tree-window';
  import DockImage from '../options/DockImage.svelte';
  import { boundKeys, readBoundKeys } from '../options/parts/command-keys.svelte';
  import ImportDialog from './ImportDialog.svelte';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * The setup in five steps, at the top of Tab-Bat after installing, or when asked for in
   * the settings: how Tab-Bat works, where it lives, how it behaves, the tab strip, and
   * hints to finish. Each choice applies at once and shows what is set now, with the
   * default marked; skipping leaves everything as it is.
   */
  let { client }: { client: TreeClient } = $props();

  let pending = $state(false);
  void setupPendingSetting.getValue().then((value) => (pending = value));
  setupPendingSetting.watch((value) => {
    pending = value;
    if (value) step = 0;
  });

  let language = $state<LanguageChoice>(languageSetting.fallback);
  let autostart = $state(autostartSetting.fallback);
  let dockMode = $state<DockMode>(dockModeSetting.fallback);
  let quickList = $state(quickListPopupSetting.fallback);
  let clickMode = $state<ClickMode>(clickModeSetting.fallback);
  let partialWindow = $state<PartialWindowMode>(partialWindowSetting.fallback);
  let newTabBelow = $state(newTabBelowSetting.fallback);
  let arrangeTabStrip = $state(arrangeTabStripSetting.fallback);
  void languageSetting.getValue().then((v) => (language = v));
  void autostartSetting.getValue().then((v) => (autostart = v));
  void dockModeSetting.getValue().then((v) => (dockMode = v));
  void quickListPopupSetting.getValue().then((v) => (quickList = v));
  quickListPopupSetting.watch((v) => (quickList = v));
  void clickModeSetting.getValue().then((v) => (clickMode = v));
  void partialWindowSetting.getValue().then((v) => (partialWindow = v));
  void newTabBelowSetting.getValue().then((v) => (newTabBelow = v));
  void arrangeTabStripSetting.getValue().then((v) => (arrangeTabStrip = v));

  const browserLocale = localeFor(uiLanguage());
  /** Docking needs the screens' sizes: Chrome only. */
  const canDock = Boolean(browser.system?.display);
  /** Chrome's side panel, Firefox's sidebar, or neither (some Chromium browsers). */
  const panel = browserFeatures(browser).panel;
  // The side panel's key as bound here (the user may have changed or cleared it).
  readBoundKeys();
  const panelKey = $derived(boundKeys.keys?.[COMMANDS.sidePanel] ?? '');

  /** Whether the browser lets Tab-Bat see private windows; unknown shows no hint. */
  let privateAllowed = $state<boolean | undefined>();
  void browser.extension
    .isAllowedIncognitoAccess()
    .then((allowed) => (privateAllowed = allowed))
    // ignore: unknown: the hint about private windows is left out.
    .catch(() => undefined);

  /**
   * Firefox: the hint at the container setting, only while tabs in containers exist and
   * the setting is off (its permission is the switch, see Containers.svelte).
   */
  let containersOn = $state(true);
  if (isFirefox) {
    void browser.permissions
      .contains({ permissions: ['cookies'] })
      .then((on) => (containersOn = on))
      // ignore: unknown: the hint is left out.
      .catch(() => undefined);
  }
  // Not while the tree's one-time offer says the same at the bottom (container-offer.ts).
  const containerHint = $derived(
    isFirefox &&
      !containersOn &&
      client.notice !== t.tree.containersOffer &&
      hasContainerTabs(client.nodes.values()),
  );

  const steps = ['intro', 'place', 'behave', 'strip', 'end'] as const;
  let step = $state(0);
  const current = $derived(steps[step]);

  const finish = () => void setupPendingSetting.setValue(false);

  // Importing from Tabs Outliner right from the last step.
  let fileInput = $state<HTMLInputElement>();
  let importDialog = $state<ImportDialog>();
  async function chosen() {
    const file = fileInput?.files?.[0];
    if (fileInput) fileInput.value = '';
    if (file) await importDialog?.open(file);
  }
</script>

<!-- One choice: its radio, label, the "Default" mark and a hint below. -->
{#snippet choice(
  name: string,
  checked: boolean,
  label: string,
  hint: string,
  setting: DefaultedSetting,
  value: unknown,
  choose: () => void,
)}
  <label class="choice">
    <input type="radio" {name} {checked} onchange={choose} />
    <span>
      {label}{#if isDefaultValue(setting, value)}<span class="caption">
          {t.options.defaultMark}
        </span>{/if}
      {#if hint}<span class="hint">{hint}</span>{/if}
    </span>
  </label>
{/snippet}

{#if pending && client.loaded}
  <section class="setup" aria-labelledby="setup-title">
    <header>
      <h2 id="setup-title">{t.setup.title}</h2>
      <span class="step">{t.setup.step(step + 1, steps.length)}</span>
    </header>

    {#if current === 'intro'}
      <h3>{t.setup.introTitle}</h3>
      <p>{t.setup.introText}</p>
      <dl class="states">
        <dt>{t.help.open}</dt>
        <dd>{t.setup.introOpen}</dd>
        <dt>{t.help.saved}</dt>
        <dd>{t.setup.introSaved}</dd>
        <dt>{t.help.archive}</dt>
        <dd>{t.setup.introArchive}</dd>
      </dl>
      <div class="language">
        <!-- Changing it reloads Tab-Bat in the new language, back at this step. -->
        <label>
          {t.options.language}
          <select
            value={language}
            onchange={(event) =>
              void languageSetting.setValue(event.currentTarget.value as LanguageChoice)}
          >
            <option value="browser">
              {t.options.languageBrowser(LANGUAGE_NAMES[browserLocale])}
            </option>
            {#each LOCALES as code (code)}
              <option value={code}>{LANGUAGE_NAMES[code]}</option>
            {/each}
          </select>
        </label>
        <span class="hint">{t.setup.introMore}</span>
      </div>
    {:else if current === 'place'}
      <h3>{t.setup.placeTitle}</h3>
      {#if panel === 'none'}
        <!-- No side panel for extensions in this browser: only the window's start. -->
        <label class="choice">
          <input
            type="checkbox"
            checked={autostart}
            onchange={(event) =>
              void autostartSetting.setValue((autostart = event.currentTarget.checked))}
          />
          <span>{t.setup.autostart}</span>
        </label>
      {:else}
        {@render choice(
          'setup-place',
          autostart,
          t.setup.placeWindow,
          t.setup.placeWindowHint,
          'autostart',
          true,
          () => void autostartSetting.setValue((autostart = true)),
        )}
      {/if}
      {#if canDock && (autostart || panel === 'none')}
        <fieldset class="dock">
          <legend>{t.options.dockHeading}</legend>
          {#each ['off', 'tree', 'all'] as const as value (value)}
            <label class="dock-choice">
              <span>
                <input
                  type="radio"
                  name="setup-dock"
                  checked={dockMode === value}
                  onchange={() => void dockModeSetting.setValue((dockMode = value))}
                />
                {t.options.dockModes[value]}{#if isDefaultValue('dockMode', value)}<span
                    class="caption"
                  >
                    {t.options.defaultMark}
                  </span>{/if}
              </span>
              <DockImage mode={value} />
            </label>
          {/each}
        </fieldset>
      {/if}
      {#if panel !== 'none'}
        {@render choice(
          'setup-place',
          !autostart,
          panel === 'sidebar' ? t.setup.placeSidebar : t.setup.placePanel,
          t.setup.placePanelHow(quickList, panelKey, panel === 'sidebar'),
          'autostart',
          false,
          () => void autostartSetting.setValue((autostart = false)),
        )}
        {#if !autostart}
          <p class="hint indent">{t.setup.placePanelWindow}</p>
        {/if}
      {/if}
    {:else if current === 'behave'}
      <h3>{t.setup.behaveTitle}</h3>
      <fieldset>
        <legend>{t.setup.clickLegend}</legend>
        {#each [['double', t.setup.clickDouble, t.setup.clickDoubleHint], ['single', t.setup.clickSingle, t.setup.clickSingleHint]] as const as [value, label, hint] (value)}
          {@render choice(
            'setup-click',
            clickMode === value,
            label,
            hint,
            'clickMode',
            value,
            () => void clickModeSetting.setValue((clickMode = value)),
          )}
        {/each}
      </fieldset>
      <fieldset>
        <legend>{t.options.partialLegend}</legend>
        {#each [['open-all', t.options.openAll, t.options.openAllHint], ['focus', t.options.focusOnly, t.options.focusOnlyHint]] as const as [value, label, hint] (value)}
          {@render choice(
            'setup-partial',
            partialWindow === value,
            label,
            hint,
            'partialWindow',
            value,
            () => void partialWindowSetting.setValue((partialWindow = value)),
          )}
        {/each}
      </fieldset>
    {:else if current === 'strip'}
      <h3>{t.setup.stripTitle}</h3>
      <fieldset>
        <legend>{t.options.newTabLegend}</legend>
        {#each [[true, t.options.newTabBelowChoice, t.options.newTabBelowHint], [false, t.options.newTabEndChoice, t.options.newTabEndHint]] as const as [value, label, hint] (label)}
          {@render choice(
            'setup-new-tab',
            newTabBelow === value,
            label,
            hint,
            'newTabBelow',
            value,
            () => void newTabBelowSetting.setValue((newTabBelow = value)),
          )}
        {/each}
      </fieldset>
      <fieldset>
        <legend>{t.setup.dragLegend}</legend>
        {#each [[true, t.setup.dragAlong, t.setup.dragAlongHint], [false, t.setup.dragStay, t.setup.dragStayHint]] as const as [value, label, hint] (label)}
          {@render choice(
            'setup-drag',
            arrangeTabStrip === value,
            label,
            hint,
            'arrangeTabStrip',
            value,
            () => void arrangeTabStripSetting.setValue((arrangeTabStrip = value)),
          )}
        {/each}
      </fieldset>
    {:else}
      <h3>{t.setup.endTitle}</h3>
      <p class="end">{t.setup.endText}</p>
      <div class="tip">
        <p><strong>{t.setup.importTitle}</strong> <span class="hint">{t.setup.importText}</span></p>
        <button class="btn" type="button" onclick={() => fileInput?.click()}>
          {t.setup.importButton}
        </button>
      </div>
      {#if privateAllowed !== undefined}
        <div class="tip">
          <p>
            <strong>{t.setup.privateTitle}</strong>
            <span class="hint">
              {privateAllowed ? t.setup.privateAllowed : t.setup.privateNotAllowed}
            </span>
          </p>
        </div>
      {/if}
      <div class="tip">
        <p>
          <strong>{t.setup.backupTitle}</strong>
          <span class="hint">{t.setup.backupText(localFoldersSupported())}</span>
        </p>
        <button class="btn" type="button" onclick={() => void openOptions('sync')}>
          {t.setup.backupButton}
        </button>
      </div>
      {#if containerHint}
        <div class="tip">
          <p>
            <strong>{t.setup.containersTitle}</strong>
            <span class="hint">{t.setup.containersText}</span>
            <button type="button" class="link" onclick={() => void openOptions('clicking')}>
              {t.setup.containersButton}
            </button>
          </p>
        </div>
      {/if}
    {/if}

    <footer>
      {#if current !== 'end'}
        <button type="button" class="link" onclick={finish}>{t.setup.skip}</button>
      {/if}
      <span class="spacer"></span>
      {#if step > 0}
        <button class="btn" type="button" onclick={() => (step -= 1)}>{t.setup.back}</button>
      {/if}
      {#if current === 'end'}
        <button type="button" class="btn btn-primary" onclick={finish}>{t.setup.done}</button>
      {:else}
        <button type="button" class="btn btn-primary" onclick={() => (step += 1)}>
          {t.setup.next}
        </button>
      {/if}
    </footer>
  </section>
  <input
    bind:this={fileInput}
    type="file"
    accept=".json,application/json,.html,.htm,text/html"
    hidden
    onchange={() => void chosen()}
  />
  <ImportDialog bind:this={importDialog} {client} />
{/if}

<style>
  .setup {
    /* In the sticky top of Tab-Bat: never out of sight; long steps scroll inside, and
       some of the tree stays in view below. */
    max-height: 60vh;
    overflow: auto;
    margin: 0.5rem 0.5rem 0.75rem;
    box-shadow: 0 4px 14px rgb(0 0 0 / 25%);
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--accent);
    border-radius: 8px;
    background: var(--bg-raised, var(--bg));
  }

  header {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 1.05rem;
  }

  h3 {
    margin: 0.6rem 0 0.4rem;
    font-size: 0.95rem;
  }

  .step,
  .hint {
    color: var(--text-muted);
    font-size: 0.88em;
  }

  .choice {
    display: flex;
    gap: 0.45rem;
    align-items: baseline;
    margin: 0.35rem 0;
    cursor: pointer;
  }

  .choice input {
    accent-color: var(--accent);
  }

  .choice .hint {
    display: block;
  }

  .tip {
    display: grid;
    gap: 0.3rem;
    justify-items: start;
    margin: 0.5rem 0;
  }

  .tip p {
    margin: 0;
  }

  .end {
    margin: 0 0 0.4rem;
  }

  /* Next and Skip stay in view while a long step scrolls (small window, zoom). */
  footer {
    position: sticky;
    bottom: -0.75rem;
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin: 0.75rem -0.85rem -0.75rem;
    padding: 0.5rem 0.85rem;
    border-top: 1px solid var(--border);
    background: var(--bg-raised, var(--bg));
  }

  .spacer {
    flex: 1;
  }

  button.link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-muted);
    text-decoration: underline;
    cursor: pointer;
  }

  /* The same caption as at a default choice on the settings page (DefaultChoice.svelte). */
  .caption {
    margin-left: 0.45rem;
    color: var(--text-muted);
    font-size: 0.7em;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  fieldset {
    margin: 0.4rem 0 0.6rem;
    padding: 0;
    border: 0;
  }

  legend {
    padding: 0;
    font-weight: 600;
  }

  /* Docking belongs to the own window: below it, the three as small pictures in a row. */
  .dock {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
    margin: 0 0 0.4rem 1.4rem;
  }

  .dock legend {
    margin-bottom: 0.2rem;
    color: var(--text-muted);
    font-size: 0.88em;
    font-weight: normal;
  }

  .dock-choice {
    display: grid;
    gap: 0.2rem;
    align-content: space-between;
    font-size: 0.88em;
    cursor: pointer;
  }

  .dock-choice input {
    accent-color: var(--accent);
  }

  .dock-choice :global(.dock-image) {
    width: 100%;
    height: auto;
  }

  .indent {
    margin: 0 0 0 1.4rem;
  }

  .language {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    align-items: center;
    justify-content: space-between;
  }

  .language label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  .states {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0 0 var(--space-2);
  }

  .states dt {
    font-weight: 600;
  }

  .states dd {
    margin: 0;
  }
</style>
