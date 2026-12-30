import { SvelteMap } from 'svelte/reactivity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import type { AlreadyThere, LinkWaiting } from '@/lib/messages';
import type { NodeId, TreeNode } from '@/lib/tree/types';
import { chooseAction, confirmAction } from '@/lib/ui/ask.svelte';
import { askAboutLink } from './link-ask';
import type { TreeClient } from './tree-client.svelte';

vi.mock('@/lib/ui/ask.svelte', () => ({ confirmAction: vi.fn(), chooseAction: vi.fn() }));

type Asked = LinkWaiting & { ask: NonNullable<LinkWaiting['ask']> };
type Across = TreeClient['acrossOrNot'];

const page: Asked = {
  url: 'https://example.com/',
  title: 'Example',
  ask: { targetId: 'w', label: 'Office' },
};
/** A view whose question about a move is answered yes with `agreed`, or no. */
function client(agreed?: { reopen: boolean; leave: boolean }) {
  const acrossOrNot = vi.fn<Across>((_ids, _to, run, options) => {
    if (agreed) run(agreed);
    else options?.cancel?.();
  });
  return { acrossOrNot, nodes: new SvelteMap<NodeId, TreeNode>(), send: vi.fn() };
}

const already: AlreadyThere = {
  window: 'Reading',
  title: 'Algarve',
  at: 12,
  of: 40,
  open: false,
  tabs: 1,
  twice: 1,
};
const texts = t.alreadyThere;

beforeEach(() => {
  vi.mocked(confirmAction).mockReset();
  vi.mocked(chooseAction).mockReset();
});

describe('the question about a tab to move', () => {
  const tab = { ...page, nodeId: 'tab' };

  it('is always asked, and the yes says what was agreed', () => {
    const view = client({ reopen: true, leave: true });
    const [no, yes] = [vi.fn(), vi.fn()];
    askAboutLink(view, 'token', 'move', tab, no, { yes, subject: 'Example' });
    expect(view.acrossOrNot.mock.calls[0]?.[3]).toMatchObject({ always: true, subject: 'Example' });
    expect(view.send).toHaveBeenCalledWith({
      type: 'link-add',
      token: 'token',
      targetId: 'w',
      confirmed: true,
      reopen: true,
      leave: true,
    });
    expect(yes).toHaveBeenCalledOnce();
    expect(no).not.toHaveBeenCalled();
  });

  it('agrees to no more than was asked', () => {
    const view = client({ reopen: false, leave: false });
    askAboutLink(view, 'token', 'move', tab, vi.fn());
    expect(view.send).toHaveBeenCalledWith({
      type: 'link-add',
      token: 'token',
      targetId: 'w',
      confirmed: true,
    });
  });

  it('a no sends nothing', () => {
    const view = client();
    const no = vi.fn();
    askAboutLink(view, 'token', 'move', tab, no);
    expect(no).toHaveBeenCalledOnce();
    expect(view.send).not.toHaveBeenCalled();
  });
});

describe('the question about a link or page', () => {
  it('names the private list it leaves, or the private window', async () => {
    vi.mocked(confirmAction).mockResolvedValue(true);
    const view = client();
    const fromList = { ...page, fromPrivate: { list: 'Vault' } };
    askAboutLink(view, 'token', 'page', fromList, vi.fn(), { subject: 'Example' });
    askAboutLink(view, 'token', 'link', { ...page, fromPrivate: {} }, vi.fn());
    const asked = vi.mocked(confirmAction).mock.calls.map(([question]) => question);
    expect(asked[0]).toMatchObject({
      title: t.linkMenu.page.askPrivateList('Vault'),
      danger: true,
      subject: 'Example',
    });
    expect(asked[1]).toMatchObject({ title: t.linkMenu.askPrivateWindow });
    await vi.waitFor(() => expect(view.send).toHaveBeenCalledTimes(2));
    expect(view.send).toHaveBeenCalledWith({
      type: 'link-add',
      token: 'token',
      targetId: 'w',
      leave: true,
    });
  });

  it('a no sends nothing', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    const view = client();
    const no = vi.fn();
    askAboutLink(view, 'token', 'page', { ...page, fromPrivate: {} }, no);
    await vi.waitFor(() => expect(no).toHaveBeenCalledOnce());
    expect(view.send).not.toHaveBeenCalled();
  });
});

describe('the question about what is in the target already', () => {
  const tab = { ...page, nodeId: 'tab', ask: { ...page.ask, already } };

  it('a tab: names the one there, and sends what was chosen; a no sends nothing', async () => {
    for (const [choice, sent] of [
      ['action', 'older'],
      ['alternative', 'anyway'],
      [undefined, undefined],
    ] as const) {
      vi.mocked(chooseAction).mockResolvedValue(choice);
      const view = client({ reopen: false, leave: false });
      const [no, yes] = [vi.fn(), vi.fn()];
      askAboutLink(view, 'token', 'move', tab, no, { yes });
      expect(vi.mocked(chooseAction).mock.lastCall?.[0]).toMatchObject({
        title: texts.title('Reading'),
        text: texts.saved('Algarve', 12, 40),
        action: texts.closeThis,
        alternative: texts.moveAnyway,
        careful: true,
      });
      await vi.waitFor(() => expect(sent ? yes : no).toHaveBeenCalledOnce());
      if (sent) expect(view.send.mock.lastCall?.[0]).toMatchObject({ already: sent });
      else expect(view.send).not.toHaveBeenCalled();
    }
  });

  it('chosen in the question about private windows: not asked a second time', () => {
    const acrossOrNot = vi.fn<Across>((_ids, _to, run) =>
      run({ reopen: true, leave: true }, 'older'),
    );
    const view = { ...client(), acrossOrNot };
    askAboutLink(view, 'token', 'move', tab, vi.fn());
    expect(acrossOrNot.mock.calls[0]?.[3]?.already).toMatchObject({ older: texts.closeThis });
    expect(chooseAction).not.toHaveBeenCalled();
    expect(view.send.mock.lastCall?.[0]).toMatchObject({ already: 'older', leave: true });
  });

  it('several tabs: how many; two addresses that differ after the #: both', async () => {
    vi.mocked(chooseAction).mockResolvedValue(undefined);
    const ask = (change: Partial<AlreadyThere>) => {
      const asked = { ...tab, ask: { ...tab.ask, already: { ...already, ...change } } };
      askAboutLink(client({ reopen: false, leave: false }), 'token', 'move', asked, vi.fn());
      return vi.mocked(chooseAction).mock.lastCall?.[0];
    };
    expect(ask({ tabs: 12, twice: 3 })).toMatchObject({
      text: texts.severalThere(3, 12),
      action: texts.closeThese(3),
      alternative: texts.allAnyway,
    });
    expect(ask({ open: true, differ: { here: 'a#1', there: 'a#2' } })).toMatchObject({
      text: `${texts.open('Algarve', 12, 40)} ${texts.differ}`,
      details: [texts.here('a#1'), texts.there('a#2')],
    });
  });

  it('a page: only the second question, or both in one with the private one first', async () => {
    vi.mocked(confirmAction).mockResolvedValue(true);
    const view = client();
    const one = { ...page, ask: { ...page.ask, already } };
    askAboutLink(view, 'token', 'page', one, vi.fn());
    askAboutLink(
      view,
      'token',
      'page',
      { ...one, fromPrivate: {}, ask: { ...one.ask, leaves: true } },
      vi.fn(),
    );
    const [plain, both] = vi.mocked(confirmAction).mock.calls.map(([question]) => question);
    expect(plain).toMatchObject({ title: texts.title('Reading'), careful: true });
    expect(plain?.danger).toBeUndefined();
    expect(both).toMatchObject({ title: t.linkMenu.page.askPrivateWindow, danger: true });
    expect(both?.text).toContain(texts.title('Reading'));
    await vi.waitFor(() => expect(view.send).toHaveBeenCalledTimes(2));
    const sent = view.send.mock.calls.map(([message]) => message);
    expect(sent[0]).toEqual({ type: 'link-add', token: 'token', targetId: 'w', already: 'anyway' });
    expect(sent[1]).toMatchObject({ leave: true, already: 'anyway' });
  });
});
