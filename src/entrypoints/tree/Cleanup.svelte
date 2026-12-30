<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { intlLocale, t } from '@/lib/i18n';
  import { CLEANUP_AGES, cleanupAgeSetting } from '@/lib/settings';
  import { cleanupCandidates, cleanupPlan, tabCount, type CleanupWindow } from '@/lib/tree/cleanup';
  import {
    duplicatesToRemove,
    findDuplicates,
    KEEP_NONE,
    windowsWithDuplicates,
    type DuplicateGroup,
    type DuplicateTab,
  } from '@/lib/tree/duplicates';
  import { windowLabel } from '@/lib/tree/labels';
  import type { NodeId, WindowNode } from '@/lib/tree/types';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  let dialog: HTMLDialogElement;
  let isOpen = $state(false);
  /**
   * While an entry is shown in the tree: the dialog is closed, as it would cover the tree,
   * but its contents stay (choice, open groups, scroll position) until "Back to clean-up".
   */
  let away = $state(false);
  /** The button that showed an entry, for the focus on the way back; and where the list was. */
  let showButton: HTMLElement | undefined;
  let listScroll = 0;
  let list = $state<HTMLElement>();
  let age = $state(cleanupAgeSetting.fallback);
  /** The moment the list was made, so that it does not shift while one looks at it. */
  let now = $state(Date.now());
  const selected = new SvelteSet<NodeId>();

  const candidates = $derived(
    isOpen ? cleanupCandidates(client.nodes, now, age) : { old: [], undated: [] },
  );
  const all = $derived([...candidates.old, ...candidates.undated]);
  const selectedCount = $derived(
    all.reduce((sum, w) => sum + w.tabs.filter((tab) => selected.has(tab.id)).length, 0),
  );
  /** Old tabs, or the same address more than once. */
  let mode = $state<'old' | 'duplicates'>('old');
  let withQuery = $state(true);
  /** The windows duplicates are looked for in; undefined for all. */
  let chosen = $state.raw<readonly NodeId[]>();
  /** The several windows the clean-up was opened for, offered as "Selected windows". */
  let several = $state.raw<readonly NodeId[]>();
  /** The name of the one window chosen, as it was then: it may be gone meanwhile. */
  let chosenName = $state('');
  /** With windows chosen: also the copies in other windows of the same list. */
  let withOthers = $state(false);
  const within = $derived(chosen && { windowIds: chosen, others: withOthers });
  const duplicates = $derived(
    isOpen && mode === 'duplicates' ? findDuplicates(client.nodes, { withQuery, within }) : [],
  );
  /** The windows to choose from: those with duplicates, and the one chosen in any case. */
  const windowChoices = $derived.by(() => {
    if (!isOpen || mode !== 'duplicates') return [];
    const found = windowsWithDuplicates(client.nodes, { withQuery });
    const only = chosen !== several && chosen?.length === 1 ? chosen[0]! : undefined;
    if (only === undefined || found.some((window) => window.id === only)) return found;
    return [{ id: only, label: chosenName, count: 0 }, ...found];
  });
  /** The values of the choice that are no window's id. */
  const ALL = '';
  const SEVERAL = ' several';
  const windowChoice = $derived(
    chosen === undefined ? ALL : chosen === several ? SEVERAL : chosen[0]!,
  );

  /** Looks in these windows from now on; what was chosen for an address stays. */
  function lookIn(windowIds: readonly NodeId[] | undefined) {
    chosen = windowIds;
    if (windowIds === undefined) withOthers = false;
    const window = windowIds?.length === 1 ? client.nodes.get(windowIds[0]!) : undefined;
    if (window?.type === 'window') chosenName = nameOf(window);
  }

  const nameOf = (window: WindowNode) => windowLabel(client.nodes, window);

  function chooseWindow(value: string) {
    lookIn(value === ALL ? undefined : value === SEVERAL ? several : [value]);
  }
  /** Per group (by address) the entry to keep; a group not in here stays as it is. */
  const keepOf = new SvelteMap<string, NodeId>();
  /** Groups the user took out; the others start with the suggestion. */
  const skipped = new SvelteSet<string>();
  /** The copies "Keep none" was chosen for: it does not count for one that came since. */
  const noneOf = new SvelteMap<string, ReadonlySet<NodeId>>();
  $effect(() => {
    for (const group of duplicates) {
      const kept = keepOf.get(group.key);
      if (skipped.has(group.key)) continue;
      if (kept === KEEP_NONE) {
        if (group.tabs.some((tab) => !noneOf.get(group.key)?.has(tab.id))) {
          keepOf.set(group.key, group.keep);
        }
        continue;
      }
      if (kept === undefined || !group.tabs.some((tab) => tab.id === kept)) {
        keepOf.set(group.key, group.keep);
      }
    }
  });
  const duplicatesGone = $derived(duplicatesToRemove(duplicates, keepOf));

  function toggleGroup(key: string, keep: NodeId, on: boolean) {
    if (on) {
      skipped.delete(key);
      keepOf.set(key, keep);
    } else {
      skipped.add(key);
      keepOf.delete(key);
    }
  }

  function keepNone(group: DuplicateGroup) {
    noneOf.set(group.key, new Set(group.tabs.map((tab) => tab.id)));
    keepOf.set(group.key, KEEP_NONE);
  }

  function selectAllGroups(on: boolean) {
    for (const group of duplicates) toggleGroup(group.key, group.keep, on);
  }

  /**
   * Deletes all but the kept entry of each group shown and chosen, after a backup; one step.
   * The background looks again at what still goes.
   */
  function deleteDuplicates() {
    client.send({
      type: 'remove-duplicates',
      withQuery,
      ...(within ? { within: { ...within, windowIds: [...within.windowIds] } } : {}),
      keep: duplicates.flatMap(({ key }): [string, NodeId][] => {
        const keep = keepOf.get(key);
        return keep === undefined ? [] : [[key, keep]];
      }),
      remove: duplicatesGone,
    });
    dialog.close();
  }

  /**
   * Where a copy is, in parts: its window, unless only one is looked at; its place in the
   * window where the window alone does not tell the copies apart.
   */
  function whereOf(tab: DuplicateTab, group: DuplicateGroup): string[] {
    const oneWindow = chosen?.length === 1 && !withOthers;
    const twice = group.tabs.some((other) => other !== tab && other.windowId === tab.windowId);
    const text = t.dialogs;
    return [
      ...(oneWindow ? [] : [text.duplicatesInWindow(tab.windowLabel)]),
      ...(tab.chosen && withOthers ? [text.duplicatesChosen] : []),
      ...(oneWindow || twice ? [text.duplicatesPlace(tab.place)] : []),
      ...((oneWindow || twice) && tab.below
        ? [
            tab.below.type === 'group'
              ? text.duplicatesInGroup(tab.below.title || t.treeItem.unnamedGroup)
              : text.duplicatesBelow(tab.below.title),
          ]
        : []),
    ];
  }

  /** The same as the row shows it: a window by its bare name, else with a capital. */
  function whereShown(tab: DuplicateTab, group: DuplicateGroup): string {
    const [first = '', ...rest] = whereOf(tab, group);
    const start =
      first === t.dialogs.duplicatesInWindow(tab.windowLabel)
        ? tab.windowLabel
        : first.charAt(0).toUpperCase() + first.slice(1);
    return [start, ...rest].join(' · ');
  }

  /** How a copy of a duplicate stands: open or saved, and whether it stays anyway. */
  function copyState(tab: { open: boolean; marked: boolean }): string {
    const state = tab.open ? t.dialogs.duplicatesOpen : t.dialogs.duplicatesSaved;
    return tab.marked ? `${state} · ${t.dialogs.duplicatesMarked}` : state;
  }

  const dateFormat = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium' });

  /**
   * Shows an entry in the tree, with its parents unfolded. The dialog steps aside (it is
   * modal and would cover the tree) and comes back as it was with "Back to clean-up".
   * The browser's own window or tab is not brought to the front: the tree is the context.
   */
  function showInTree(id: NodeId, button: HTMLElement) {
    showButton = button;
    listScroll = list?.scrollTop ?? 0;
    away = true;
    dialog.close();
    client.reveal(id);
  }

  /** Brings the dialog back with everything as it was before showing an entry. */
  function back() {
    away = false;
    dialog.showModal();
    if (list) list.scrollTop = listScroll;
    if (showButton?.isConnected) showButton.focus();
  }

  /** Ends a clean-up that waits while an entry is shown. */
  function end() {
    away = false;
    isOpen = false;
  }

  /** Opens the list: old tabs selected, except in named windows; undated ones not. */
  export async function open(): Promise<void> {
    // A clean-up that waits comes back as it was, rather than starting over.
    if (away) return back();
    several = undefined;
    lookIn(undefined);
    await start();
  }

  async function start(): Promise<void> {
    age = await cleanupAgeSetting.getValue();
    now = Date.now();
    isOpen = true;
    keepOf.clear();
    noneOf.clear();
    skipped.clear();
    selectDefaults();
    dialog.showModal();
  }

  /**
   * Opens "Duplicate tabs" for all windows, or for these: with none in them only a notice. A
   * clean-up that waits goes on with them, and with the choices made.
   */
  export async function openDuplicates(windowIds?: readonly NodeId[]): Promise<void> {
    if (windowIds) {
      const filter = { withQuery, within: { windowIds, others: false } };
      if (findDuplicates(client.nodes, filter).length === 0) {
        const window = windowIds.length === 1 ? client.nodes.get(windowIds[0]!) : undefined;
        client.showNotice(
          window?.type === 'window'
            ? t.dialogs.duplicatesNoneIn(nameOf(window))
            : t.dialogs.duplicatesNoneInSelected(windowIds.length),
          { transient: true },
        );
        return;
      }
    }
    mode = 'duplicates';
    withOthers = false;
    several = windowIds && windowIds.length > 1 ? windowIds : undefined;
    lookIn(windowIds);
    if (away) back();
    else await start();
  }

  // Asked for in a window's context menu.
  $effect(() => {
    const asked = client.duplicatesAsked;
    if (!asked) return;
    client.duplicatesAsked = undefined;
    untrack(() => void openDuplicates(asked));
  });

  function selectDefaults() {
    selected.clear();
    for (const window of cleanupCandidates(client.nodes, now, age).old) {
      if (!window.named) for (const tab of window.tabs) selected.add(tab.id);
    }
  }

  async function changeAge(days: number) {
    age = days;
    await cleanupAgeSetting.setValue(days);
    selectDefaults();
  }

  /** The latest use among a window's candidates. */
  function lastOf(window: CleanupWindow): number | undefined {
    const times = window.tabs.flatMap((tab) => (tab.lastUsed === undefined ? [] : [tab.lastUsed]));
    return times.length > 0 ? Math.max(...times) : undefined;
  }

  function selectAll(on: boolean) {
    if (!on) selected.clear();
    else for (const window of all) for (const tab of window.tabs) selected.add(tab.id);
  }

  function windowState(window: CleanupWindow): 'all' | 'some' | 'none' {
    const count = window.tabs.filter((tab) => selected.has(tab.id)).length;
    return count === 0 ? 'none' : count === window.tabs.length ? 'all' : 'some';
  }

  function toggleWindow(window: CleanupWindow, on: boolean) {
    for (const tab of window.tabs) {
      if (on) selected.add(tab.id);
      else selected.delete(tab.id);
    }
  }

  function toggleTab(id: NodeId, on: boolean) {
    if (on) selected.add(id);
    else selected.delete(id);
  }

  /** Deletes the selected tabs after a backup; one step for Undo. */
  function deleteSelected() {
    const plan = cleanupPlan(all, selected);
    const count = selectedCount;
    client.sendAfterBackup(t.dialogs.cleanupUndo(count), [
      ...plan.windows.map((nodeId) => ({
        type: 'delete' as const,
        nodeId,
        withChildren: true,
        // Looked at again when it runs: what came into the window meanwhile stays.
        onlyIfJust: all.find((window) => window.id === nodeId)?.tabs.map((tab) => tab.id) ?? [],
      })),
      ...plan.tabs.map((nodeId) => ({ type: 'delete' as const, nodeId })),
    ]);
    dialog.close();
  }

  /** Keeps the selected tabs: they are not suggested again until they are old once more. */
  function keepSelected() {
    client.send({ type: 'keep-tabs', nodeIds: [...selected] });
    dialog.close();
  }
</script>

{#snippet showButtonFor(id: NodeId, label: string)}
  <button
    type="button"
    class="btn-icon show"
    title={t.dialogs.cleanupShowTitle}
    aria-label={label}
    onclick={(event) => {
      // Some browsers would also open or close the group on a click inside its summary.
      event.preventDefault();
      showInTree(id, event.currentTarget);
    }}
  >
    <Icon name="locate" />
  </button>
{/snippet}

{#snippet windowList(windows: CleanupWindow[])}
  {#each windows as window (window.id)}
    {@const state = windowState(window)}
    <details>
      <summary>
        <input
          type="checkbox"
          checked={state === 'all'}
          indeterminate={state === 'some'}
          aria-label={window.label}
          onclick={(event) => event.stopPropagation()}
          onchange={(event) => toggleWindow(window, event.currentTarget.checked)}
        />
        <span class="label" class:named={window.named}>{window.label}</span>
        <span class="muted">
          {t.common.tabs(window.tabs.length)}{lastOf(window)
            ? ` · ${t.dialogs.cleanupLastUsed(dateFormat.format(lastOf(window)))}`
            : ''}{window.whole ? ` · ${t.dialogs.cleanupWhole}` : ''}
        </span>
        {@render showButtonFor(window.id, t.dialogs.cleanupShowIn(window.label))}
      </summary>
      <ul>
        {#each window.tabs as tab (tab.id)}
          <li>
            <label title={tab.url}>
              <input
                type="checkbox"
                checked={selected.has(tab.id)}
                onchange={(event) => toggleTab(tab.id, event.currentTarget.checked)}
              />
              <span class="title">{tab.title || tab.url}</span>
              {#if tab.lastUsed}
                <span class="muted date">{dateFormat.format(tab.lastUsed)}</span>
              {/if}
            </label>
            {@render showButtonFor(tab.id, t.dialogs.cleanupShowIn(tab.title || tab.url))}
          </li>
        {/each}
      </ul>
    </details>
  {/each}
{/snippet}

<dialog
  aria-labelledby="cleanup-title"
  bind:this={dialog}
  onclose={() => {
    // Stepping aside to show an entry keeps everything for the way back.
    if (!away) isOpen = false;
  }}
>
  {#if isOpen}
    <h2 id="cleanup-title">{t.dialogs.cleanupTitle}</h2>
    <!-- Two toggle buttons: what the list below shows. -->
    <div class="modes" role="group" aria-labelledby="cleanup-title">
      <button type="button" aria-pressed={mode === 'old'} onclick={() => (mode = 'old')}>
        {t.dialogs.cleanupOldTab}
      </button>
      <button
        type="button"
        aria-pressed={mode === 'duplicates'}
        onclick={() => (mode = 'duplicates')}
      >
        {t.dialogs.cleanupDuplicatesTab}
      </button>
    </div>
    {#if mode === 'duplicates'}
      <p class="explain where">
        <label>
          {t.dialogs.duplicatesIn}
          <select
            value={windowChoice}
            onchange={(event) => chooseWindow(event.currentTarget.value)}
          >
            <option value={ALL}>{t.dialogs.duplicatesInAll}</option>
            {#if several}
              <option value={SEVERAL}>{t.dialogs.duplicatesInSelected(several.length)}</option>
            {/if}
            {#each windowChoices as window (window.id)}
              <option value={window.id}>
                {t.dialogs.duplicatesInOne(window.label, window.count)}
              </option>
            {/each}
          </select>
        </label>
        {#if within}
          <label>
            <input type="checkbox" bind:checked={withOthers} />
            {t.dialogs.duplicatesWithOthers}
          </label>
        {/if}
        <label>
          <input type="checkbox" bind:checked={withQuery} />
          {t.dialogs.duplicatesWithQuery}
        </label>
      </p>
      <div class="list" bind:this={list}>
        {#if duplicates.length === 0}
          <p class="muted">
            {within ? t.dialogs.duplicatesNothingHere : t.dialogs.duplicatesNothing}
          </p>
        {:else}
          <p class="muted">
            {(within ? t.dialogs.duplicatesFoundHere : t.dialogs.duplicatesFound)(
              duplicates.length,
              duplicatesGone.length,
            )}
          </p>
          <p class="select-buttons">
            <button class="btn" type="button" onclick={() => selectAllGroups(true)}>
              {t.dialogs.cleanupSelectAll}
            </button>
            <button class="btn" type="button" onclick={() => selectAllGroups(false)}>
              {t.dialogs.cleanupSelectNone}
            </button>
          </p>
          {#each duplicates as group (group.key)}
            {@const first = group.tabs.find((tab) => tab.id === group.keep) ?? group.tabs[0]!}
            <details>
              <summary>
                <input
                  type="checkbox"
                  checked={keepOf.has(group.key)}
                  aria-label={first.title || first.url}
                  onclick={(event) => event.stopPropagation()}
                  onchange={(event) =>
                    toggleGroup(group.key, group.keep, event.currentTarget.checked)}
                />
                <span class="label named" title={first.url}>{first.title || first.url}</span>
                <span class="muted">{t.dialogs.duplicatesTimes(group.tabs.length)}</span>
              </summary>
              <ul>
                {#each group.tabs as tab, index (tab.id)}
                  {@const where = whereOf(tab, group).join(', ')}
                  <li>
                    <label title={tab.url}>
                      <!-- Copies in windows of the same name differ by their number. -->
                      <input
                        type="radio"
                        name="keep-{group.key}"
                        aria-label={t.dialogs.duplicatesKeep(
                          index + 1,
                          group.tabs.length,
                          where,
                          copyState(tab),
                        )}
                        checked={keepOf.get(group.key) === tab.id}
                        disabled={!keepOf.has(group.key)}
                        onchange={() => keepOf.set(group.key, tab.id)}
                      />
                      <span class="title">{whereShown(tab, group)}</span>
                      <span class="muted date">{copyState(tab)}</span>
                    </label>
                    {@render showButtonFor(
                      tab.id,
                      t.dialogs.duplicatesShow(index + 1, group.tabs.length, where),
                    )}
                  </li>
                {/each}
                <li>
                  <label>
                    <input
                      type="radio"
                      name="keep-{group.key}"
                      checked={keepOf.get(group.key) === KEEP_NONE}
                      disabled={!keepOf.has(group.key)}
                      onchange={() => keepNone(group)}
                    />
                    <span class="wrap">{t.dialogs.duplicatesKeepNone}</span>
                  </label>
                </li>
              </ul>
            </details>
          {/each}
        {/if}
      </div>
      <p class="muted hint">{t.dialogs.duplicatesHint}</p>
      <div class="actions">
        <button class="btn" type="button" onclick={() => dialog.close()}>{t.common.cancel}</button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={duplicatesGone.length === 0}
          onclick={deleteDuplicates}
        >
          {t.dialogs.cleanupDelete(duplicatesGone.length)}
        </button>
      </div>
    {:else}
      <p class="explain">
        <label>
          {t.dialogs.cleanupAgeBefore}
          <select value={age} onchange={(event) => changeAge(Number(event.currentTarget.value))}>
            {#each CLEANUP_AGES as days (days)}
              <option value={days}>{t.dialogs.cleanupAge(days)}</option>
            {/each}
          </select>
          {t.dialogs.cleanupAgeAfter}
        </label>
      </p>

      <div class="list" bind:this={list}>
        {#if candidates.old.length === 0}
          <p class="muted">{t.dialogs.cleanupNothing}</p>
        {:else}
          <p class="muted">
            {t.dialogs.cleanupFound(tabCount(candidates.old), candidates.old.length)}
          </p>
          <p class="select-buttons">
            <button class="btn" type="button" onclick={() => selectAll(true)}>
              {t.dialogs.cleanupSelectAll}
            </button>
            <button class="btn" type="button" onclick={() => selectAll(false)}>
              {t.dialogs.cleanupSelectNone}
            </button>
          </p>
          {@render windowList(candidates.old)}
        {/if}
        {#if candidates.undated.length > 0}
          <h3>{t.dialogs.cleanupUndatedTitle(tabCount(candidates.undated))}</h3>
          <p class="muted">{t.dialogs.cleanupUndatedExplain}</p>
          {@render windowList(candidates.undated)}
        {/if}
      </div>

      <p class="muted hint" id="cleanup-hint">{t.dialogs.cleanupHint}</p>
      <div class="actions">
        <button class="btn" type="button" onclick={() => dialog.close()}>{t.common.cancel}</button>
        <button
          class="btn"
          type="button"
          disabled={selectedCount === 0}
          title={t.dialogs.cleanupKeepTitle}
          aria-describedby="cleanup-hint"
          onclick={keepSelected}
        >
          {t.dialogs.cleanupKeep(selectedCount)}
        </button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={selectedCount === 0}
          onclick={deleteSelected}
        >
          {t.dialogs.cleanupDelete(selectedCount)}
        </button>
      </div>
    {/if}
  {/if}
</dialog>

<!--
  Always in the page, so that a screen reader hears the text arrive: the focus is on the
  row in the tree then, and the bar below is seen, not heard.
-->
<p class="sr-only" role="status">{away ? t.dialogs.cleanupAwaySaid : ''}</p>
<!-- While an entry is shown in the tree, the clean-up waits down here. -->
{#if away}
  <div class="away" role="region" aria-label={t.dialogs.cleanupTitle}>
    <span class="muted">{t.dialogs.cleanupAway}</span>
    <button class="btn btn-primary" type="button" onclick={back}>{t.dialogs.cleanupBack}</button>
    <button
      class="btn-icon"
      type="button"
      title={t.dialogs.cleanupEnd}
      aria-label={t.dialogs.cleanupEnd}
      onclick={end}
    >
      <Icon name="close" />
    </button>
  </div>
{/if}

<style>
  dialog {
    width: min(34rem, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
  }

  dialog[open] {
    display: flex;
    flex-direction: column;
  }

  dialog[open] {
    animation: tab-bat-appear var(--motion) ease-out;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.05rem;
  }

  h3 {
    margin: 1rem 0 0.2rem;
    font-size: 0.95rem;
  }

  .explain {
    margin-top: 0;
  }

  .where {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin-bottom: 0.6rem;
  }

  .where select {
    max-width: 100%;
  }

  .modes {
    display: flex;
    gap: 0.25rem;
    margin-bottom: 0.6rem;
    border-bottom: 1px solid var(--border);
  }

  .modes button {
    margin-bottom: -1px;
    padding: 0.3rem 0.7rem;
    border: 1px solid transparent;
    border-radius: 4px 4px 0 0;
    background: none;
    color: var(--text-muted);
    font: inherit;
    cursor: pointer;
  }

  .modes button[aria-pressed='true'] {
    border-color: var(--border);
    border-bottom-color: var(--bg);
    color: var(--text);
  }

  .muted {
    color: var(--text-muted);
  }

  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .list > p {
    margin: 0 0 0.4rem;
  }

  summary {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.15rem 0;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary::before {
    content: '›';
    width: 0.6rem;
    color: var(--text-muted);
    transition: transform var(--motion);
  }

  details[open] > summary::before {
    transform: rotate(90deg);
  }

  .label {
    overflow: hidden;
    font-style: italic;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .label.named {
    font-style: normal;
    font-weight: 600;
  }

  summary .muted {
    flex: none;
    font-size: 0.85em;
  }

  ul {
    margin: 0 0 0.3rem;
    padding: 0 0 0 1.6rem;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 0.2rem;
  }

  li label {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }

  .show {
    flex: none;
    margin-left: auto;
    color: var(--text-muted);
  }

  .show:hover,
  .show:focus-visible {
    color: var(--text);
  }

  /* Below a notice (z-index 6), which may come and go meanwhile. */
  .away {
    animation: tab-bat-appear var(--motion) ease-out;
    position: fixed;
    right: 0.75rem;
    bottom: 0.75rem;
    left: 0.75rem;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  .away span {
    flex: 1;
    min-width: 8rem;
  }

  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* A longer text on its own line: wraps instead of being cut off. */
  .wrap {
    flex: 1;
    min-width: 0;
  }

  .date {
    flex: none;
    font-size: 0.85em;
  }

  .select-buttons {
    display: flex;
    gap: 0.4rem;
  }

  .select-buttons button {
    padding: 0.05rem 0.5rem;
    font-size: 0.85em;
  }

  .hint {
    margin: 0.6rem 0;
    font-size: 0.85em;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  select {
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }
</style>
