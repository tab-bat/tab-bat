<script lang="ts">
  /**
   * The state filter next to the search: a button with a small menu that shows only open,
   * only saved or only favorite entries, or all. The button's name says the filter that is
   * on, its look marks it (the toolbar's look for a button that is on, App), and each change
   * is said in a status. Esc in the search and its ✕ clear it together with the search (App).
   */
  import { t } from '@/lib/i18n';
  import { STATE_FILTERS, type StateFilter } from '@/lib/tree/state-filter';
  import { keepInView } from '@/lib/ui/keep-in-view';
  import { menuKeys } from '@/lib/ui/menu-keys';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  let open = $state(false);
  /** What the last change here did, for screen readers; empty until one. */
  let said = $state('');
  let wrapper: HTMLElement;

  const on = $derived(client.stateFilter !== 'all');
  const label = $derived(
    on
      ? `${t.tree.stateFilter}: ${t.tree.stateFilterNames[client.stateFilter]}`
      : t.tree.stateFilter,
  );

  function choose(state: StateFilter): void {
    open = false;
    if (state === client.stateFilter) return;
    client.setStateFilter(state);
  }

  // Said whenever the filter changes, also when Esc or ✕ cleared it with the search.
  // Not remembered across reloads: every view starts with all entries.
  let last: StateFilter = 'all';
  $effect(() => {
    const now = client.stateFilter;
    if (now === last) return;
    last = now;
    said = t.tree.stateFilterOn[now];
  });

  /**
   * Opened, the focus goes to the entry that is on, so that Enter keeps it; Enter twice on
   * the button does not clear the filter.
   */
  function focusChecked(menu: HTMLElement): void {
    queueMicrotask(() => menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  }

  function closeOutside(event: MouseEvent): void {
    if (open && !wrapper.contains(event.target as Node)) open = false;
  }
</script>

<svelte:window onclick={closeOutside} />

<!-- Before the button, so that the toolbar's ".tool + .tool" spacing stays as it is. -->
<span class="sr-only" role="status">{said}</span>
<div class="state-filter" bind:this={wrapper}>
  <button
    type="button"
    class="tool"
    class:on
    title={label}
    aria-label={label}
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    <Icon name="state-filter" />
  </button>
  {#if open}
    <div
      class="state-items"
      role="menu"
      aria-label={t.tree.stateFilter}
      use:keepInView={{ min: '11rem' }}
      use:menuKeys={{ onClose: () => (open = false), focusFirst: false }}
      use:focusChecked
    >
      {#each STATE_FILTERS as state (state)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={client.stateFilter === state}
          onclick={() => choose(state)}
        >
          <span class="check" aria-hidden="true">{client.stateFilter === state ? '●' : ''}</span>{t
            .tree.stateFilterNames[state]}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .state-filter {
    position: relative;
    flex: none;
  }

  .state-items {
    animation: tab-bat-appear var(--motion) ease-out;
    position: absolute;
    right: 0;
    top: calc(100% + 0.25rem);
    z-index: 3;
    display: flex;
    flex-direction: column;
    /* keepInView narrows both to the page without its scrollbar. */
    min-width: min(11rem, calc(100vw - 1rem));
    max-width: calc(100vw - 1rem);
    padding: 0.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  .state-items button {
    display: flex;
    gap: 0.4rem;
    padding: 0.35rem 0.6rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .state-items button:hover {
    background: var(--row-hover);
  }

  .check {
    width: 0.8em;
    flex: none;
  }
</style>
