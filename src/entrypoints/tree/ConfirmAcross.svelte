<script lang="ts">
  import { onlyFirstClick } from '@/lib/ui/first-click';
  import { t } from '@/lib/i18n';
  import { privateLeaveNoAskSetting, privateMoveNoAskSetting } from '@/lib/settings';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * Asks before entries move between private and normal windows: the browser cannot
   * move tabs there, so they close and open again in the other kind of window. Also asks,
   * without a reload, before saved entries move into the private windows, which keep nothing,
   * and before entries are moved, copied, pasted or taken back (undo, redo) out of a private
   * list. One question for all the reasons a move has. Shown in the tree, and in the
   * popup for "Move to ›" (always asked, without "do not ask again").
   */
  let { client }: { client: Pick<TreeClient, 'confirmAcross'> } = $props();

  let dialog = $state<HTMLDialogElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let noAsk = $state(false);

  $effect(() => {
    if (client.confirmAcross && dialog && !dialog.open) {
      noAsk = false;
      dialog.showModal();
      // On "Cancel", not on the yes: a key still held or repeated from the press that opened
      // this question (Enter placing entries) must not answer it. Yes needs a move of the focus.
      queueMicrotask(() => cancelButton?.focus());
    } else if (!client.confirmAcross && dialog?.open) {
      // Taken back without an answer (a question from the browser's menu the background forgot).
      dialog.close();
    }
  });

  function answer(go: boolean, already?: 'anyway' | 'older') {
    const pending = client.confirmAcross;
    client.confirmAcross = undefined;
    dialog?.close();
    if (!pending) return;
    if (!go) return pending.cancel?.();
    if (noAsk && !pending.always) {
      // Switches off the questions this one stood for; both come back in the settings.
      if (pending.reload || pending.keptNowhere) void privateMoveNoAskSetting.setValue(true);
      if (pending.leaving.length > 0 || pending.leavingPrivateWindows) {
        void privateLeaveNoAskSetting.setValue(true);
      }
    }
    pending.run(already);
  }
</script>

<dialog
  aria-labelledby="confirmacross-title"
  aria-describedby={client.confirmAcross
    ? [client.confirmAcross.subject ? 'confirmacross-subject' : '', 'confirmacross-text']
        .filter(Boolean)
        .join(' ')
    : undefined}
  {@attach onlyFirstClick}
  bind:this={dialog}
  oncancel={() => answer(false)}
>
  {#if client.confirmAcross}
    {@const ask = client.confirmAcross}
    <h2 id="confirmacross-title">
      {ask.reload
        ? t.dialogs.acrossTitle(ask.toPrivate)
        : ask.keptNowhere
          ? t.dialogs.keptNowhereTitle
          : ask.verb
            ? t.dialogs.leaveVerbTitle(ask.verb)
            : t.dialogs.leaveTitle(ask.copy)}
    </h2>
    {#if ask.subject}
      <p id="confirmacross-subject" class="subject">{ask.subject}</p>
    {/if}
    <div id="confirmacross-text">
      {#if ask.reload}
        <p>{t.dialogs.acrossText(ask.toPrivate, ask.ephemeral)}</p>
      {:else if ask.keptNowhere}
        <p>{t.dialogs.keptNowhereText}</p>
      {/if}
      {#if ask.leaving.length > 0}
        <p>{t.dialogs.leaveText(ask.leaving, ask.copy)}</p>
      {/if}
      {#if ask.leavingPrivateWindows}
        <p>{t.dialogs.leavePrivateWindowsText(ask.copy)}</p>
      {/if}
      {#if ask.already}
        <p class="already"><strong>{ask.already.title}.</strong> {ask.already.text}</p>
        {#if ask.already.details}
          <p class="details">{ask.already.details.join('\n')}</p>
        {/if}
      {/if}
    </div>
    {#if !ask.always}
      <label class="no-ask">
        <input type="checkbox" bind:checked={noAsk} />
        {t.dialogs.acrossNoAsk}
      </label>
    {/if}
    <div class="actions">
      <button class="btn" type="button" bind:this={cancelButton} onclick={() => answer(false)}>
        {t.common.cancel}
      </button>
      {#if ask.already}
        <button type="button" class="btn" onclick={() => answer(true, 'anyway')}>
          {ask.already.anyway}
        </button>
        <button type="button" class="btn btn-primary" onclick={() => answer(true, 'older')}>
          {ask.already.older}
        </button>
      {:else}
        <button type="button" class="btn btn-primary" onclick={() => answer(true)}>
          {ask.reload
            ? t.dialogs.acrossButton
            : ask.keptNowhere
              ? t.dialogs.keptNowhereButton
              : ask.verb
                ? t.dialogs.leaveVerbButton(ask.verb)
                : t.dialogs.leaveButton(ask.copy)}
        </button>
      {/if}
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
    overflow-wrap: anywhere;
  }

  p {
    margin: 0 0 0.75rem;
    color: var(--text-muted);
  }

  /* A long title wraps anywhere instead of widening the dialog. */
  .subject {
    color: var(--text);
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .already {
    color: var(--text);
    overflow-wrap: anywhere;
  }

  .details {
    overflow-wrap: anywhere;
    white-space: pre-line;
  }

  .no-ask {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    margin-bottom: 0.75rem;
  }

  /* Wrapping where they do not fit side by side, as in `AskDialog`. */
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: flex-end;
  }
</style>
