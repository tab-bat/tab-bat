<script lang="ts">
  import { t } from '@/lib/i18n';
  import { stepOn } from '@/lib/tree/step-on';
  import type { NodeId, TabNode, TreeNode } from '@/lib/tree/types';
  import Icon from '../tree/Icon.svelte';

  /**
   * The current tab in a window worked tab by tab: which tab opens next, and two buttons that
   * open it and close and keep the current one, or leave it open. A button that does not apply
   * is gray, with the reason, and can still be reached with the keys, so that a screen reader
   * reads the reason too. In a private window, which keeps nothing, only the second is there.
   * Shown and done by the same rule (`stepOn`), and the tab named goes along to the background.
   */
  let {
    nodes,
    tab,
    onStep,
  }: {
    nodes: ReadonlyMap<NodeId, TreeNode>;
    tab: TabNode;
    /** `close`: the current tab closes; `next`: the tab named, missing when chance decides. */
    onStep: (close: boolean, next: NodeId | undefined) => void;
  } = $props();

  const step = $derived(stepOn(nodes, tab.id));
  const nextId = $derived(typeof step?.next === 'object' ? step.next.id : undefined);
  const next = $derived.by(() => {
    const node = nextId === undefined ? undefined : nodes.get(nextId);
    return node?.type === 'tab' ? node : undefined;
  });
  const reason = $derived(
    step?.close === 'pinned'
      ? t.quickList.stepOnPinned
      : step?.close === 'with-window'
        ? t.quickList.stepOnWithWindow
        : undefined,
  );
  const mayClose = $derived(step?.next !== undefined && reason === undefined);
</script>

{#if step}
  <div class="step-on" role="group" aria-labelledby="step-on-lead">
    <p id="step-on-lead" title={next && [next.title, next.url].filter(Boolean).join('\n')}>
      {#if step.next === undefined}
        {t.quickList.stepOnNone}
      {:else}
        {t.quickList.stepOnNext}
        <strong>{next ? next.title || next.url : t.quickList.stepOnRandom}</strong>
      {/if}
    </p>
    {#if step.close !== 'private'}
      <button
        type="button"
        aria-disabled={!mayClose}
        aria-describedby={reason ? 'step-on-lead step-on-reason' : 'step-on-lead'}
        onclick={() => mayClose && onStep(true, nextId)}
      >
        <Icon name="keep" />
        <span>
          {step.close === 'discard' ? t.quickList.stepOnDiscard : t.quickList.stepOnKeep}
        </span>
        {#if reason}
          <span class="reason" id="step-on-reason">{reason}</span>
        {/if}
      </button>
    {/if}
    <button
      type="button"
      aria-disabled={step.next === undefined}
      aria-describedby="step-on-lead"
      onclick={() => step.next !== undefined && onStep(false, nextId)}
    >
      <Icon name="next" />
      <span>{t.quickList.stepOnStay}</span>
    </button>
  </div>
{/if}

<style>
  .step-on {
    flex: none;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
  }

  /* With large text the title goes onto a line of its own instead of being cut to nothing. */
  p {
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.3em;
    margin: 0;
    padding: 0.4rem 0.75rem 0.15rem;
    color: var(--text-muted);
    font-size: 0.85em;
  }

  strong {
    flex: 1 1 min(8em, 100%);
    min-width: 0;
    overflow: hidden;
    color: var(--text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  button {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 0.4rem;
    align-items: center;
    width: 100%;
    min-height: 32px;
    padding: 0.4rem 0.75rem;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  button:hover:not([aria-disabled='true']) {
    background: var(--row-hover);
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  button[aria-disabled='true'] {
    color: var(--text-muted);
    cursor: default;
  }

  .reason {
    grid-column: 2;
    font-size: 0.85em;
  }
</style>
