<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { HelpPart as TextPart } from '@/lib/i18n/messages/help';
  import { shownHelpParts, type HelpPart } from '@/lib/help-links';
  import { LAB_IDS } from '@/lib/labs';
  import { isFirefox } from '@/lib/platform';
  import Icon from './Icon.svelte';
  import Shortcuts from './Shortcuts.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  let dialog: HTMLDialogElement;

  const click = $derived(client.clickMode === 'double' ? t.help.doubleClick : t.help.click);

  /** Opens the help, at a part if given (a link from the settings). */
  export function open(part?: HelpPart) {
    if (!dialog.open) dialog.showModal();
    const target = part ? dialog.querySelector(`#help-${part}`) : undefined;
    if (target) target.scrollIntoView({ block: 'start' });
    else dialog.scrollTop = 0;
  }

  /** The parts it shows: no Labs while there is no experiment. */
  const shown = shownHelpParts(LAB_IDS.length);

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

<dialog aria-labelledby="help-title" bind:this={dialog} closedby="any">
  <!-- Stays at the top while scrolling, with a way out. -->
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
  </header>

  <nav class="contents" aria-label={t.help.contents}>
    {#each contents as [part, heading] (part)}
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
  </dl>

  <h3 id="help-controls">{t.help.controlsHeading}</h3>
  <ul>
    <li>{@render rich(t.help.clickItem(click))}</li>
    <li>{@render rich(t.help.selectItem(client.clickMode === 'double'))}</li>
    <li>{@render rich(t.help.rightClickItem)}</li>
    <li>{@render rich(t.help.dragItem)}</li>
    <li>{@render rich(t.help.moveItem)}</li>
    <li>
      <span class="icon" title={t.common.close}><Icon name="close" /></span>{t.help.closeText}
    </li>
    <li>
      <span class="icon" title={t.help.delete}><Icon name="delete" /></span>{@render rich(
        t.help.deleteText,
      )}
    </li>
    <li>
      <span class="icon" title={t.help.rename}><Icon name="rename" /></span>{t.help.renameText}
    </li>
    <li>
      <span class="icon" title={t.help.favorite}><Icon name="star" /></span>{t.help.favoriteText}
    </li>
    <li>
      <span class="icon" title={t.help.lock}><Icon name="one-by-one" /></span>{t.help.lockText}
    </li>
    <li>{@render rich(t.help.lastOpenItem)}</li>
    <li>{@render rich(t.help.splitItem)}</li>
    <li>{@render rich(t.help.soundItem)}</li>
    <li>{@render rich(t.help.sidePanelItem(isFirefox))}</li>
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
  </ul>

  <h3 id="help-search">{t.help.searchHeading}</h3>
  <ul>
    <li>{@render rich(t.help.searchText)}</li>
    <li>
      <span class="icon" title={t.help.searchModes}><Icon name="search-context" /></span>{t.help
        .searchModesText}
    </li>
    <li>{t.help.searchWordsText}</li>
    <li>{t.help.searchPageTextText}</li>
    <li>{@render rich(t.help.omniboxItem)}</li>
  </ul>

  <h3 id="help-quick-list">{t.help.quickListHeading}</h3>
  <ul>
    <li>
      <span class="icon" title={t.help.quickList}><Icon name="quick-list" /></span>{t.help
        .quickListText}
    </li>
    <li>{t.help.quickListIconText}</li>
  </ul>

  <h3 id="help-private">{t.help.privateHeading}</h3>
  <ul>
    <li>{t.help.privateText}</li>
    <li>{t.help.privateKeepText}</li>
  </ul>

  <h3 id="help-tab-by-tab">{t.help.tabByTabHeading}</h3>
  <p>{t.help.tabByTabText}</p>

  <h3 id="help-groups">{t.help.groupsHeading}</h3>
  <ul>
    <li>{t.help.groupsSync}</li>
    <li>{@render rich(t.help.groupsNew)}</li>
    <li>{t.help.groupsClosed}</li>
  </ul>

  <h3 id="help-notes">{t.help.notesHeading}</h3>
  <ul>
    <li>{@render rich(t.help.notesItem(click))}</li>
    <li>{@render rich(t.help.separatorsItem)}</li>
    <li>{@render rich(t.help.sectionsItem)}</li>
    <li>{@render rich(t.help.sectionsMove)}</li>
  </ul>

  <h3 id="help-lists">{t.help.listsHeading}</h3>
  <ul>
    <li>{t.help.listsText}</li>
    <li>{t.help.listsSettingsText}</li>
    <li>{t.help.listsDeleteText}</li>
    <li>{t.help.storageText}</li>
    <li>{t.help.devicesText}</li>
    <li>{t.help.privateListsText}</li>
  </ul>

  <h3 id="help-copy">{t.help.copyHeading}</h3>
  <p>{@render rich(t.help.copyText)}</p>
  <p>{t.help.copyStructure}</p>

  <h3 id="help-safety">{t.help.safetyHeading}</h3>
  <ul>
    <li>{@render rich(t.help.undoText)}</li>
    <li>{t.help.backupsText}</li>
    <li>{t.help.bookmarksText}</li>
    <li>{t.help.importText}</li>
  </ul>

  <h3 id="help-bugs">{t.help.bugsHeading}</h3>
  <p>{t.help.bugsText}</p>

  {#if shown.includes('labs')}
    <h3 id="help-labs">{t.help.labsHeading}</h3>
    <p>{t.help.labsText}</p>
  {/if}

  <h3 id="help-shortcuts">{t.help.shortcutsHeading}</h3>
  <Shortcuts heading="h4" />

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

  h2 {
    margin: 0;
    font-size: 1.15rem;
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
