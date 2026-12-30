<script lang="ts">
  import { t } from '@/lib/i18n';
  import { asking } from './ask.svelte';
  import { onlyFirstClick } from './first-click';

  /** The page's one dialog for questions; see `ask.svelte.ts`. */
  let dialog = $state<HTMLDialogElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let actionButton = $state<HTMLButtonElement>();
  let field = $state<HTMLInputElement>();
  let text = $state('');
  /** Where the focus was, to go back there afterwards. */
  let before: Element | null = null;

  $effect(() => {
    const question = asking.current;
    if (!dialog) return;
    if (question && !dialog.open) {
      before = document.activeElement;
      text = question.value ?? '';
      dialog.showModal();
      queueMicrotask(() => {
        if (question.value !== undefined) field?.select();
        else (question.danger || question.careful ? cancelButton : actionButton)?.focus();
      });
    } else if (!question && dialog.open) {
      dialog.close();
    }
  });

  function answer(value: string | boolean | undefined) {
    asking.current?.answer(value);
    dialog?.close();
    if (before instanceof HTMLElement) before.focus();
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    answer(asking.current?.value !== undefined ? text : true);
  }
</script>

<dialog
  {@attach onlyFirstClick}
  bind:this={dialog}
  aria-labelledby="ask-title"
  aria-describedby={[
    asking.current?.subject ? 'ask-subject' : '',
    asking.current?.text ? 'ask-text' : '',
    asking.current?.details ? 'ask-details' : '',
  ]
    .filter(Boolean)
    .join(' ') || undefined}
  oncancel={(event) => {
    event.preventDefault();
    answer(undefined);
  }}
>
  {#if asking.current}
    <form onsubmit={submit}>
      <h2 id="ask-title">{asking.current.title}</h2>
      {#if asking.current.subject}
        <p id="ask-subject" class="subject">{asking.current.subject}</p>
      {/if}
      {#if asking.current.text}
        <p id="ask-text">{asking.current.text}</p>
      {/if}
      {#if asking.current.details}
        <p id="ask-details" class="details">{asking.current.details.join('\n')}</p>
      {/if}
      {#if asking.current.value !== undefined}
        <label class="field">
          {asking.current.label ?? ''}
          <input type="text" bind:this={field} bind:value={text} />
        </label>
      {/if}
      <div class="actions">
        <button
          type="button"
          class="btn"
          bind:this={cancelButton}
          onclick={() => answer(undefined)}
        >
          {t.common.cancel}
        </button>
        {#if asking.current.alternative}
          <button type="button" class="btn" onclick={() => answer('alternative')}>
            {asking.current.alternative}
          </button>
        {/if}
        <button
          type="submit"
          class="btn"
          class:btn-danger={asking.current.danger}
          class:btn-primary={!asking.current.danger}
          bind:this={actionButton}
        >
          {asking.current.action}
        </button>
      </div>
    </form>
  {/if}
</dialog>

<style>
  dialog {
    width: min(28rem, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    background: var(--bg);
    color: var(--text);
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
    white-space: pre-line;
  }

  /* A long title or address wraps anywhere instead of widening the dialog. */
  .subject {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .details {
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .field {
    display: grid;
    gap: var(--space-1);
    margin-bottom: 0.75rem;
  }

  /*
   * Wrapping where they do not fit side by side (a narrow window, a long label in German):
   * a button that would not fit takes a row of its own, none is cut off.
   */
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
