<script lang="ts">
  import { t } from '@/lib/i18n';
  import { openOptions } from '@/lib/options-link';
  import {
    autostartSetting,
    clickModeSetting,
    dockModeSetting,
    newTabBelowSetting,
    quickListPopupSetting,
    setupPendingSetting,
    themeSetting,
    windowLabelSetting,
    type ClickMode,
    type DockMode,
  } from '@/lib/settings';
  import type { WindowLabelMode } from '@/lib/tree/labels';
  import type { Theme } from '@/lib/themes';
  import OptionImage from '../options/OptionImage.svelte';
  import DockImage from '../options/DockImage.svelte';
  import ImportDialog from './ImportDialog.svelte';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * The setup in a few steps, at the top of Tab-Bat after installing, or when asked
   * for in the settings. Each choice applies at once and shows what is set now; skipping
   * leaves everything as it is.
   */
  let { client }: { client: TreeClient } = $props();

  let pending = $state(false);
  void setupPendingSetting.getValue().then((value) => (pending = value));
  setupPendingSetting.watch((value) => {
    pending = value;
    if (value) step = 0;
  });

  let clickMode = $state<ClickMode>(clickModeSetting.fallback);
  let windowLabel = $state<WindowLabelMode>(windowLabelSetting.fallback);
  let newTabBelow = $state(newTabBelowSetting.fallback);
  let autostart = $state(autostartSetting.fallback);
  let quickList = $state(quickListPopupSetting.fallback);
  let dockMode = $state<DockMode>(dockModeSetting.fallback);
  let theme = $state<Theme>(themeSetting.fallback);
  void clickModeSetting.getValue().then((v) => (clickMode = v));
  void windowLabelSetting.getValue().then((v) => (windowLabel = v));
  void newTabBelowSetting.getValue().then((v) => (newTabBelow = v));
  void autostartSetting.getValue().then((v) => (autostart = v));
  void quickListPopupSetting.getValue().then((v) => (quickList = v));
  void dockModeSetting.getValue().then((v) => (dockMode = v));
  void themeSetting.getValue().then((v) => (theme = v));

  const canDock = Boolean(browser.system?.display);
  // First what Tab-Bat does, then questions; Ctrl+T, a detail, near the end.
  const steps = [
    'intro',
    'click',
    'label',
    'start',
    ...(canDock ? ['dock'] : []),
    'theme',
    'new-tab',
    'end',
  ];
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
        <dd>{t.help.openText}</dd>
        <dt>{t.help.saved}</dt>
        <dd>{t.help.savedText(t.setup.introClick)}</dd>
        <dt>{t.help.archive}</dt>
        <dd>{t.help.archiveText}</dd>
      </dl>
      <p class="hint">{t.setup.introMore}</p>
    {:else if current === 'click'}
      <h3>{t.setup.clickTitle}</h3>
      {#each [['double', t.setup.clickDouble, t.setup.clickDoubleHint], ['single', t.setup.clickSingle, t.setup.clickSingleHint]] as const as [value, label, hint] (value)}
        <label class="choice">
          <input
            type="radio"
            name="setup-click"
            checked={clickMode === value}
            onchange={() => void clickModeSetting.setValue((clickMode = value))}
          />
          <span>{label}<span class="hint">{hint}</span></span>
        </label>
      {/each}
    {:else if current === 'label'}
      <h3>{t.setup.labelTitle}</h3>
      {#each ['domains', 'favicons', 'active-tab'] as const as value (value)}
        <label class="choice">
          <input
            type="radio"
            name="setup-label"
            checked={windowLabel === value}
            onchange={() => void windowLabelSetting.setValue((windowLabel = value))}
          />
          <span
            >{t.options.windowLabelChoices[value]}<OptionImage
              name={`window-label-${value}`}
            /></span
          >
        </label>
      {/each}
      <p class="hint">{t.setup.labelHint}</p>
    {:else if current === 'new-tab'}
      <h3>{t.setup.newTabTitle}</h3>
      {#each [[true, t.setup.newTabBelow, t.setup.newTabBelowHint], [false, t.setup.newTabEnd, t.setup.newTabEndHint]] as const as [value, label, hint] (label)}
        <label class="choice">
          <input
            type="radio"
            name="setup-new-tab"
            checked={newTabBelow === value}
            onchange={() => void newTabBelowSetting.setValue((newTabBelow = value))}
          />
          <span
            >{label}<span class="hint">{hint}</span><OptionImage
              name={value ? 'new-tab-on' : 'new-tab-off'}
            /></span
          >
        </label>
      {/each}
    {:else if current === 'start'}
      <h3>{t.setup.startTitle}</h3>
      <label class="choice">
        <input
          type="checkbox"
          checked={autostart}
          onchange={(event) =>
            void autostartSetting.setValue((autostart = event.currentTarget.checked))}
        />
        <span>{t.setup.autostart}</span>
      </label>
      <label class="choice">
        <input
          type="checkbox"
          checked={quickList}
          onchange={(event) =>
            void quickListPopupSetting.setValue((quickList = event.currentTarget.checked))}
        />
        <span>{t.setup.quickList}<span class="hint">{t.setup.quickListHint}</span></span>
      </label>
      <OptionImage name="quick-list" />
    {:else if current === 'dock'}
      <h3>{t.setup.dockTitle}</h3>
      {#each ['off', 'tree', 'all'] as const as value (value)}
        <label class="choice">
          <input
            type="radio"
            name="setup-dock"
            checked={dockMode === value}
            onchange={() => void dockModeSetting.setValue((dockMode = value))}
          />
          <span
            >{t.options.dockModes[value]}<span class="hint">{t.options.dockHints[value]}</span
            ><DockImage mode={value} /></span
          >
        </label>
      {/each}
    {:else if current === 'theme'}
      <h3>{t.setup.themeTitle}</h3>
      {#each [['system', t.setup.themeSystem], ['light', t.setup.themeLight], ['dark', t.setup.themeDark]] as const as [value, label] (value)}
        <label class="choice">
          <input
            type="radio"
            name="setup-theme"
            checked={theme === value}
            onchange={() => void themeSetting.setValue((theme = value))}
          />
          <span>{label}</span>
        </label>
      {/each}
      <p class="hint">{t.setup.themeMore}</p>
    {:else}
      <h3>{t.setup.endTitle}</h3>
      <p>{t.setup.endText}</p>
      <div class="tip">
        <strong>{t.setup.importTitle}</strong>
        <span class="hint">{t.setup.importText}</span>
        <button class="btn" type="button" onclick={() => fileInput?.click()}
          >{t.setup.importButton}</button
        >
      </div>
      <div class="tip">
        <strong>{t.setup.backupTitle}</strong>
        <span class="hint">{t.setup.backupText}</span>
        <button class="btn" type="button" onclick={() => void openOptions('sync')}
          >{t.setup.backupButton}</button
        >
      </div>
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
        <button type="button" class="btn btn-primary" onclick={() => (step += 1)}
          >{t.setup.next}</button
        >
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
    gap: 0.2rem;
    justify-items: start;
    margin: 0.6rem 0;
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
  }

  /* The pictures: the one for the colours of the page. */
  .setup :global(.option-image) {
    display: block;
    margin: 0.5rem 0;
  }

  .setup :global(.option-image img) {
    display: block;
    max-width: 100%;
    border: 1px solid var(--border);
    border-radius: 6px;
  }

  :global(:root:not([data-theme='dark'])) .setup :global(.option-image img.dark),
  :global(:root[data-theme='dark']) .setup :global(.option-image img.light) {
    display: none;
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
