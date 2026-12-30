<script lang="ts">
  import { untrack } from 'svelte';
  import { t } from '@/lib/i18n';
  import { asking, type Question } from '@/lib/ui/ask.svelte';
  import { askAboutLink } from './link-ask';
  import type { TreeClient } from './tree-client.svelte';

  /**
   * The questions from the browser's menu ("Add link to" on a page kept private) that the
   * background hands to the open Tab-Bat window instead of opening Tab-Bat's small window: the same
   * question (`askAboutLink`) as a dialog here, one at a time in the order they came, each once no
   * other question of this view is open. Nothing goes over without the yes; the background decides
   * again. Esc, "Cancel" or another question taking the dialog's place is a no. When the view
   * closes, or its connection to the background ends, the background counts every question it holds
   * as a no; after a new connection the questions of the old one end here with the notice that they
   * no longer wait.
   */
  let { client }: { client: TreeClient } = $props();

  /** The question being asked now, with the connection it came over. */
  let current = $state<{ token: string; connection: number } | undefined>();
  /** The background's answer asked about last: each is asked about once. */
  let handled: unknown;
  /** The dialog shown for it, to take it back. */
  let question: Question | undefined;

  /** Done with the question now: the next one may come. What it was about is forgotten. */
  function finish(): void {
    const token = current?.token;
    client.linkQuestions = client.linkQuestions.filter((q) => q.token !== token);
    if (token !== undefined && client.linkWaiting?.token === token) client.linkWaiting = undefined;
    current = undefined;
    question = undefined;
  }

  /** The answer to the question under `token` is no: nothing goes over. */
  function no(token: string | undefined = current?.token): void {
    if (!current || current.token !== token) return;
    client.send({ type: 'link-cancel', token });
    finish();
  }

  // A new connection: the background forgot the questions of the old one (a view that
  // disconnects counts as no, a background that started anew holds nothing). They end here,
  // also one whose `link-ask` was lost in between, so that the next ones are not held up.
  $effect(() => {
    const now = client.connection;
    const old = client.linkQuestions.filter((q) => q.connection !== now);
    if (old.length === 0) return;
    untrack(() => {
      const was = current;
      if (was && was.connection !== now) {
        const shown = question;
        finish();
        // Its promise answers no, which finds nothing to cancel any more.
        if (shown && asking.current === shown) asking.current.answer(undefined);
      }
      client.linkQuestions = client.linkQuestions.filter((q) => q.connection === now);
      client.showNotice(t.linkMenu.gone);
    });
  });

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
      // Nothing waits any more (the background started anew).
      client.showNotice(t.linkMenu.gone);
      return finish();
    }
    // Without a target: the background has the small window pick another and said so.
    if (!link.ask) return finish();
    const token = asked.token;
    askAboutLink(client, token, 'link', { ...link, ask: link.ask }, () => no(token), {
      yes: () => (question = undefined),
      subject: link.title,
    });
    question = asking.current;
  });
</script>
