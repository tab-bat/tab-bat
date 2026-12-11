import { addTexts } from '@/lib/i18n';
import type { LinkWaiting } from '@/lib/messages';
import { listOf } from '@/lib/tree/lists';
import { confirmAction } from '@/lib/ui/ask.svelte';
import type { TreeClient } from './tree-client.svelte';

/** Which of the browser's menus a link, page or tab came from. */
export type LinkMenuKind = 'link' | 'page' | 'move';

/**
 * Asks the question about a link, page or tab from the browser's menu that waits in the
 * background under `token`, before it goes to the target `link.ask` names: for a link or page
 * from a page kept private, whether it may leave (`AskDialog`); for a tab to move, what
 * dropping it there asks (`ConfirmAcross`), always, without "do not ask again". The yes sends
 * `link-add` with what was agreed, then runs `yes`; any other way out runs `no`. The
 * background decides again and asks once more if the yes does not cover the move. Tab-Bat's
 * small window asks this, and the open Tab-Bat window or side panel instead of it. `subject`
 * names what is asked about, for a view that does not show it already.
 */
export function askAboutLink(
  client: Pick<TreeClient, 'acrossOrNot' | 'nodes' | 'send'>,
  token: string,
  menu: LinkMenuKind,
  link: LinkWaiting & { ask: NonNullable<LinkWaiting['ask']> },
  no: () => void,
  { yes, subject }: { yes?: () => void; subject?: string } = {},
): void {
  const { ask } = link;
  if (link.nodeId !== undefined) {
    client.acrossOrNot(
      [link.nodeId],
      listOf(client.nodes, ask.targetId),
      ({ reopen, leave }) => {
        client.send({
          type: 'link-add',
          token,
          targetId: ask.targetId,
          confirmed: true,
          ...(reopen ? { reopen } : {}),
          ...(leave ? { leave } : {}),
        });
        yes?.();
      },
      { always: true, cancel: no, ...(subject !== undefined ? { subject } : {}) },
    );
    return;
  }
  const texts = addTexts(menu);
  const from = link.fromPrivate;
  void confirmAction({
    title: from?.list ? texts.askPrivateList(from.list) : texts.askPrivateWindow,
    text: texts.askText(ask.label),
    action: texts.add,
    // The focus on "Cancel": a key still held or typed for the page a moment before must
    // not answer it, as for the tree's question out of a private list.
    danger: true,
    ...(subject !== undefined ? { subject } : {}),
  }).then((agreed) => {
    if (!agreed) return no();
    client.send({ type: 'link-add', token, targetId: ask.targetId, leave: true });
    yes?.();
  });
}
