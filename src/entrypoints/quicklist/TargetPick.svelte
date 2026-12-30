<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { t } from '@/lib/i18n';
  import {
    DEFAULT_LINK_RECENT,
    offersTarget,
    parseLinkRecent,
    targetSections,
    usedTargetsOf,
  } from '@/lib/tree/link-targets';
  import { targetQuickSections } from '@/lib/tree/quick-list';
  import type { TabNode } from '@/lib/tree/types';
  import { asking } from '@/lib/ui/ask.svelte';
  import Icon from '../tree/Icon.svelte';
  import { askAboutLink } from '../tree/link-ask';
  import QuickList from '../tree/QuickList.svelte';
  import type { TreeClient } from '../tree/tree-client.svelte';

  /**
   * The targets for the popup's tab: to move it there, or to add a copy of its page. The same
   * ones in the same order as "Move ›" in the tree and "Add link to" in the browser's menu
   * (`targetSections`); the search looks through all. The popup only sends what was picked: the
   * background decides whether to ask and does it, so that a popup that closes neither stops
   * what was agreed to nor leaves a question open (that counts as no).
   */
  let {
    client,
    currentWindowId,
    tab,
    copy,
    onBack,
    onDone,
  }: {
    client: TreeClient;
    currentWindowId: number | undefined;
    tab: TabNode;
    /** Adds a copy of its page instead of moving it. */
    copy: boolean;
    onBack: () => void;
    /** It is under way: the popup closes. */
    onDone: () => void;
  } = $props();

  /** The tab picked for, by the browser's id: shown at first, and meant whatever changes. */
  const tabId = untrack(() => tab.chromeTabId);
  const sections = $derived(
    targetQuickSections(
      client.nodes,
      targetSections(client.nodes, {
        offered: (target) => copy || offersTarget(client.nodes, [tab.id], target),
        used: usedTargetsOf(client.usedTargets),
        recentCount: parseLinkRecent(client.recentTargets) ?? DEFAULT_LINK_RECENT,
      }),
      { labelMode: client.windowLabel, unnamedGroup: t.treeItem.unnamedGroup },
    ),
  );
  const leaveOut = $derived(copy ? undefined : client.ownWindowOf([tab.id]));

  /** What was picked last; with a question open, the connection it came over. */
  let picked: { token: string; askedOn?: number } | undefined;
  /** Its answer handled last: each is asked about or said once. */
  let handled: unknown;
  /** Why nothing happened. */
  let said = $state('');

  function choose(targetId: string): void {
    if (tabId === null || tabId === undefined) return;
    // One at a time: the second click of a double click would do it twice.
    if (picked && (picked.askedOn !== undefined || client.stillAsks(picked.token))) return;
    said = '';
    picked = { token: crypto.randomUUID() };
    client.send({
      type: 'tab-to-target',
      token: picked.token,
      tabId,
      targetId,
      ...(copy ? { copy } : {}),
    });
  }

  // The background's answer: under way, a question first, or refused (it said why).
  $effect(() => {
    const reply = client.linkWaiting;
    if (!reply || !picked || reply === handled || reply.token !== picked.token) return;
    handled = reply;
    const { token } = picked;
    const { link } = reply;
    untrack(() => {
      if (reply.added) return onDone();
      if (!link?.ask) {
        picked = undefined;
        said = client.notice ?? t.linkMenu.notAdded;
        return;
      }
      picked = { token, askedOn: client.connection };
      askAboutLink(client, token, copy ? 'page' : 'move', { ...link, ask: link.ask }, () => {
        if (picked?.token !== token) return;
        picked = undefined;
        client.send({ type: 'link-cancel', token });
      });
    });
  });

  /** A no to the question about many tabs: the tab no longer waits, another target can be picked. */
  export function declined(): void {
    if (!picked) return;
    if (picked.askedOn !== undefined) client.send({ type: 'link-cancel', token: picked.token });
    picked = undefined;
  }

  /** The question about many tabs is about the tab here. */
  const asksMany = () =>
    client.confirmOpen?.request.type === 'tab-to-target' ||
    client.confirmOpen?.request.type === 'link-add';

  // A new connection: the background forgot what waited over the old one. Its question goes
  // without an answer; the targets are still here to pick again.
  $effect(() => {
    const now = client.connection;
    if (picked?.askedOn === undefined || picked.askedOn === now) return;
    picked = undefined;
    untrack(() => {
      asking.current?.answer(undefined);
      if (asksMany()) client.answerConfirmOpen(false);
      if (!client.confirmAcross) return;
      client.confirmAcross = undefined;
    });
    said = t.quickList.pickAgain;
  });

  // The tab closed, or the way back was taken, with a question open: that is a no.
  onDestroy(() => {
    if (asksMany()) {
      client.answerConfirmOpen(false);
      return declined();
    }
    if (picked?.askedOn === undefined) return;
    asking.current?.answer(undefined);
    const across = client.confirmAcross;
    client.confirmAcross = undefined;
    across?.cancel?.();
  });

  /** Esc on "Back"; the list's own Esc comes through `onClose`. */
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onBack();
  }
</script>

<!-- Catches Esc of its button only. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section aria-labelledby="pick-heading" onkeydown={onKeydown}>
  <div class="head">
    <div class="line">
      <button type="button" onclick={onBack}>
        <Icon name="chev-left" />
        {t.quickList.back}
      </button>
      <h1 id="pick-heading">{copy ? t.quickList.copyTab : t.quickList.moveTab}</h1>
    </div>
    <p class="tab" title={tab.url}>{tab.title || tab.url}</p>
  </div>
  <QuickList
    {client}
    {currentWindowId}
    popup
    {sections}
    {leaveOut}
    pickHint={copy ? t.linkMenu.page.pickHint : t.linkMenu.move.pickHint}
    onPick={(entry) => choose(entry.id)}
    onClose={onBack}
    onReveal={() => undefined}
  />
  <p class="said" role="status">{said}</p>
</section>

<style>
  section {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  section > :global(.quick) {
    flex: 1;
    min-height: 0;
  }

  .head {
    padding: 0.35rem 0.75rem 0.4rem 0.4rem;
    border-bottom: 1px solid var(--border);
    background: var(--bg-raised);
  }

  .line {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }

  button {
    display: inline-flex;
    gap: 0.2rem;
    align-items: center;
    min-height: 26px;
    padding: 0 0.5rem 0 0.2rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    background: var(--action-hover);
  }

  h1 {
    margin: 0;
    font-size: 1em;
  }

  .tab {
    margin: 0.25rem 0 0 0.35rem;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 0.85em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .said {
    margin: 0;
    padding: 0.5rem 0.75rem;
  }

  .said:empty {
    padding: 0;
  }
</style>
