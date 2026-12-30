/**
 * What Tab-Bat itself has going on while a waiting update asks (`ownWorkOf`), through the real
 * queue and handlers: at every tab opened and closed on the way, the update must wait, or the
 * start after the reload would find a tab without its entry, or an entry without its tab.
 */
import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import type { ToViewMessage } from '../messages';
import { ROOT_ID, type TabNode, type WindowNode } from '../tree/types';
import { testBackground } from './test-background';
import { fakeChrome, openWindow } from './test-chrome';
import { ownWorkOf } from './update-wait';

afterEach(() => vi.restoreAllMocks());

/** Window 1 with tabs 11 and 12, worked tab by tab, with one saved tab; what is asked when. */
async function world() {
  const t = await testBackground();
  const w = await openWindow(t, 1);
  fakeChrome(t);
  t.commit.enqueue(() => {
    const { tree } = t.state.sync;
    const saved = { chromeTabId: null, pinned: false, active: false } as const;
    tree.insert(
      { id: 'next', type: 'tab', url: 'https://example.com/next', title: 'next', ...saved },
      w.window,
    );
    tree.update<WindowNode>(w.window, { nextOnClose: 'order' });
  });
  await t.settle();
  const busy = ownWorkOf(t.state, () => t.actions.opensWindow());
  const asked: [string, boolean][] = [];
  const ask = () => {
    const windows = [...t.browserModel.windows.values()];
    return busy(
      windows.map((window) => window.id),
      windows.flatMap((window) => window.tabs.map((tab) => tab.id)),
    );
  };
  for (const name of ['create', 'remove'] as const) {
    const mock = vi.mocked(browser.tabs[name] as (...args: unknown[]) => Promise<unknown>);
    const real = mock.getMockImplementation()!;
    mock.mockImplementation(async (...args) => {
      asked.push([name, await ask()]);
      return real(...args);
    });
  }
  return { t, ...w, asked, ask };
}

it('on to the next tab, and the current one closed and kept: both are waited for', async () => {
  const { t, tabs, asked, ask } = await world();
  expect(await ask()).toBe(false);
  await t.fromView({ type: 'step-on', nodeId: tabs[0]!, close: true, next: 'next' });
  expect(asked).toEqual([
    ['create', true],
    ['remove', true],
  ]);
  expect(await ask()).toBe(false);
});

it('a page asks before it closes on the way to the next tab: waited for', async () => {
  const { t, tabs, ask } = await world();
  vi.mocked(browser.tabs.remove).mockResolvedValue(undefined);
  await t.fromView({ type: 'step-on', nodeId: tabs[0]!, close: true, next: 'next' });
  // Its entry is a saved one, its tab still open.
  expect((t.state.sync.tree.get(tabs[0]!) as TabNode).chromeTabId).toBeNull();
  expect(await ask()).toBe(true);
});

it('"Keep only the older one", whose page asks first: waited for', async () => {
  const { t, tabs, ask } = await world();
  t.commit.enqueue(() => {
    const { tree } = t.state.sync;
    const saved = { chromeTabId: null, pinned: false, active: false } as const;
    tree.insert({ id: 'r', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    const url = 'https://example.com/11';
    tree.insert({ id: 'older', type: 'tab', url, title: 'older', ...saved }, 'r');
  });
  await t.settle();
  // The other one first: the window keeps an open tab when the one that came closes.
  await t.fromView({ type: 'move', nodeId: tabs[1]!, targetId: 'r', position: 'inside' });
  await t.fromView({ type: 'move', nodeId: tabs[0]!, targetId: 'r', position: 'inside' });
  const said = t.views.findLast((view) => view.type === 'notice' && view.twice !== undefined);
  const { pairs, key } = (said as Extract<ToViewMessage, { type: 'notice' }>).twice!;
  expect(await ask()).toBe(false);
  vi.mocked(browser.tabs.remove).mockResolvedValue(undefined);
  await t.fromView({ type: 'keep-older', pairs, key });
  expect((t.state.sync.tree.get(tabs[0]!) as TabNode).chromeTabId).not.toBeNull();
  expect(await ask()).toBe(true);
});
