<script lang="ts">
  import { intlLocale, t } from '@/lib/i18n';
  import { agoText } from '@/lib/relative-time';
  import { menuKeys } from '@/lib/ui/menu-keys';
  import { historyRows, UNDO_STEPS_KEPT, type HistoryRow, type StepRow } from '@/lib/undo-history';
  import Icon from './Icon.svelte';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  /** Whether the history is open, and the time its "how long ago" counts from. */
  let open = $state(false);
  let now = $state(0);

  const rows = $derived(historyRows(client.history));
  const side =
    (kind: StepRow['kind']) =>
    (row: HistoryRow): row is StepRow =>
      row.kind === kind;
  const undoRows = $derived(rows.filter(side('undo')));
  const redoRows = $derived(rows.filter(side('redo')));
  const empty = $derived(undoRows.length + redoRows.length === 0);

  function toggle() {
    now = Date.now();
    open = !open;
  }

  /** Takes back every step of its side up to and including the one chosen, as one action. */
  function choose(kind: 'undo' | 'redo', count: number) {
    open = false;
    client.takeBack(kind, count);
  }

  function closeOnOutsideClick(event: MouseEvent) {
    if (!(event.target as Element).closest('.history')) open = false;
  }

  /**
   * Opened, the focus goes to the step Undo takes next (right above "Now"), else to the one
   * Redo takes next: where one is, not the oldest step at the top.
   */
  function focusNow(menu: HTMLElement) {
    queueMicrotask(() => menu.querySelector<HTMLElement>('[data-next]')?.focus());
  }

  /**
   * Below the button, its right edge at the button's; where that would leave the window on
   * the left (a narrow window, large text), moved right until it is inside, by the margin.
   * At most as wide as the page without its scrollbar (which `100vw` counts as room), so that
   * the page never scrolls sideways for it.
   */
  function keepInView(panel: HTMLElement) {
    const margin = 8;
    const room = document.documentElement.clientWidth - 2 * margin;
    panel.style.maxWidth = `min(24rem, ${room}px)`;
    panel.style.minWidth = `min(16rem, ${room}px)`;
    const left = panel.getBoundingClientRect().left;
    if (left < margin) panel.style.right = `${left - margin}px`;
  }

  // Nothing left to show (the steps were forgotten meanwhile): closed.
  $effect(() => {
    if (empty) open = false;
  });
</script>

<svelte:window onclick={closeOnOutsideClick} />

<div class="history">
  <button
    type="button"
    class="history-button"
    title={t.tree.historyTitle}
    aria-label={t.tree.history}
    aria-haspopup="menu"
    aria-expanded={open}
    disabled={empty}
    onclick={toggle}
  >
    <Icon name="history" />
  </button>
  {#if open}
    <div class="history-items" use:keepInView>
      <div
        role="menu"
        aria-label={t.tree.history}
        aria-describedby="undo-history-kept"
        use:menuKeys={{ onClose: () => (open = false), focusFirst: false }}
        use:focusNow
      >
        {#if undoRows.length > 0}
          <div role="group" aria-label={t.tree.historyUndo}>
            <!-- The time runs down: the oldest step at the top, an arrow down to "Now". -->
            <div class="older" aria-hidden="true">{t.tree.historyOlder}</div>
            <div class="steps past">
              {#each undoRows as row (row.key)}
                <button
                  type="button"
                  role="menuitem"
                  data-next={row.count === 1 ? '' : undefined}
                  title={t.tree.historyUndoTo(row.step.label, row.count)}
                  onclick={() => choose('undo', row.count)}
                >
                  <span class="label">{row.step.label}</span>
                  <span class="ago">{agoText(row.step.at, now, intlLocale())}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
        <div class="now" role="separator" aria-label={t.tree.historyNow}>
          <span aria-hidden="true">{t.tree.historyNow}</span>
        </div>
        {#if redoRows.length > 0}
          <div role="group" aria-label={t.tree.historyRedo}>
            <div class="steps undone">
              {#each redoRows as row (row.key)}
                <button
                  type="button"
                  role="menuitem"
                  class="redo"
                  data-next={row.count === 1 && undoRows.length === 0 ? '' : undefined}
                  title={t.tree.historyRedoTo(row.step.label, row.count)}
                  onclick={() => choose('redo', row.count)}
                >
                  <span class="label">{row.step.label}</span>
                  <span class="ago">{agoText(row.step.at, now, intlLocale())}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
      <p id="undo-history-kept" class="kept">{t.tree.historyKept(UNDO_STEPS_KEPT)}</p>
    </div>
  {/if}
</div>

<style>
  .history {
    position: relative;
    /* Beside Undo and Redo, as one group. */
    margin-left: -0.3rem;
  }

  .history-button {
    display: grid;
    place-items: center;
    min-width: 24px;
    min-height: 24px;
    padding: 0.25rem 0.3rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    cursor: pointer;
  }

  .history-button:hover:not(:disabled) {
    background: var(--row-hover);
  }

  .history-button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .history-items {
    animation: tab-bat-appear var(--motion) ease-out;
    position: absolute;
    right: 0;
    top: calc(100% + 0.25rem);
    z-index: 3;
    display: flex;
    flex-direction: column;
    width: max-content;
    /* keepInView narrows both to the page without its scrollbar. */
    min-width: min(16rem, calc(100vw - 1rem));
    max-width: min(24rem, calc(100vw - 1rem));
    /* Reachable also in a low window or at 200 %. */
    max-height: calc(100vh - 3rem);
    overflow-y: auto;
    padding: 0.25rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
  }

  [role='group'] {
    display: flex;
    flex-direction: column;
  }

  [role='menuitem'] {
    display: flex;
    align-items: baseline;
    gap: 1.5rem;
    min-height: 24px;
    padding: 0.35rem 0.6rem;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  [role='menuitem']:hover {
    background: var(--row-hover);
  }

  [role='menuitem']:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .ago {
    flex: none;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  /* What redo would do again: greyed, below the line. */
  .redo {
    color: var(--text-muted);
  }

  /*
   * The timeline: a line in a gutter on the left, a dot for each step, running down from
   * "Older" to an arrow at "Now"; below it, dashed, the steps undone (redo).
   */
  [role='menu'] {
    --gutter: 1.25rem;
    --line: 0.6rem;
  }

  .older {
    padding: 0.15rem 0.6rem 0.2rem calc(var(--line) - 0.25rem);
    color: var(--text-muted);
    font-size: 0.75em;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .steps {
    position: relative;
    display: flex;
    flex-direction: column;
    padding-left: var(--gutter);
  }

  .steps::before {
    position: absolute;
    top: 0;
    bottom: 0.4rem;
    left: calc(var(--line) - 1px);
    border-left: 2px solid var(--text-muted);
    content: '';
  }

  /* The arrow's head at the line's end, pointing down: to "Now", and below the steps to redo. */
  .steps::after {
    position: absolute;
    bottom: 0;
    left: calc(var(--line) - 5px);
    width: 10px;
    height: 7px;
    background: var(--text-muted);
    /* A shape, not borders: forced colours draw every border, a triangle of them as a square. */
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    content: '';
  }

  /* Forced colours would drop the background: the arrow's head in the colour of the text. */
  @media (forced-colors: active) {
    .steps::after {
      forced-color-adjust: none;
      background: CanvasText;
    }
  }

  /* From the dot of "Now" on, dashed: what Redo would do again, in its order. */
  .undone {
    padding-bottom: 0.6rem;
  }

  .undone::before {
    top: -0.55rem;
    border-left-style: dashed;
  }

  .steps [role='menuitem'] {
    position: relative;
  }

  .steps [role='menuitem']::before {
    position: absolute;
    top: 50%;
    left: calc(var(--line) - var(--gutter) - 4px);
    width: 8px;
    height: 8px;
    box-sizing: border-box;
    border: 2px solid var(--text-muted);
    border-radius: 50%;
    background: var(--bg-raised);
    content: '';
    translate: 0 -50%;
  }

  /* The step Undo takes next: filled. */
  .past [data-next]::before {
    border-color: var(--accent);
    background: var(--accent);
  }

  .now {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0.2rem 0.6rem 0.2rem calc(var(--line) - 4px);
    color: var(--accent);
    font-size: 0.8em;
    font-weight: 600;
  }

  .now::before {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent);
    content: '';
  }

  .now::after {
    flex: 1;
    border-top: 2px solid var(--accent);
    content: '';
  }

  /* A note below the steps, apart from them; it wraps within the width the steps take. */
  .kept {
    contain: inline-size;
    margin: 0.35rem 0 0;
    padding: 0.45rem 0.6rem 0.3rem;
    border-top: 1px solid var(--border);
    color: var(--text-muted);
    font-size: 0.8em;
    line-height: 1.4;
  }
</style>
