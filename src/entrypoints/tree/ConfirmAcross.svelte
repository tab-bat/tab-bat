<script lang="ts">
  import { t } from '@/lib/i18n';
  import { privateMoveNoAskSetting } from '@/lib/settings';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * Asks before entries move between private and normal windows: the browser cannot
   * move tabs there, so they close and open again in the other kind of window. Also asks,
   * without a reload, before saved entries move into the private windows, which keep nothing.
   */
  let { client }: { client: TreeClient } = $props();

  let dialog = $state<HTMLDialogElement>();
  let noAsk = $state(false);

  $effect(() => {
    if (client.confirmAcross && dialog && !dialog.open) {
      noAsk = false;
      dialog.showModal();
    }
  });

  function answer(go: boolean) {
    const pending = client.confirmAcross;
    client.confirmAcross = undefined;
    dialog?.close();
    if (!go || !pending) return;
    if (noAsk) void privateMoveNoAskSetting.setValue(true);
    pending.run();
  }
</script>

<dialog aria-labelledby="confirmacross-title" bind:this={dialog} oncancel={() => answer(false)}>
  {#if client.confirmAcross}
    {@const ask = client.confirmAcross}
    <h2 id="confirmacross-title">
      {ask.reload ? t.dialogs.acrossTitle(ask.toPrivate) : t.dialogs.keptNowhereTitle}
    </h2>
    <p>
      {ask.reload ? t.dialogs.acrossText(ask.toPrivate, ask.ephemeral) : t.dialogs.keptNowhereText}
    </p>
    <label class="no-ask">
      <input type="checkbox" bind:checked={noAsk} />
      {t.dialogs.acrossNoAsk}
    </label>
    <div class="actions">
      <button class="btn" type="button" onclick={() => answer(false)}>{t.common.cancel}</button>
      <!-- The dialog opens on its answer: nothing is lost. -->
      <!-- svelte-ignore a11y_autofocus -->
      <button type="button" class="btn btn-primary" autofocus onclick={() => answer(true)}
        >{ask.reload ? t.dialogs.acrossButton : t.dialogs.keptNowhereButton}</button
      >
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(28rem, calc(100vw - 2rem));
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
    margin: 0 0 0.75rem;
    color: var(--text-muted);
  }

  .no-ask {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin-bottom: 0.75rem;
  }

  .actions {
    display: flex;
    gap: 0.5rem;
    justify-content: flex-end;
  }
</style>
