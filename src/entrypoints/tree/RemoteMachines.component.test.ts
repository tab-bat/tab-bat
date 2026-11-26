/**
 * The other devices' trees below the own one: with the virtual tree (Settings → Labs) only
 * the rows near the view are in the page, as in the own tree; without it, all of them.
 */
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { RemoteTree } from '@/lib/background/sync-engine';
import { deepChainNodes } from '@/lib/test/hostile';
import { remoteHitKey } from '@/lib/tree/remote-search';
import type { TreeNode } from '@/lib/tree/types';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';
import RemoteMachines from './RemoteMachines.svelte';

const WINDOWS = 20;
const TABS = 50;

/** Another computer with many windows of many tabs. */
function remote(): RemoteTree {
  const tree = new TestTree();
  for (let w = 0; w < WINDOWS; w++) {
    tree.window(`w${w}`);
    for (let i = 0; i < TABS; i++) {
      tree.tab(`w${w}t${i}`, `w${w}`, {
        url: `https://site${i}.example.com/${w}`,
        title: `Story ${w}-${i}`,
      });
    }
  }
  return {
    machine: { id: 'other', name: 'Laptop', browser: 'Chrome', app: '1.0.0' },
    writtenAt: Date.now(),
    nodes: [...tree.nodes.values()],
  };
}

/** The view with the other computer's tree, every tab shown (a search matches all). */
async function shown(virtualTree: boolean) {
  const { client } = connectedView(new TestTree().nodes);
  client.remotes = [remote()];
  client.labs = { skipOffscreen: false, virtualTree };
  const view = render(RemoteMachines, { client });
  client.setSearch('Story', { now: true });
  await tick();
  return { client, view };
}

const tabRows = (container: HTMLElement) =>
  container.querySelectorAll('li.row[data-hit]:not([data-hit$="|w0"])').length;

describe('the other devices’ trees', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(run));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('without the virtual tree, every row is in the page', async () => {
    const { view } = await shown(false);
    expect(tabRows(view.container)).toBe(WINDOWS * TABS);
    expect(view.container.querySelector('li.gap')).toBeNull();
  });

  it('a chain of 20,000 tabs, each below the one before: drawn without overflowing', async () => {
    const { client } = connectedView(new TestTree().nodes);
    client.remotes = [
      {
        machine: { id: 'other', name: 'Laptop', browser: 'Chrome', app: '1.0.0' },
        writtenAt: Date.now(),
        // As it would arrive unbounded: the walk itself must hold.
        nodes: deepChainNodes(20_000).map(
          (node) => ({ title: 'Story', parentId: null, ...(node as object) }) as TreeNode,
        ),
      },
    ];
    client.labs = { skipOffscreen: false, virtualTree: true };
    const view = render(RemoteMachines, { client });
    client.setSearch('Story', { now: true });
    await tick();
    const drawn = view.container.querySelectorAll('li.row[data-hit]').length;
    expect(drawn).toBeGreaterThan(10);
    expect(drawn).toBeLessThan(5000);
    expect(view.container.querySelector('li.gap')).not.toBeNull();
  });

  it('with the virtual tree, only the rows near the view, gaps for the others', async () => {
    const { client, view } = await shown(true);
    const drawn = tabRows(view.container);
    expect(drawn).toBeGreaterThan(10);
    expect(drawn).toBeLessThan((WINDOWS * TABS) / 4);
    expect(view.container.querySelector('li.gap')).not.toBeNull();
    // The line of a window's tabs ends at its last tab.
    expect(view.container.querySelector('li.flat-tab.last')).not.toBeNull();

    // A match far below (going back from the start): brought into the page and into view.
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    client.goToHit(-1);
    const hit = client.currentHit!;
    expect(hit.startsWith(remoteHitKey('other', `w${WINDOWS - 1}t`))).toBe(true);
    expect(view.container.querySelector(`[data-hit="${CSS.escape(hit)}"]`)).toBeNull();
    await vi.waitFor(() =>
      expect(view.container.querySelector(`[data-hit="${CSS.escape(hit)}"]`)).not.toBeNull(),
    );
    expect(scrolled).toHaveBeenCalled();
  });

  it('with the virtual tree, a device opens and closes as without it', async () => {
    const { client } = connectedView(new TestTree().nodes);
    client.remotes = [remote()];
    client.labs = { skipOffscreen: false, virtualTree: true };
    const view = render(RemoteMachines, { client });
    const toggle = view.getByRole('button', { name: /Laptop/ });
    expect(view.container.querySelectorAll('li.flat-window').length).toBe(0);
    await fireEvent.click(toggle);
    expect(view.container.querySelectorAll('li.flat-window').length).toBe(WINDOWS);
    expect(tabRows(view.container)).toBe(0);
    await fireEvent.click(toggle);
    expect(view.container.querySelectorAll('li.flat-window').length).toBe(0);
  });
});
