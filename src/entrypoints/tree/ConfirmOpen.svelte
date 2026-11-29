<script lang="ts">
  import { t } from '@/lib/i18n';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * Asks before many tabs open at once. Shown when the background answers a request
   * with `confirm-open`; the tree window and the quick list popup both use it.
   */
  let { client, onDone }: { client: TreeClient; onDone?: () => void } = $props();

  let dialog = $state<HTMLDialogElement>();

  $effect(() => {
    if (client.confirmOpen && dialog && !dialog.open) dialog.showModal();
  });

  function answer(open: boolean) {
    client.answerConfirmOpen(open);
    dialog?.close();
    onDone?.();
  }
</script>

<dialog aria-labelledby="confirmopen-title" bind:this={dialog} oncancel={() => answer(false)}>
  {#if client.confirmOpen}
    <h2 id="confirmopen-title">{t.dialogs.confirmOpenTitle(client.confirmOpen.count)}</h2>
    <p>{t.dialogs.confirmOpenText}</p>
    <div class="actions">
      <button class="btn" type="button" onclick={() => answer(false)}>{t.common.cancel}</button>
      <!-- The dialog opens on its answer: nothing is lost. -->
      <!-- svelte-ignore a11y_autofocus -->
      <button type="button" class="btn btn-primary" autofocus onclick={() => answer(true)}>
        {t.dialogs.confirmOpenButton}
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
