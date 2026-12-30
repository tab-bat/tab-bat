<script lang="ts">
  import { t } from '@/lib/i18n';
  import { waitsToMove } from '@/lib/messages';
  import { onlyFirstClick } from '@/lib/ui/first-click';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * Asks before many tabs open at once. Shown when the background answers a request
   * with `confirm-open`; the tree window and the quick list popup both use it. The same before
   * the titles of many tabs are fetched.
   */
  let { client, onDone }: { client: TreeClient; onDone?: (open: boolean) => void } = $props();

  let dialog = $state<HTMLDialogElement>();

  const titles = $derived(client.confirmOpen?.request.type === 'get-titles');

  $effect(() => {
    if (client.confirmOpen && dialog && !dialog.open) dialog.showModal();
    // Taken back without an answer (the popup's tab closed meanwhile).
    else if (!client.confirmOpen && dialog?.open) dialog.close();
  });

  function answer(open: boolean) {
    client.answerConfirmOpen(open);
    dialog?.close();
    onDone?.(open);
  }
</script>

<dialog
  {@attach onlyFirstClick}
  aria-labelledby="confirmopen-title"
  bind:this={dialog}
  oncancel={() => answer(false)}
>
  {#if client.confirmOpen}
    {@const { count, request } = client.confirmOpen}
    <h2 id="confirmopen-title">
      {titles ? t.dialogs.confirmTitlesTitle(count) : t.dialogs.confirmOpenTitle(count)}
    </h2>
    {#if waitsToMove(request)}
      <p>{t.dialogs.confirmOpenMove}</p>
    {/if}
    <p>{titles ? t.dialogs.confirmTitlesText : t.dialogs.confirmOpenText}</p>
    <div class="actions">
      <button class="btn" type="button" onclick={() => answer(false)}>{t.common.cancel}</button>
      <!-- The dialog opens on its answer: nothing is lost. -->
      <!-- svelte-ignore a11y_autofocus -->
      <button type="button" class="btn btn-primary" autofocus onclick={() => answer(true)}>
        {titles ? t.dialogs.confirmTitlesButton : t.dialogs.confirmOpenButton}
      </button>
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(26rem, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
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

  p {
    margin: 0 0 1rem;
    color: var(--text-muted);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
