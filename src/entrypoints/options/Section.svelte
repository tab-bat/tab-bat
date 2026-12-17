<script lang="ts" module>
  /** Which sections are open, for the next visit (only a convenience, per browser). */
  const OPEN_KEY = 'tab-bat-options-open';

  function loadOpen(): Set<string> {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]');
      return new Set(Array.isArray(stored) ? stored.filter((v) => typeof v === 'string') : []);
    } catch {
      // ignore: not stored or damaged: all sections start closed.
      return new Set();
    }
  }

  /** Sections the user shut that open by themselves otherwise. */
  const SHUT_KEY = 'tab-bat-options-shut';

  function shut(): Set<string> {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(SHUT_KEY) ?? '[]');
      return new Set(Array.isArray(stored) ? stored.filter((v) => typeof v === 'string') : []);
    } catch {
      // ignore: not stored or damaged: no section counts as shut.
      return new Set();
    }
  }

  function saveShut(id: string, closed: boolean): void {
    try {
      const all = shut();
      if (closed) all.add(id);
      else all.delete(id);
      localStorage.setItem(SHUT_KEY, JSON.stringify([...all]));
    } catch {
      // ignore: not stored: the page still works.
    }
  }

  function saveOpen(id: string, open: boolean): void {
    saveShut(id, !open);
    try {
      const all = loadOpen();
      if (open) all.add(id);
      else all.delete(id);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...all]));
    } catch {
      // ignore: not stored: the page still works.
    }
  }

  /** No focus, or on something hidden now (on a page that was left). */
  const focusLost = () => {
    const at = document.activeElement;
    return !at || at === document.body || at.closest('[hidden]') !== null;
  };

  /** The section a link points to (`options.html#sync`); its page shows it (`pages.ts`). */
  const linked = () => {
    try {
      return decodeURIComponent(location.hash.slice(1));
    } catch {
      // ignore: a hash that is no text links to no section.
      return '';
    }
  };
</script>

<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { t } from '@/lib/i18n';
  import { HELP_FOR_SECTION } from '@/lib/help-links';
  import { own } from '@/lib/guards';
  import type { PortableGroup } from '@/lib/portable-settings';
  import { openHelp } from './open-help';
  import { searchOf } from './search/settings-search.svelte';
  import ResetSection from './ResetSection.svelte';
  import { provideShown } from './shown.svelte';

  /**
   * A section of the settings page that folds open and shut. With `enabled`, it has
   * a switch in its heading: switched off, it stays a single line that does not open.
   */
  let {
    id,
    title,
    level = 2,
    danger = false,
    enabled,
    onToggle,
    status,
    initiallyOpen = false,
    contains = [],
    unavailable = false,
    openable = false,
    mark,
    markEnd,
    resets,
    children,
  }: {
    id: string;
    title: string;
    /** 2 for the page's sections, 3 for one inside another. */
    level?: 2 | 3;
    danger?: boolean;
    /** The switch, if the section has one. */
    enabled?: boolean;
    onToggle?: (on: boolean) => void;
    /** A short state shown in the heading, also while shut (“connected”, an error …). */
    status?: { text: string; error?: boolean };
    /** Open unless the user shut it before (or another section is linked). */
    initiallyOpen?: boolean;
    /** The ids of sections inside it: a link to one of them opens this one too. */
    contains?: string[];
    /** Not possible here (a local folder in Firefox): the switch is off and greyed out. */
    unavailable?: boolean;
    /** Opens also when switched off (a place of the storage: set up first, then switch on). */
    openable?: boolean;
    /** A mark after the heading ("this device only" for all settings in it). */
    mark?: Snippet;
    /** A mark at the right of the heading (the per-section sync switch). */
    markEnd?: Snippet;
    /** The settings it holds, set back to their defaults by an action at its end. */
    resets?: PortableGroup;
    children: Snippet;
  } = $props();

  const isLinked = () => linked() === id || contains.includes(linked() ?? '');
  // Each section keeps its id; read once for where it starts.
  // svelte-ignore state_referenced_locally
  let open = $state(loadOpen().has(id) || isLinked() || (initiallyOpen && !shut().has(id)));
  let element = $state<HTMLElement>();
  let titleButton = $state<HTMLButtonElement>();
  // Not available here (a local folder in Firefox): it still opens, to say why (0.37.1).
  const usable = $derived(enabled !== false || unavailable || openable);
  const shown = $derived(open && usable);
  provideShown(() => shown);
  const bodyId = $derived(`section-${id}`);

  // The search in the settings reads the sections from the page: while it runs, a shut one has
  // its content there too, hidden. A match in it opens it, as a link to it does.
  const search = searchOf();
  const inPage = $derived(shown || (usable && search?.searching === true));
  $effect(() => search?.addSection(id, () => (open = true)));

  function toggle() {
    if (!usable) return;
    open = !open;
    saveOpen(id, open);
  }

  /** A click in the heading row beside its controls: as on the title. */
  function rowClick(event: MouseEvent) {
    const target = event.target as Element | null;
    if (target?.closest('button, input, label, a, select, textarea')) return;
    toggle();
  }

  function switched(event: Event) {
    const on = (event.currentTarget as HTMLInputElement).checked;
    onToggle?.(on);
    // Switching on opens it, to set it up.
    if (on && !open) {
      open = true;
      saveOpen(id, true);
    }
  }

  $effect(() => {
    /**
     * `moved`: reached by a link on the page (the hash changed). A link to another page of
     * the settings goes with the page it was on, and the focus with it: then it comes to this
     * section's title, so that a keyboard or screen reader user goes on from there, not from
     * the top of the page. A focus that is still somewhere in view stays where it is.
     */
    const jump = (moved: boolean) => {
      if (!isLinked()) return;
      open = true;
      // After the page with it is shown (it may have been hidden until this hash).
      if (linked() === id) {
        void tick().then(() => {
          if (moved && focusLost()) titleButton?.focus({ preventScroll: true });
          element?.scrollIntoView({ block: 'start' });
        });
      }
    };
    jump(false);
    const onHash = () => jump(true);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
</script>

<section {id} bind:this={element} class:danger-zone={danger} class:sub={level === 3}>
  <!-- The whole row opens and shuts, as the title button does, also beside a mark at the
       title; a control in the row (the mark's button, the sync switch, the on/off switch)
       does only its own thing. Keyboard users have the title button. -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="head" class:usable onclick={rowClick}>
    <svelte:element
      this={level === 2 ? 'h2' : 'h3'}
      class="heading"
      class:marked={mark !== undefined}
    >
      <button
        bind:this={titleButton}
        type="button"
        class="title"
        aria-expanded={shown}
        aria-controls={bodyId}
        disabled={!usable}
        onclick={toggle}
      >
        <span class="chevron" class:open={shown} aria-hidden="true">›</span>
        <span class="title-text">{title}</span>
      </button>
      <!-- Right after the title, not at the far edge: it belongs to this heading. -->
      {#if mark}<span class="mark">{@render mark()}</span>{/if}
    </svelte:element>
    {@render markEnd?.()}
    {#if status}
      <span class="status" class:error={status.error}>{status.text}</span>
    {/if}
    {#if enabled !== undefined}
      <label class="switch">
        <input
          type="checkbox"
          checked={enabled}
          disabled={unavailable}
          onchange={switched}
          aria-label={title}
        />
      </label>
    {/if}
  </div>
  {#if inPage}
    <div class="body" id={bodyId} hidden={!shown}>
      {@render children()}
      {#if shown && (own(HELP_FOR_SECTION, id) || resets)}
        <p class="section-end">
          {#if own(HELP_FOR_SECTION, id)}
            <!-- More about it, right where the setting is. -->
            <button
              type="button"
              class="link"
              onclick={() => void openHelp(own(HELP_FOR_SECTION, id)!)}
            >
              {t.options.moreInHelp}
            </button>
          {/if}
          {#if resets}
            <!-- Only while a setting of the section differs from its default. -->
            <ResetSection group={resets} {title} />
          {/if}
        </p>
      {/if}
    </div>
  {/if}
</section>

<style>
  section {
    border-top: 1px solid var(--border);
  }

  section.sub {
    margin: 0.5rem 0;
    padding: 0 0.6rem;
    border: 1px solid var(--border);
    border-radius: 6px;
  }

  .danger-zone {
    margin-top: 1rem;
    padding: 0 1rem;
    border: 1px solid var(--danger);
    border-radius: 6px;
  }

  .danger-zone h2 .title-text {
    color: var(--danger);
  }

  .head {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .head.usable {
    cursor: pointer;
  }

  .title {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    padding: 0.8rem 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .sub .title {
    padding: 0.5rem 0;
  }

  .title:disabled {
    cursor: default;
  }

  .title:disabled .title-text {
    color: var(--text-muted);
  }

  .title:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .heading {
    display: flex;
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1.05rem;
  }

  h3.heading {
    font-size: 1rem;
  }

  .title {
    font-weight: inherit;
    font-size: inherit;
  }

  /* With a mark, the title takes only its width, the mark follows it. */
  .marked .title {
    flex: 0 1 auto;
  }

  .mark {
    display: flex;
    align-items: center;
    font-size: 1rem;
    font-weight: 400;
  }

  .chevron {
    display: inline-block;
    width: 0.8rem;
    color: var(--text-muted);
    transition: transform var(--motion);
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .title:disabled .chevron {
    visibility: hidden;
  }

  .status {
    color: var(--text-muted);
    font-size: 0.9em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 50%;
  }

  .status.error {
    color: var(--danger);
  }

  .switch input {
    width: 1.1rem;
    height: 1.1rem;
    margin: 0;
    cursor: pointer;
  }

  .switch input:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .body {
    padding: 0 0 1rem;
  }

  .sub .body {
    padding-left: 0;
    padding-bottom: 0.6rem;
  }

  /* The help link and the reset, side by side at the end of the section. */
  .section-end {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2) var(--space-4);
    margin: var(--space-2) 0 var(--space-3);
    font-size: 0.9em;
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
