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

  /** The section a link points to (`options.html#sync`). */
  const linked = () => decodeURIComponent(location.hash.slice(1));
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '@/lib/i18n';
  import { HELP_FOR_SECTION, helpRequestSetting, type HelpPart } from '@/lib/help-links';
  import { own } from '@/lib/guards';
  import { showTreeWindow } from '@/lib/tree-window';

  /** The help at a part, in the tree window. */
  async function openHelp(part: HelpPart) {
    await helpRequestSetting.setValue({ part, at: Date.now() });
    await showTreeWindow();
  }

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
    children: Snippet;
  } = $props();

  const isLinked = () => linked() === id || contains.includes(linked() ?? '');
  // Each section keeps its id; read once for where it starts.
  // svelte-ignore state_referenced_locally
  let open = $state(loadOpen().has(id) || isLinked() || (initiallyOpen && !shut().has(id)));
  let element = $state<HTMLElement>();
  // Not available here (a local folder in Firefox): it still opens, to say why (0.37.1).
  const usable = $derived(enabled !== false || unavailable || openable);
  const shown = $derived(open && usable);
  const bodyId = $derived(`section-${id}`);

  function toggle() {
    if (!usable) return;
    open = !open;
    saveOpen(id, open);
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
    const jump = () => {
      if (!isLinked()) return;
      open = true;
      if (linked() === id) element?.scrollIntoView({ block: 'start' });
    };
    jump();
    window.addEventListener('hashchange', jump);
    return () => window.removeEventListener('hashchange', jump);
  });
</script>

<section {id} bind:this={element} class:danger-zone={danger} class:sub={level === 3}>
  <div class="head">
    <svelte:element this={level === 2 ? 'h2' : 'h3'} class="heading">
      <button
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
    </svelte:element>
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
  {#if shown}
    <div class="body" id={bodyId}>
      {@render children()}
      {#if own(HELP_FOR_SECTION, id)}
        <!-- More about it, right where the setting is. -->
        <p class="help-link">
          <button
            type="button"
            class="link"
            onclick={() => void openHelp(own(HELP_FOR_SECTION, id)!)}>{t.options.moreInHelp}</button
          >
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

  .help-link {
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
