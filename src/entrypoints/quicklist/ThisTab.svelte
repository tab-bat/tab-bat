<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { TabNode } from '@/lib/tree/types';
  import Icon from '../tree/Icon.svelte';

  /**
   * "This tab" in the popup: what can be done with the tab in front, below its name, opened and
   * closed in place. Moving it and adding a copy go on to the targets (`TargetPick`). Entries
   * that do not apply to the tab are left out.
   */
  let {
    tab,
    open = $bindable(false),
    keepable,
    tabByTab,
    onPick,
    onKeep,
    onDeleteSkipNext,
  }: {
    tab: TabNode;
    open?: boolean;
    /** Whether it can close and be kept (not in a private window). */
    keepable: boolean;
    /** Whether closing a tab opens the next one of its window. */
    tabByTab: boolean;
    onPick: (what: 'move' | 'copy') => void;
    onKeep: () => void;
    onDeleteSkipNext: () => void;
  } = $props();

  let lead = $state<HTMLButtonElement>();
  let move = $state<HTMLButtonElement>();
  let copy = $state<HTMLButtonElement>();

  /** Back from the targets: the entry they were opened from has the focus again. */
  export function focus(what: 'move' | 'copy'): void {
    (what === 'move' ? move : copy)?.focus();
  }

  /** Esc closes what is open here before it closes the popup. */
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    open = false;
    lead?.focus();
  }
</script>

<!-- Catches Esc of its buttons only. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="this-tab" onkeydown={onKeydown}>
  <button
    type="button"
    class="lead"
    aria-expanded={open}
    title={tab.title || tab.url}
    bind:this={lead}
    onclick={() => (open = !open)}
  >
    <Icon name="tab" />
    <span class="what">{t.quickList.thisTab}</span>
    <span class="title">{tab.title || tab.url}</span>
    <span class="chevron" class:open><Icon name="chevron" /></span>
  </button>
  {#if open}
    <div class="entries" role="group" aria-label={t.quickList.thisTab}>
      <button type="button" bind:this={move} onclick={() => onPick('move')}>
        {t.quickList.moveTab} ›
      </button>
      <hr />
      <button type="button" bind:this={copy} onclick={() => onPick('copy')}>
        {t.quickList.copyTab} ›
      </button>
      {#if keepable}
        <hr />
        <button type="button" onclick={onKeep}>{t.quickList.closeKeepTab}</button>
        {#if tabByTab}
          <hr />
          <!-- Tab by tab: done with this one, but no next one now. -->
          <button type="button" onclick={onDeleteSkipNext}>{t.quickList.deleteSkipNext}</button>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .this-tab {
    flex: none;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
  }

  button {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  button:hover {
    background: var(--row-hover);
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .lead {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    width: 100%;
    min-height: 32px;
    padding: 0.4rem 0.75rem;
  }

  .what {
    flex: none;
  }

  .title {
    flex: 1;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.85em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chevron {
    display: inline-flex;
    transition: transform var(--motion);
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .entries {
    display: flex;
    flex-direction: column;
    margin: 0 0.5rem 0.4rem 1.25rem;
    padding-left: 0.35rem;
    border-left: 2px solid var(--border);
  }

  .entries button {
    min-height: 28px;
    padding: 0.3rem 0.5rem;
    border-radius: 4px;
  }

  hr {
    width: calc(100% - 1rem);
    margin: 0.15rem 0.5rem;
    border: 0;
    border-top: 1px solid var(--border);
  }
</style>
