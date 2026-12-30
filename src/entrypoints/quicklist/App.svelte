<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { composing } from '@/lib/ui/composing';
  import { t } from '@/lib/i18n';
  import { autoWindowLabel, tabsOf } from '@/lib/tree/labels';
  import { neverStored } from '@/lib/tree/private-list';
  import type { TabNode, WindowNode } from '@/lib/tree/types';
  import { closesKept } from '@/lib/tree/tree-actions';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import QuickList from '../tree/QuickList.svelte';
  import Icon from '../tree/Icon.svelte';
  import ConfirmOpen from '../tree/ConfirmOpen.svelte';
  import ConfirmAcross from '../tree/ConfirmAcross.svelte';
  import ShowIn from './ShowIn.svelte';
  import TargetPick from './TargetPick.svelte';
  import ThisTab from './ThisTab.svelte';
  import { TreeClient } from '../tree/tree-client.svelte';

  const client = new TreeClient();
  client.connect();
  // Which lists are private, for their icon.
  client.watchLists();
  client.watchTargets();

  /** The window the popup belongs to: the one the user is in, and the tab in front. */
  let currentWindowId = $state<number | undefined>();
  let currentTabId = $state<number | undefined>();
  void browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    currentWindowId = tab?.windowId;
    currentTabId = tab?.id;
  });
  /** Its entry in the list. */
  const current = $derived(
    currentWindowId === undefined
      ? undefined
      : ([...client.nodes.values()].find(
          (n) => n.type === 'window' && n.chromeWindowId === currentWindowId,
        ) as WindowNode | undefined),
  );
  const currentTab = $derived(
    currentTabId === undefined
      ? undefined
      : ([...client.nodes.values()].find(
          (n) => n.type === 'tab' && n.chromeTabId === currentTabId,
        ) as TabNode | undefined),
  );
  /** Private windows are never kept and stay out of the other lists. */
  const isPrivate = $derived(neverStored(current?.listId));
  /** Whether the window can close and be kept: not a private one, but one of a private list. */
  const keepable = $derived(current !== undefined && closesKept(client.nodes, current.id));
  const autoName = $derived(
    current ? autoWindowLabel(tabsOf(client.nodes, current.id), client.windowLabel) : '',
  );

  function rename(input: HTMLInputElement): void {
    if (!current) return;
    const name = input.value.trim();
    if (name === (current.name ?? '')) return;
    client.send({ type: 'rename', nodeId: current.id, name });
  }

  let closing: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(closing));
  /**
   * Closes the popup a moment later, once what was asked has gone to the background: the popup
   * opens without it, and closing takes along what still waits. Stays when it says something.
   */
  function closeSoon(): void {
    clearTimeout(closing);
    closing = setTimeout(() => {
      if (client.holdsRequests) closeSoon();
      else if (client.noAnswer === undefined && client.requestNotices.length === 0) window.close();
    }, 300);
  }

  /** "This tab" is open. */
  let tabOpen = $state(false);
  /**
   * A target is being picked for the tab, which takes the place of the lists. Of the tab as it
   * was shown then: once it is gone, the lists are back.
   */
  let picking = $state<'move' | 'copy' | undefined>();
  /** Came back from picking: the focus is on the entry it was opened from, not in the search. */
  let cameBack = $state(false);
  let thisTab = $state<ThisTab>();

  function pick(what: 'move' | 'copy'): void {
    cameBack = false;
    picking = what;
  }

  /** One step back from the targets, to the entry that opened them. */
  async function back(): Promise<void> {
    const from = picking;
    if (!from) return;
    cameBack = true;
    picking = undefined;
    await tick();
    thisTab?.focus(from);
  }

  // The tab closed while a target was picked for it: nothing to pick for any more.
  $effect(() => {
    if (picking && !currentTab) picking = undefined;
  });

  /** What "Show in Tab-Bat" shows: the tab in front; not known yet, its window. */
  function shownEntry() {
    return {
      ...(currentTabId !== undefined ? { tabId: currentTabId } : {}),
      ...(current ? { nodeId: current.id } : {}),
    };
  }

  /** Does something and closes the popup a moment later. */
  function andClose(run: () => void): void {
    run();
    closeSoon();
  }
</script>

<div class="popup">
  {#if current}
    <!-- This window: its name, favourite and list, and closing it, without opening Tab-Bat. -->
    <div class="current">
      {#if isPrivate}
        <span class="private" role="img" aria-label={t.quickList.privateWindow}>
          <Icon name="private" />
        </span>
      {:else}
        <Icon name={current.name ? 'window-named' : 'window'} />
      {/if}
      <input
        class="name"
        value={current.name ?? ''}
        placeholder={autoName}
        aria-label={t.quickList.nameWindow}
        title={t.quickList.nameWindowHint}
        onkeydown={(event) => {
          // A key of the input method: the name is still being written.
          if (composing(event)) return;
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape' && event.currentTarget.value !== (current?.name ?? '')) {
            event.currentTarget.value = current?.name ?? '';
            event.preventDefault();
          }
        }}
        onblur={(event) => rename(event.currentTarget)}
      />
      {#if !isPrivate}
        <button
          type="button"
          class="star"
          class:on={current.favoriteAt !== undefined}
          title={current.favoriteAt !== undefined
            ? t.quickList.unmarkFavorite
            : t.quickList.markFavorite}
          aria-pressed={current.favoriteAt !== undefined}
          onclick={() => current && client.toggleFavorite([current.id])}
        >
          <Icon name={current.favoriteAt !== undefined ? 'star-filled' : 'star'} />
        </button>
      {/if}
      {#if !isPrivate && client.activeLists.length > 1}
        <select
          class="list"
          title={t.quickList.inList}
          aria-label={t.quickList.inList}
          value={current.listId ?? client.activeLists[0]?.id}
          onchange={(event) => {
            const value = event.currentTarget.value;
            const list = client.activeLists.find((l) => l.id === value);
            // Shows the list the window is in until the move is done (it may be asked first).
            event.currentTarget.value = current?.listId ?? client.activeLists[0]?.id ?? '';
            if (current && list) client.moveToList([current.id], list.id);
          }}
        >
          {#each client.activeLists as list (list.id)}
            <option value={list.id}>{client.listLabel(list)}</option>
          {/each}
        </select>
      {/if}
      {#if keepable}
        <!-- In a window symbol: a plain X would look as if it closed this popup. -->
        <button
          type="button"
          class="close-window"
          title={t.quickList.saveCloseWindow}
          aria-label={t.quickList.saveCloseWindow}
          onclick={() =>
            andClose(() => current && client.send({ type: 'save-close', nodeId: current.id }))}
        >
          <Icon name="window-x" />
        </button>
      {/if}
    </div>
  {/if}
  {#if picking && currentTab}
    {#key picking}
      <TargetPick
        {client}
        {currentWindowId}
        tab={currentTab}
        copy={picking === 'copy'}
        onBack={() => void back()}
        onDone={closeSoon}
      />
    {/key}
  {:else}
    {#if currentTab}
      <ThisTab
        bind:this={thisTab}
        bind:open={tabOpen}
        tab={currentTab}
        keepable={closesKept(client.nodes, currentTab.id)}
        tabByTab={current?.nextOnClose !== undefined}
        onPick={pick}
        onKeep={() =>
          andClose(() => currentTab && client.send({ type: 'save-close', nodeId: currentTab.id }))}
        onDeleteSkipNext={() =>
          andClose(
            () =>
              currentTab && client.send({ type: 'delete', nodeId: currentTab.id, skipNext: true }),
          )}
      />
    {/if}
    {#if client.loaded}
      <QuickList
        {client}
        {currentWindowId}
        popup
        focusSearch={!cameBack}
        onClose={() => {
          // A question about opening many tabs keeps the popup open until it is answered.
          if (client.confirmOpen) return;
          if (client.holdsRequests) closeSoon();
          else window.close();
        }}
        onReveal={(id) => client.send({ type: 'show-in-tree', nodeId: id })}
      />
    {/if}
  {/if}
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p class="no-answer" role="status">
    {[client.noAnswer, ...client.requestNotices].filter(Boolean).join(' ')}
  </p>
  {#if !picking}
    <div class="actions">
      <ShowIn
        hasCurrent={current !== undefined}
        windowId={currentWindowId}
        onWindow={() => andClose(() => client.send({ type: 'show-in-tree', ...shownEntry() }))}
        onDone={() =>
          andClose(() => {
            if (currentWindowId === undefined) return;
            client.send({ type: 'show-in-panel', windowId: currentWindowId, ...shownEntry() });
          })}
      />
    </div>
  {/if}
</div>

<!-- Asked while a target is picked, the answer decides: see TargetPick. -->
<ConfirmOpen
  {client}
  onDone={() => {
    if (!picking) closeSoon();
  }}
/>
<ConfirmAcross {client} />
<AskDialog />

<style>
  :global(body) {
    margin: 0;
  }

  .popup {
    display: flex;
    flex-direction: column;
    width: 360px;
    max-height: 560px;
  }

  .popup > :global(.quick) {
    flex: 1;
    min-height: 0;
  }

  .no-answer {
    margin: 0;
    padding: 0.5rem 0.75rem;
  }

  .no-answer:empty {
    padding: 0;
  }

  .current {
    display: flex;
    gap: 0.35rem;
    align-items: center;
    padding: 0.4rem 0.5rem 0.4rem 0.75rem;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
  }

  .name {
    flex: 1;
    min-width: 0;
    padding: 0.2rem 0.35rem;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 600;
  }

  .name:hover,
  .name:focus {
    border-color: var(--border);
    background: var(--bg);
  }

  .name::placeholder {
    color: var(--text-muted);
    font-weight: 400;
    font-style: italic;
  }

  .star {
    display: inline-flex;
    padding: 0.2rem;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .star:hover {
    background: var(--row-hover);
  }

  .star.on {
    color: var(--favorite);
  }

  .list {
    max-width: 7.5rem;
    padding: 0.15rem 0.25rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    font-size: 0.85em;
  }

  .private {
    display: inline-flex;
  }

  .close-window {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 30px;
    height: 28px;
    margin-left: 2px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    cursor: pointer;
  }

  .close-window:hover {
    background: var(--action-hover);
  }

  .close-window :global(svg) {
    width: 18px;
    height: 18px;
  }

  /* Actions with a line above them. */
  .actions {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border);
    background: var(--bg-raised);
  }

  /* Also the buttons of ShowIn.svelte. */
  .actions :global(button) {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.45rem 0.75rem;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .actions :global(button:hover:not(:disabled)) {
    background: var(--row-hover);
  }

  .actions :global(button:disabled) {
    color: var(--text-muted);
    cursor: default;
  }
</style>
