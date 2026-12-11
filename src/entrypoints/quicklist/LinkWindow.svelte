<script lang="ts">
  import { onDestroy } from 'svelte';
  import { addTexts, t } from '@/lib/i18n';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import { confirmAction } from '@/lib/ui/ask.svelte';
  import { listOf } from '@/lib/tree/lists';
  import { windowOf } from '@/lib/tree/rules';
  import ConfirmAcross from '../tree/ConfirmAcross.svelte';
  import QuickList from '../tree/QuickList.svelte';
  import { TreeClient } from '../tree/tree-client.svelte';

  /**
   * Tab-Bat's small window for a link, page or tab from the browser's menus ("Tab-Bat: Add link
   * to ›", "Tab-Bat: Add this page to ›", "Tab-Bat: Move this tab to ›", by `menu`): "Find a
   * target …" picks one in the quick list, and a link or page from a private page asks before
   * it goes into a normal list. A tab to move asks what dropping it at the target asks (the
   * tree's question, `ConfirmAcross`, here always asked). It waits in the background under
   * `token`; the background decides whether to ask, and adds or moves it.
   */
  let { token, menu = 'link' }: { token: string; menu?: 'link' | 'page' | 'move' } = $props();
  const texts = $derived(addTexts(menu));

  const client = new TreeClient();
  client.connect();
  // Which lists are private, for their mark in the list.
  client.watchLists();

  let askedFor = false;
  $effect(() => {
    if (client.loaded && !askedFor) {
      askedFor = true;
      client.send({ type: 'link-ask', token });
    }
  });

  const waiting = $derived(client.linkWaiting?.token === token ? client.linkWaiting : undefined);
  const link = $derived(waiting?.link);
  let finished = false;
  let closing: ReturnType<typeof setTimeout> | undefined;
  // Nothing runs after the window's content is gone (as at the end of a test).
  onDestroy(() => clearTimeout(closing));

  /** Done: the link went in, or the user does not want it. */
  function close(cancel: boolean): void {
    if (finished) return;
    finished = true;
    if (cancel) client.send({ type: 'link-cancel', token });
    // A moment for the message to leave before the window goes.
    closing = setTimeout(() => window.close(), 100);
  }

  $effect(() => {
    if (waiting?.added) close(false);
  });

  /** The window of a tab to move: not offered as its target. */
  const ownWindow = $derived.by(() => {
    const id = link?.nodeId === undefined ? undefined : windowOf(client.nodes, link.nodeId)?.id;
    return id === undefined ? undefined : new Set([id]);
  });

  /** The question before a link leaves a private page's list, asked once per target. */
  let askedTarget: string | undefined;
  $effect(() => {
    const ask = link?.ask;
    if (!ask || ask.targetId === askedTarget) return;
    askedTarget = ask.targetId;
    const nodeId = link?.nodeId;
    if (nodeId !== undefined) {
      // A tab: the question of a drop there, whatever "do not ask again" says.
      client.acrossOrNot(
        [nodeId],
        listOf(client.nodes, ask.targetId),
        ({ reopen, leave }) =>
          client.send({
            type: 'link-add',
            token,
            targetId: ask.targetId,
            confirmed: true,
            ...(reopen ? { reopen } : {}),
            ...(leave ? { leave } : {}),
          }),
        { always: true, cancel: () => close(true) },
      );
      return;
    }
    const from = link?.fromPrivate;
    void confirmAction({
      title: from?.list ? texts.askPrivateList(from.list) : texts.askPrivateWindow,
      text: texts.askText(ask.label),
      action: texts.add,
      // The focus on "Cancel": a key still held or typed for the page a moment before must
      // not answer it, as for the tree's question out of a private list.
      danger: true,
    }).then((yes) => {
      if (yes) client.send({ type: 'link-add', token, targetId: ask.targetId, leave: true });
      else close(true);
    });
  });
</script>

<svelte:window onpagehide={() => close(true)} />

<div class="window">
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p class="message" role="status">{waiting && !link && !waiting.added ? texts.gone : ''}</p>
  {#if waiting && !link && !waiting.added}
    <div class="actions">
      <button type="button" class="btn" onclick={() => close(false)}>{t.linkMenu.close}</button>
    </div>
  {:else if link}
    <div class="head">
      <h1>{texts.pickHeading}</h1>
      <p class="link" title={link.url}>{link.title}</p>
    </div>
    {#if client.loaded}
      <QuickList
        {client}
        onClose={() => close(true)}
        onReveal={() => undefined}
        pickHint={texts.pickHint}
        leaveOut={ownWindow}
        onPick={(entry) => client.send({ type: 'link-add', token, targetId: entry.id })}
      />
    {/if}
  {/if}
</div>

<AskDialog />
<ConfirmAcross {client} />

<style>
  :global(body) {
    margin: 0;
  }

  .window {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  .window > :global(.quick) {
    flex: 1;
    min-height: 0;
  }

  .head {
    padding: var(--space-2, 0.5rem) 0.75rem;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
  }

  h1 {
    margin: 0;
    font-size: 1rem;
  }

  /* Wraps instead of being cut: where addresses differ is often their end. */
  .link {
    margin: 0.2rem 0 0;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .message {
    margin: 0;
    padding: 1rem 0.75rem;
  }

  .message:empty {
    padding: 0;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    padding: 0 0.75rem 0.75rem;
  }
</style>
