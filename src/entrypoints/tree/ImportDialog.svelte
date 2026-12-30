<script lang="ts">
  import { explainError } from '@/lib/errors';
  import { tick } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import {
    listWindows,
    readImportFile,
    readPickedFile,
    selectWindows,
    type BackupData,
    type ImportFile,
    type ImportWindow,
  } from '@/lib/backup';
  import { chosenState, groupWindows } from '@/lib/import/window-groups';
  import type { SettingsAnswer } from '@/lib/messages';
  import { isStorageFile } from '@/lib/sync/backup-envelope';
  import { envelopeParts } from '@/lib/sync/format';
  import { serverSetting, syncSetting } from '@/lib/settings';
  import { sharesLists } from '@/lib/sync/sync-state';
  import { importOptions } from '@/lib/tree-window';
  import { listsHeld } from '@/lib/tree/lists-held';
  import type { ListId } from '@/lib/tree/types';
  import { t } from '@/lib/i18n';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { openAskingKey } from './envelope-key';
  import type { TreeClient } from './tree-client.svelte';

  let { client }: { client: TreeClient } = $props();

  let dialog: HTMLDialogElement;
  let file = $state<ImportFile | undefined>();
  let fileName = $state('');
  let filter = $state('');
  /** Whether everything in the tree goes first. Off by default, every time. */
  let replace = $state(false);
  const selected = new SvelteSet<string>();
  /** Keys for the private lists in the file; empty: the keys on this device. */
  let keyText = $state('');
  /** For a list taken along with a passphrase when leaving it. */
  let passphrase = $state('');
  const passphraseCount = $derived(
    file?.backup.sealed?.filter((entry) => entry.passphrase).length ?? 0,
  );
  const sealedCount = $derived(file?.backup.sealed?.length ?? 0);
  /** Keys of the private lists opened here, as codes, for the import to keep them. */
  let listKeys = $state<Record<string, string>>({});
  /** Opening the private lists: busy, or what it said. */
  let unsealing = $state(false);
  let unsealNote = $state<string | undefined>();

  /** The codes and the passphrase typed in, one per entry. */
  function enteredCodes(): string[] {
    const keys = keyText
      .split(/[\n,;]+|(?=TBK)/i)
      .map((key) => key.trim())
      .filter(Boolean);
    if (passphrase) keys.push(passphrase);
    return keys;
  }

  /** Opens the private lists so that their windows can be chosen like the others. */
  async function unseal() {
    if (!file || unsealing) return;
    unsealing = true;
    unsealNote = undefined;
    try {
      const reply = (await browser.runtime
        .sendMessage({
          type: 'import-unseal',
          data: $state.snapshot(file.backup),
          keys: enteredCodes(),
          // Opened in an earlier round: each keeps the key that opened it.
          listKeys: $state.snapshot(listKeys),
        })
        // ignore: no answer: handled right below like a refusal.
        .catch(() => undefined)) as
        | SettingsAnswer<{ data: BackupData; locked: number; listKeys: Record<string, string> }>
        | undefined;
      if (!reply?.ok) {
        unsealNote = reply ? reply.error : t.dialogs.importUnsealFailed;
        return;
      }
      const opened = reply.value;
      const before = listKeys;
      // A key held for a list is never replaced by a later answer.
      listKeys = { ...opened.listKeys, ...before };
      file = { ...file, backup: opened.data };
      // What was opened starts unchosen, as the whole dialog does: opening a list to look
      // into it does not put it into the import.
      const nowOpened = Object.keys(opened.listKeys).filter((id) => !Object.hasOwn(before, id));
      const openedWindows = listWindows(opened.data).filter((w) =>
        nowOpened.includes(w.listId),
      ).length;
      unsealNote = opened.locked > 0 ? t.dialogs.importStillLocked(opened.locked) : undefined;
      keyText = '';
      passphrase = '';
      if (nowOpened.length > 0) {
        // Emptied first: a status region speaks only a text that changed, and a second list
        // opened may come with the same numbers.
        openedSaid = '';
        await tick();
        openedSaid = t.dialogs.importOpened(nowOpened.length, openedWindows);
        await focusOpened(nowOpened);
      }
    } finally {
      unsealing = false;
    }
  }

  /** What "Open" opened, said to screen readers (the group appears above, out of sight). */
  let openedSaid = $state('');

  /**
   * After "Open": the focus to what it opened, the first such list's checkbox, when the key
   * field and the button went with the last list to open (the focus would fall to the page).
   */
  async function focusOpened(lists: readonly string[]) {
    await tick();
    if (dialog.contains(document.activeElement) && document.activeElement !== dialog) return;
    const group = [...dialog.querySelectorAll<HTMLElement>('[data-list]')].find((element) =>
      lists.includes(element.dataset.list ?? ''),
    );
    (
      group?.querySelector<HTMLElement>('input[type="checkbox"]') ??
      dialog.querySelector<HTMLElement>('.windows input[type="checkbox"]')
    )?.focus();
  }

  /** A storage location is set up: "replace" empties the lists on the other devices too. */
  let shared = $state(false);

  const windows = $derived(file ? listWindows(file.backup) : []);
  /** Only private lists, none opened yet: nothing to filter or choose until they are. */
  const onlySealed = $derived(sealedCount > 0 && windows.length === 0);
  /** How many lists the windows come from. */
  const listCount = $derived(new Set(windows.map((w) => w.listId)).size);
  /** Where the windows go: `keep` (each into its list), or one list here. */
  let target = $state<ListId | 'keep'>('keep');
  const targets: { id: ListId | 'keep'; name: string }[] = $derived([
    ...(listCount > 1 || (listCount === 1 && file?.backup.lists)
      ? [{ id: 'keep' as const, name: t.dialogs.importKeepLists }]
      : []),
    ...client.activeLists.map((l) => ({ id: l.id, name: client.listLabel(l) })),
  ]);
  const visible = $derived(
    windows.filter((w) => w.label.toLowerCase().includes(filter.trim().toLowerCase())),
  );
  /**
   * The windows shown, by the list they come from; undefined: one flat list. A group shows
   * the windows the filter lets through; a private list still sealed only while nothing is
   * filtered, as none of its windows can match.
   */
  const groups = $derived.by(() => {
    const all = file
      ? groupWindows(file.backup, visible, {
          main: t.tree.mainList,
          locked: t.dialogs.importPrivateList,
        })
      : undefined;
    return all?.filter((group) => group.windows.length > 0 || (group.locked && !filter.trim()));
  });
  const selectedTabs = $derived(
    windows.filter((w) => selected.has(w.id)).reduce((sum, w) => sum + w.tabs, 0),
  );

  /**
   * A storage location's daily backup, opened by the background; the key asked for if needed.
   * One in parts goes with the files picked along with it (`others`), its parts among them.
   */
  async function openStorageFile(text: string, others: File[]): Promise<ImportFile | undefined> {
    const parts = envelopeParts(text) ? await Promise.all(others.map(readPickedFile)) : [];
    const opened = await openAskingKey((code) =>
      browser.runtime.sendMessage({
        type: 'import-envelope',
        text,
        ...(code ? { code } : {}),
        ...(parts.length > 0 ? { parts } : {}),
      }),
    );
    return opened && { backup: opened.data, source: 'tab-bat', skipped: 0 };
  }

  /**
   * Reads a file and shows its windows for selection. Errors appear as a notice. `others`:
   * files picked along with it, read only as the parts of a backup in parts.
   */
  export async function open(chosen: File, others: File[] = []) {
    try {
      const text = await readPickedFile(chosen);
      const read = isStorageFile(text)
        ? await openStorageFile(text, others)
        : readImportFile(text, importOptions());
      // The key was asked for and not given: nothing is opened.
      if (!read) return;
      file = read;
    } catch (error) {
      client.notice = explainError(error);
      return;
    }
    // Asked each time: the storage location may have been set up since.
    shared = sharesLists(await syncSetting.getValue(), await serverSetting.getValue());
    fileName = chosen.name;
    filter = '';
    replace = false;
    keyText = '';
    passphrase = '';
    listKeys = {};
    unsealNote = undefined;
    openedSaid = '';
    target = targets[0]?.id ?? 'keep';
    selected.clear();
    dialog.showModal();
  }

  function toggle(id: string) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }

  /** Chooses or leaves the given windows: all shown, or those of one list. */
  function choose(chosen: readonly ImportWindow[], select: boolean) {
    for (const w of chosen) {
      if (select) selected.add(w.id);
      else selected.delete(w.id);
    }
  }

  async function importSelected() {
    if (!file || (selected.size === 0 && sealedCount === 0)) return;
    const keys = enteredCodes();
    if (
      replace &&
      !(await confirmAction({
        title: t.dialogs.replaceTitle,
        text: t.dialogs.replaceConfirm(
          shared ? listsHeld(client.nodes.values(), client.lists) : [],
        ),
        action: t.dialogs.replaceAction,
        danger: true,
      }))
    ) {
      return;
    }
    client.send({
      type: 'import',
      data: selectWindows(file.backup, selected),
      ...(replace ? { replace } : {}),
      ...(keys.length > 0 ? { keys } : {}),
      ...(Object.keys(listKeys).length > 0 ? { listKeys: $state.snapshot(listKeys) } : {}),
      // Only where there is a choice; else as before (where new windows go).
      ...(targets.length > 1 ? { target } : {}),
    });
    dialog.close();
    file = undefined;
  }
</script>

{#snippet windowItem(w: ImportWindow)}
  <li>
    <label>
      <input type="checkbox" checked={selected.has(w.id)} onchange={() => toggle(w.id)} />
      <span class="label" class:unnamed={!w.named}>{w.label}</span>
      <span class="muted">
        {t.common.tabs(w.tabs)}{w.wasOpen ? t.dialogs.wasOpen : ''}
      </span>
    </label>
  </li>
{/snippet}

<dialog aria-labelledby="importdialog-title" bind:this={dialog} onclose={() => (file = undefined)}>
  {#if file}
    <h2 id="importdialog-title">
      {{
        'tabs-outliner': t.dialogs.importFromTabsOutliner,
        bookmarks: t.dialogs.importFromBookmarks,
        onetab: t.dialogs.importFromOneTab,
        'onetab-html': t.dialogs.importFromOneTab,
        addresses: t.dialogs.importAddresses,
        'session-buddy': t.dialogs.importFromSessionBuddy,
        'tab-bat': t.dialogs.importTitle,
      }[file.source]}
    </h2>
    <p class="explain">
      {onlySealed
        ? t.dialogs.importOnlySealed(fileName)
        : t.dialogs.importExplain(fileName, windows.length)}
      {#if file.skipped > 0}
        {{
          bookmarks: t.dialogs.importSkippedBookmarks,
          onetab: t.dialogs.importSkippedLines,
          addresses: t.dialogs.importSkippedLines,
          'onetab-html': t.dialogs.importSkippedOneTabHtml,
          'session-buddy': t.dialogs.importSkippedSessionBuddy,
          'tabs-outliner': t.dialogs.importSkipped,
          'tab-bat': t.dialogs.importSkipped,
        }[file.source](file.skipped)}
      {/if}
    </p>

    {#if !onlySealed}
      <div class="controls">
        <input
          type="search"
          placeholder={t.dialogs.filterWindows}
          aria-label={t.dialogs.filterWindows}
          bind:value={filter}
        />
        <button class="btn" type="button" onclick={() => choose(visible, true)}>
          {t.dialogs.selectAll}
        </button>
        <button class="btn" type="button" onclick={() => choose(visible, false)}>
          {t.dialogs.selectNone}
        </button>
      </div>

      <ul class="windows">
        {#if groups}
          {#each groups as group, index (group.listId)}
            {@const headId = `importdialog-list-${index}`}
            {@const state = chosenState(group.windows, selected)}
            <li class="group" data-list={group.listId}>
              <div class="list-name">
                {#if group.windows.length > 0}
                  <label>
                    <input
                      type="checkbox"
                      checked={state === 'all'}
                      indeterminate={state === 'some'}
                      onchange={(event) => choose(group.windows, event.currentTarget.checked)}
                    />
                    <span class="label" id={headId}>{group.name}</span>
                    <span class="muted">{t.common.windows(group.windows.length)}</span>
                  </label>
                {:else}
                  <span class="label" id={headId}>{group.name}</span>
                {/if}
                {#if group.locked}
                  <span class="muted locked">{t.dialogs.importLockedList}</span>
                {/if}
              </div>
              {#if group.windows.length > 0}
                <ul aria-labelledby={headId}>
                  {#each group.windows as w (w.id)}
                    {@render windowItem(w)}
                  {/each}
                </ul>
              {/if}
            </li>
          {:else}
            <li class="muted">{t.dialogs.noWindowMatches}</li>
          {/each}
        {:else}
          {#each visible as w (w.id)}
            {@render windowItem(w)}
          {:else}
            <li class="muted">{t.dialogs.noWindowMatches}</li>
          {/each}
        {/if}
      </ul>
    {/if}

    {#if sealedCount > passphraseCount}
      <label class="keys">
        {t.dialogs.importSealed(sealedCount - passphraseCount)}
        <textarea rows="2" placeholder="TBK-…" bind:value={keyText}></textarea>
      </label>
    {/if}
    {#if passphraseCount > 0}
      <label class="keys">
        {t.dialogs.importPassphrase}
        <input type="password" autocomplete="off" bind:value={passphrase} />
      </label>
    {/if}
    {#if sealedCount > 0}
      <div class="unseal">
        <button type="button" class="btn" disabled={unsealing} onclick={() => void unseal()}>
          {t.dialogs.importUnseal}
        </button>
        <span class="muted">{unsealNote ?? t.dialogs.importUnsealHint}</span>
      </div>
    {/if}

    <p class="sr-only" role="status">{openedSaid}</p>

    {#if targets.length > 1}
      <label class="target">
        {t.dialogs.importInto}
        <select bind:value={target}>
          {#each targets as option (option.id)}
            <option value={option.id}>{option.name}</option>
          {/each}
        </select>
      </label>
    {/if}

    <label class="replace" class:on={replace}>
      <input type="checkbox" bind:checked={replace} />
      {t.dialogs.replaceAll}
      <span class="replace-hint">{t.dialogs.replaceHint(shared)}</span>
    </label>

    <div class="footer">
      <span class="muted">{t.dialogs.selectedCount(selected.size, selectedTabs)}</span>
      <button class="btn" type="button" onclick={() => dialog.close()}>{t.common.cancel}</button>
      <button
        type="button"
        class="btn btn-primary"
        class:danger={replace}
        disabled={selected.size === 0 && sealedCount === 0}
        onclick={importSelected}
      >
        {replace ? t.dialogs.replaceAndImport : t.dialogs.importButton}
      </button>
    </div>
  {/if}
</dialog>

<style>
  dialog {
    width: min(30rem, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
  }

  .unseal {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    margin: 0 0 0.5rem;
    font-size: 0.9em;
  }

  .keys {
    display: grid;
    gap: 0.25rem;
    margin: 0.5rem 0;
    font-size: 0.9em;
  }

  .keys textarea,
  .keys input {
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1.05rem;
  }

  .explain,
  .muted {
    color: var(--text-muted);
  }

  .explain {
    margin-top: 0;
    font-size: 0.9em;
  }

  input[type='search'] {
    padding: 0.2rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
  }

  .replace {
    display: block;
    margin: 0.6rem 0 0;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--danger);
    border-radius: 6px;
    color: var(--danger);
    font-weight: 600;
    cursor: pointer;
  }

  .replace.on {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
  }

  .replace-hint {
    display: block;
    margin: 0.2rem 0 0 1.5rem;
    color: var(--text-muted);
    font-size: 0.85em;
    font-weight: 400;
  }

  .controls {
    display: flex;
    gap: 0.4rem;
    margin-bottom: 0.5rem;
  }

  .controls input {
    flex: 1;
    min-width: 0;
  }

  .windows {
    max-height: 50vh;
    margin: 0 0 0.75rem;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    border-top: 1px solid var(--border);
  }

  li {
    padding: 0.25rem 0;
    border-bottom: 1px solid var(--border);
  }

  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .unnamed {
    font-style: italic;
  }

  /* The buttons wrap below the count where they do not fit beside it (narrow, German). */
  .footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: center;
    gap: 0.4rem;
  }

  .footer .muted {
    flex: 1 1 8rem;
    font-size: 0.9em;
  }

  /* The lists of the file: a head with its checkbox, its windows indented below. */
  .windows > li.group {
    padding: 0;
  }

  .list-name {
    padding: 0.35rem 0;
    font-weight: 700;
  }

  .list-name .muted {
    font-weight: 400;
  }

  .locked {
    display: block;
    font-size: 0.9em;
  }

  .group ul {
    margin: 0;
    padding: 0 0 0 1.5rem;
    list-style: none;
    border-top: 1px solid var(--border);
  }

  .group li:last-child {
    border-bottom: none;
  }

  /* The choice may wrap below its label and shrink: never wider than the dialog. */
  .target {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: center;
    margin: 0.5rem 0;
  }

  .target select {
    flex: 1 1 12rem;
    min-width: 0;
    max-width: 100%;
  }
</style>
