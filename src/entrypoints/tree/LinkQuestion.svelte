<script lang="ts">
  import { untrack } from 'svelte';
  import { addTexts } from '@/lib/i18n';
  import { asking, type Question } from '@/lib/ui/ask.svelte';
  import { askAboutLink, type LinkMenuKind } from './link-ask';
  import type { MoveQuestion, TreeClient } from './tree-client.svelte';

  /**
   * The questions from the browser's menus ("Add link to", "Add this page to", "Move this tab
   * to" used on a page kept private) that the background hands to the open Tab-Bat window
   * instead of opening Tab-Bat's small window: the same question (`askAboutLink`) as a dialog
   * here, one at a time in the order they came, each once no other question of this view is
   * open. Nothing goes over without the yes; the background decides again. Esc, "Cancel" or
   * another question taking the dialog's place is a no. When the view closes, or its
   * connection to the background ends, the background counts every question it holds as a no;
   * after a new connection the questions of the old one end here with the notice that they no
   * longer wait.
   */
  let { client }: { client: TreeClient } = $props();

  /** The question being asked now, with the connection it came over. */
  let current = $state<{ token: string; menu: LinkMenuKind; connection: number } | undefined>();
  /** The background's answer asked about last: each is asked about once. */
  let handled: unknown;
  /** The dialog shown for it, to tell when another took its place or to take it back. */
  let across = $state.raw<MoveQuestion | undefined>();
  let question: Question | undefined;

  /** Done with the question now: the next one may come. What it was about is forgotten. */
  function finish(): void {
    const token = current?.token;
    client.linkQuestions = client.linkQuestions.filter((q) => q.token !== token);
    if (token !== undefined && client.linkWaiting?.token === token) client.linkWaiting = undefined;
    current = undefined;
    across = undefined;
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
        const shown = { across, question };
        finish();
        if (shown.across && client.confirmAcross === shown.across) client.confirmAcross = undefined;
        // Its promise answers no, which finds nothing to cancel any more.
        if (shown.question && asking.current === shown.question) {
          asking.current.answer(undefined);
        }
      }
      client.linkQuestions = client.linkQuestions.filter((q) => q.connection === now);
      client.showNotice(addTexts(old[0]!.menu).gone);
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
      // Nothing waits any more (the background started anew, or the tab is gone).
      client.showNotice(addTexts(asked.menu).gone);
      return finish();
    }
    // Without a target: the background has the small window pick another and said so.
    if (!link.ask) return finish();
    const token = asked.token;
    askAboutLink(client, token, asked.menu, { ...link, ask: link.ask }, () => no(token), {
      yes: () => {
        across = undefined;
        question = undefined;
      },
      subject: link.title,
    });
    if (link.nodeId !== undefined) across = client.confirmAcross;
    else question = asking.current;
  });

  // The tree's question for a tab replaced by another before it was answered: a no.
  $effect(() => {
    if (across && client.confirmAcross !== across) {
      across = undefined;
      no();
    }
  });
</script>
