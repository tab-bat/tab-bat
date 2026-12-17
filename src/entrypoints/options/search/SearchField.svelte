<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '@/lib/i18n';
  import { composing } from '@/lib/ui/composing';
  import Icon from '../../tree/Icon.svelte';
  import { matchId, MATCHES_ID } from './ids';
  import type { SettingsSearch } from './settings-search.svelte';

  /**
   * The field above the navigation. It keeps the focus while the arrow keys move through the
   * matches, as in the quick list: Enter opens the marked one (the first at first), Esc clears.
   */
  let { search, onChoose }: { search: SettingsSearch; onChoose: (index: number) => void } =
    $props();

  let input: HTMLInputElement;
  /** Where the page was when the search began: Esc goes back there. */
  let scrolledTo = 0;

  async function type(query: string) {
    const before = search.searching;
    if (!before) scrolledTo = window.scrollY;
    search.type(query);
    if (search.searching === before) return;
    // After the matches took the place of the page, or it theirs.
    await tick();
    window.scrollTo(0, before ? scrolledTo : 0);
  }

  function clear() {
    void type('');
    input.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (composing(event) || !search.query) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      search.step(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      if (search.matches.length > 0) onChoose(search.current);
    } else if (event.key === 'Escape') {
      clear();
    } else {
      return;
    }
    event.preventDefault();
  }
</script>

<div class="search" role="search">
  <input
    bind:this={input}
    type="search"
    role="combobox"
    autocomplete="off"
    spellcheck="false"
    aria-autocomplete="list"
    aria-expanded={search.matches.length > 0}
    aria-controls={MATCHES_ID}
    aria-activedescendant={search.matches.length > 0 ? matchId(search.current) : undefined}
    placeholder={t.settingsSearch.placeholder}
    aria-label={t.settingsSearch.label}
    value={search.query}
    oninput={(event) => void type(event.currentTarget.value)}
    onkeydown={onKeydown}
  />
  {#if search.query}
    <button
      type="button"
      class="clear"
      aria-label={t.settingsSearch.clear}
      title={t.settingsSearch.clear}
      onclick={clear}
      onkeydown={(event) => {
        if (event.key === 'Escape') clear();
      }}
    >
      <Icon name="close" />
    </button>
  {/if}
</div>

<style>
  /* The field and its ✕ as in the tree's search. */
  .search {
    position: relative;
    display: flex;
  }

  .search input {
    flex: 1;
    min-width: 0;
    min-height: 24px;
    padding: 0.3rem 1.8rem 0.3rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  .search input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .search input::-webkit-search-cancel-button {
    display: none;
  }

  .clear {
    position: absolute;
    top: 50%;
    right: 0.2rem;
    display: grid;
    place-items: center;
    min-width: 1.5rem;
    min-height: 1.5rem;
    padding: 0.15rem;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--text-muted);
    cursor: pointer;
    transform: translateY(-50%);
  }

  .clear:hover {
    background: var(--row-hover);
    color: inherit;
  }

  .clear:focus-visible {
    outline: 2px solid var(--accent);
  }
</style>
