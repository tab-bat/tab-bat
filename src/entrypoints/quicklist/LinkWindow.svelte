<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '@/lib/i18n';
  import AskDialog from '@/lib/ui/AskDialog.svelte';
  import { askAboutLink } from '../tree/link-ask';
  import QuickList from '../tree/QuickList.svelte';
  import { TreeClient } from '../tree/tree-client.svelte';

  /**
   * Tab-Bat's small window for a link from the browser's menu ("Tab-Bat: Add link to ›"): "Find
   * a target …" picks one in the quick list, and a link from a private page asks before it goes
   * into a normal list (`askAboutLink`). It waits in the background under `token`; the
   * background decides whether to ask, and adds it. With the Tab-Bat window open, that window
   * asks instead (`LinkQuestion`).
   */
  let { token }: { token: string } = $props();
  const texts = t.linkMenu;

  const client = new TreeClient();
  client.connect();
  // Which lists are private, for their mark in the list.
  client.watchLists();

  let askedFor = false;
  /** The connection the link was asked for over: the background holds it only for that one. */
  let askedOn = $state<number | undefined>();
  $effect(() => {
    if (client.loaded && !askedFor) {
      askedFor = true;
      askedOn = client.connection;
      client.send({ type: 'link-ask', token });
    }
  });

  const waiting = $derived(client.linkWaiting?.token === token ? client.linkWaiting : undefined);
  const link = $derived(waiting?.link);
  /**
   * The connection it was asked over ended: the background stopped and forgot the link (what
   * waits from the link menu is kept in its memory only). Said at once, as a pick now would go
   * nowhere, without a word.
   */
  const lost = $derived(
    askedOn !== undefined &&
      !waiting?.added &&
      (!client.connected || client.connection !== askedOn),
  );
  const gone = $derived(lost || (waiting !== undefined && !link && !waiting.added));
  let finished = false;
  let closing: ReturnType<typeof setTimeout> | undefined;
  // Nothing runs after the window's content is gone (as at the end of a test).
  onDestroy(() => clearTimeout(closing));

  /**
   * Done: the link goes in, or the user does not want it. With an answer the background closes
   * this window itself (a timer here can be held back while the window is covered).
   */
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

  /**
   * The question before a link leaves a private page's list, or goes where it is already: once
   * for each time the background asks.
   */
  let asked: unknown;
  $effect(() => {
    const ask = link?.ask;
    if (!link || !ask || link === asked) return;
    asked = link;
    askAboutLink(client, token, 'link', { ...link, ask }, () => close(true));
  });
</script>

<svelte:window onpagehide={() => close(true)} />

<div class="window">
  <!-- Always there, so that screen readers hear it when it is filled. -->
  <p class="message" role="status">
    {gone ? texts.gone : client.noAnswer !== undefined ? texts.noAnswer : ''}
  </p>
  {#if gone}
    <div class="actions">
      <button type="button" class="btn" onclick={() => close(false)}>{texts.close}</button>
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
        onPick={(entry) => client.send({ type: 'link-add', token, targetId: entry.id })}
      />
    {/if}
  {/if}
</div>

<AskDialog />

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
