<script lang="ts">
  /**
   * Leaving a private list: asks whether to take a copy along as a file (sealed with a
   * passphrase, or in the clear when the user wants that) and shows the list's key, which
   * the automatic backups need. A list none of whose entries this device holds (not in the
   * tree, parked or read into its record) gets no copy: it would be empty, and a user who leaves trusting it on the last
   * device with the key loses the list. The dialog says so instead.
   */
  import { t } from '@/lib/i18n';
  import { LEAVE_PASSPHRASE_MIN, passphraseFits, type LeaveCopy } from '@/lib/lists/leave';

  let { loadKey }: { loadKey: (listId: string) => Promise<string> } = $props();

  let dialog = $state<HTMLDialogElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let name = $state('');
  let listId = $state('');
  let openPrivately = $state(false);
  let mode = $state<'passphrase' | 'plain' | 'none'>('passphrase');
  let passphrase = $state('');
  let again = $state('');
  let key = $state<string | undefined>();
  let copied = $state(false);
  /**
   * No copy to take along: no entry of the list on this device ("empty"), or what it holds of
   * the list cannot be read ("damaged"). Either way the dialog says so instead of offering a
   * copy that would be empty.
   */
  let noCopy = $state<'empty' | 'damaged' | undefined>();
  let resolve: ((copy: LeaveCopy | undefined) => void) | undefined;

  const mismatch = $derived(mode === 'passphrase' && again !== '' && passphrase !== again);
  const tooShort = $derived(
    mode === 'passphrase' && passphrase !== '' && !passphraseFits(passphrase),
  );
  const ready = $derived(
    mode !== 'passphrase' || (passphraseFits(passphrase) && passphrase === again),
  );

  /** Asks; undefined if cancelled. */
  export function open(list: {
    id: string;
    name: string;
    openPrivately: boolean;
    noCopy?: 'empty' | 'damaged';
  }): Promise<LeaveCopy | undefined> {
    resolve?.(undefined);
    name = list.name;
    listId = list.id;
    openPrivately = list.openPrivately;
    noCopy = list.noCopy;
    mode = noCopy ? 'none' : 'passphrase';
    passphrase = '';
    again = '';
    key = undefined;
    copied = false;
    dialog?.showModal();
    queueMicrotask(() => cancelButton?.focus());
    return new Promise((done) => (resolve = done));
  }

  function finish(copy: LeaveCopy | undefined) {
    const done = resolve;
    resolve = undefined;
    // Nothing of the passphrase stays in the page.
    passphrase = '';
    again = '';
    key = undefined;
    dialog?.close();
    done?.(copy);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!ready) return;
    finish(mode === 'passphrase' ? { mode, passphrase } : { mode });
  }

  async function showKey() {
    // ignore: not readable: no key is shown, the user can still leave with a passphrase.
    key = await loadKey(listId).catch(() => undefined);
  }

  async function copyKey() {
    if (!key) return;
    // ignore: not copied: the key is still shown to copy by hand.
    await navigator.clipboard.writeText(key).catch(() => undefined);
    copied = true;
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="leave-title"
  oncancel={(event) => {
    event.preventDefault();
    finish(undefined);
  }}
>
  <form onsubmit={submit}>
    <h2 id="leave-title">{t.options.listLeaveTitle(name)}</h2>
    <p>{t.options.listLeaveConfirm(name)} {t.options.listPrivateWindowsGo(openPrivately)}</p>

    {#if noCopy}
      <p class="nothing-here">
        {noCopy === 'damaged' ? t.options.listLeaveDamaged : t.options.listLeaveNothingHere}
      </p>
    {:else}
      <fieldset>
        <legend>{t.options.leaveCopyLegend}</legend>
        <label class="choice">
          <input type="radio" bind:group={mode} value="passphrase" />
          <span>
            {t.options.leaveCopyPassphrase}
            <span class="hint">{t.options.leaveCopyPassphraseHint}</span>
          </span>
        </label>
        {#if mode === 'passphrase'}
          <div class="fields">
            <label>
              {t.options.leavePassphrase}
              <input
                type="password"
                autocomplete="new-password"
                minlength={LEAVE_PASSPHRASE_MIN}
                bind:value={passphrase}
              />
            </label>
            <span class="hint" class:short={tooShort}>
              {t.options.leavePassphraseMin(LEAVE_PASSPHRASE_MIN)}
            </span>
            <label>
              {t.options.leavePassphraseAgain}
              <input type="password" autocomplete="new-password" bind:value={again} />
            </label>
            {#if mismatch}<span class="warning" role="alert">
                {t.options.leavePassphraseMismatch}
              </span>{/if}
          </div>
        {/if}
        <label class="choice">
          <input type="radio" bind:group={mode} value="plain" />
          <span>{t.options.leaveCopyPlain}</span>
        </label>
        {#if mode === 'plain'}
          <p class="warning" role="alert">{t.options.leaveCopyPlainWarning}</p>
        {/if}
        <label class="choice">
          <input type="radio" bind:group={mode} value="none" />
          <span>{t.options.leaveCopyNone}</span>
        </label>
      </fieldset>
    {/if}

    <p class="key">
      {t.options.leaveKeyHint}
      {#if key}
        <code>{key}</code>
        <button class="btn" type="button" onclick={() => void copyKey()}>
          {copied ? t.options.leaveKeyCopied : t.options.leaveKeyCopy}
        </button>
      {:else}
        <button class="btn" type="button" onclick={() => void showKey()}>
          {t.options.listShowKey}
        </button>
      {/if}
    </p>

    <div class="actions">
      <button type="button" class="btn" bind:this={cancelButton} onclick={() => finish(undefined)}>
        {t.common.cancel}
      </button>
      <button type="submit" class="btn btn-danger" disabled={!ready}>
        {t.options.listLeaveAction}
      </button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(32rem, calc(100vw - 2rem));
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
  }

  p {
    margin: 0 0 0.75rem;
  }

  fieldset {
    display: grid;
    gap: var(--space-2, 0.5rem);
    margin: 0 0 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-m, 6px);
  }

  .choice {
    display: flex;
    gap: var(--space-2, 0.5rem);
    align-items: flex-start;
  }

  .hint {
    display: block;
    color: var(--text-muted);
    font-size: 0.9em;
  }

  .fields {
    display: grid;
    gap: var(--space-1, 0.25rem);
    margin-left: 1.6rem;
  }

  .fields label {
    display: grid;
    gap: 0.15rem;
  }

  .hint.short {
    color: var(--danger);
  }

  .warning {
    margin: 0 0 0 1.6rem;
    color: var(--danger);
  }

  .key code {
    display: block;
    margin: 0.25rem 0;
    word-break: break-all;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2, 0.5rem);
  }
</style>
