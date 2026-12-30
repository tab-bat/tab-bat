import { SvelteMap } from 'svelte/reactivity';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import type { LinkWaiting } from '@/lib/messages';
import type { NodeId, TreeNode } from '@/lib/tree/types';
import { confirmAction } from '@/lib/ui/ask.svelte';
import { askAboutLink } from './link-ask';
import type { TreeClient } from './tree-client.svelte';

vi.mock('@/lib/ui/ask.svelte', () => ({ confirmAction: vi.fn() }));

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

beforeEach(() => vi.mocked(confirmAction).mockReset());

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
