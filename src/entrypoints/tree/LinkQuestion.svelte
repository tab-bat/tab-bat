<script lang="ts">
  import { untrack } from 'svelte';
  import { addTexts } from '@/lib/i18n';
  import { asking } from '@/lib/ui/ask.svelte';
  import { askAboutLink, type LinkMenuKind } from './link-ask';
  import type { MoveQuestion, TreeClient } from './tree-client.svelte';

  /**
   * The questions from the browser's menus ("Add link to", "Add this page to", "Move this tab
   * to" used on a page kept private) that the background hands to this view, the open Tab-Bat
   * window or side panel, instead of opening Tab-Bat's small window: the same question
   * (`askAboutLink`) as a dialog here, one at a time in the order they came, each once no other
   * question of this view is open. Nothing goes over without the yes; the background decides
   * again. Esc, "Cancel" or another question taking the dialog's place is a no. When the view
   * closes, the background counts every question it holds as a no.
   */
  let { client }: { client: TreeClient } = $props();

  /** The question being asked now. */
  let current = $state<{ token: string; menu: LinkMenuKind } | undefined>();
  /** The background's answer asked about last: each is asked about once. */
  let handled: unknown;
  /** The tree's question for a tab while it is open, to tell when another took its place. */
  let across = $state.raw<MoveQuestion | undefined>();

  /** Done with the question now: the next one may come. */
  function finish(): void {
    const token = current?.token;
    client.linkQuestions = client.linkQuestions.filter((q) => q.token !== token);
    current = undefined;
    across = undefined;
  }

  /** The answer is no: nothing goes over. */
  function no(): void {
    if (!current) return;
    client.send({ type: 'link-cancel', token: current.token });
    finish();
  }

  // The next question, once the tree is here and no other question of this view is open.
  $effect(() => {
    const next = client.linkQuestions[0];
    if (!next || current || !client.loaded) return;
    if (asking.current || client.confirmAcross || client.confirmOpen) return;
    current = next;
    handled = untrack(() => client.linkWaiting);
    client.send({ type: 'link-ask', token: next.token });
  });

  // What the background says about it: ask, or done.
  $effect(() => {
    const reply = client.linkWaiting;
    const asked = current;
    if (!asked || !reply || reply === handled || reply.token !== asked.token) return;
    handled = reply;
    const link = reply.link;
    if (reply.added) return finish();
    if (!link) {
      // Nothing waits any more (the background started anew, or the tab is gone).
      client.showNotice(addTexts(asked.menu).gone);
      return finish();
    }
    // Without a target: the background has the small window pick another and said so.
    if (!link.ask) return finish();
    askAboutLink(client, asked.token, asked.menu, { ...link, ask: link.ask }, no, {
      yes: () => {
        across = undefined;
      },
      subject: link.title,
    });
    across = link.nodeId !== undefined ? client.confirmAcross : undefined;
  });

  // The tree's question for a tab replaced by another before it was answered: a no.
  $effect(() => {
    if (across && client.confirmAcross !== across) {
      across = undefined;
      no();
    }
  });
</script>
