import { addTexts, t } from '@/lib/i18n';
import type { AlreadyThere, LinkWaiting } from '@/lib/messages';
import type { MenuKind } from '@/lib/tree/link-targets';
import { listOf } from '@/lib/tree/lists';
import { chooseAction, confirmAction } from '@/lib/ui/ask.svelte';
import type { TreeClient } from './tree-client.svelte';

/** The question about a tab that is in the target's window already, in words. */
export interface AlreadyQuestion {
  title: string;
  text: string;
  /** The two addresses, where they differ after the #. */
  details?: string[];
  /** The buttons for a tab to move. */
  anyway: string;
  older: string;
}

function alreadyQuestion(already: AlreadyThere): AlreadyQuestion {
  const texts = t.alreadyThere;
  const { title, at, of, open, tabs, twice, differ } = already;
  const single = tabs === 1;
  const where = open ? texts.open(title, at, of) : texts.saved(title, at, of);
  return {
    title: texts.title(already.window),
    text: single ? `${where}${differ ? ` ${texts.differ}` : ''}` : texts.severalThere(twice, tabs),
    ...(differ ? { details: [texts.here(differ.here), texts.there(differ.there)] } : {}),
    anyway: single ? texts.moveAnyway : texts.allAnyway,
    older: single ? texts.closeThis : texts.closeThese(twice),
  };
}

/**
 * Asks the question about a link from the browser's menu, or the popup's page or tab, that waits in
 * the background under `token`, before it goes to the target `link.ask` names: for a link or page
 * from a page kept private, whether it may leave (`AskDialog`); for a tab to move, what dropping it
 * there asks (`ConfirmAcross`), always, without "do not ask again"; for each, what to do if the
 * target's window has it already, in the same dialog after the other question. The yes sends
 * `link-add` with what was agreed, then runs `yes`; any other way out runs `no`. The background
 * decides again and asks once more if the yes does not cover the move. Tab-Bat's small window asks
 * this, the open Tab-Bat window instead of it, and the popup. `subject` names what is asked about,
 * for a view that does not show it already.
 */
export function askAboutLink(
  client: Pick<TreeClient, 'acrossOrNot' | 'nodes' | 'send'>,
  token: string,
  menu: MenuKind,
  link: LinkWaiting & { ask: NonNullable<LinkWaiting['ask']> },
  no: () => void,
  { yes, subject }: { yes?: () => void; subject?: string } = {},
): void {
  const { ask } = link;
  const already = ask.already && alreadyQuestion(ask.already);
  const about = subject !== undefined ? { subject } : {};
  if (link.nodeId !== undefined) {
    client.acrossOrNot(
      [link.nodeId],
      listOf(client.nodes, ask.targetId),
      ({ reopen, leave }, chosen) => {
        const send = (choice?: 'anyway' | 'older') => {
          client.send({
            type: 'link-add',
            token,
            targetId: ask.targetId,
            confirmed: true,
            ...(reopen ? { reopen } : {}),
            ...(leave ? { leave } : {}),
            ...(choice ? { already: choice } : {}),
          });
          yes?.();
        };
        if (!already || chosen) return send(chosen);
        void chooseAction({
          title: already.title,
          text: already.text,
          ...(already.details ? { details: already.details } : {}),
          action: already.older,
          alternative: already.anyway,
          careful: true,
          ...about,
        }).then((choice) => {
          if (choice === undefined) return no();
          send(choice === 'action' ? 'older' : 'anyway');
        });
      },
      { always: true, cancel: no, ...(already ? { already } : {}), ...about },
    );
    return;
  }
  const texts = addTexts(menu);
  const from = link.fromPrivate;
  // Asked without a reason named: that it leaves, the stricter one.
  const leaves =
    ask.leaves || !already
      ? {
          title: from?.list ? texts.askPrivateList(from.list) : texts.askPrivateWindow,
          text: texts.askText(ask.label),
        }
      : undefined;
  void confirmAction({
    title: leaves?.title ?? already?.title ?? '',
    text:
      leaves && already
        ? `${leaves.text}\n\n${already.title}. ${already.text}`
        : (leaves ?? already)?.text,
    ...(already?.details ? { details: already.details } : {}),
    action: already ? t.alreadyThere.addAnyway : texts.add,
    // The focus on "Cancel": a key still held or typed for the page a moment before must
    // not answer it, as for the tree's question out of a private list.
    ...(leaves ? { danger: true } : { careful: true }),
    ...about,
  }).then((agreed) => {
    if (!agreed) return no();
    client.send({
      type: 'link-add',
      token,
      targetId: ask.targetId,
      ...(leaves ? { leave: true } : {}),
      ...(already ? { already: 'anyway' as const } : {}),
    });
    yes?.();
  });
}
