/**
 * The other devices' trees below the own one: only the rows near the view are in the page,
 * as in the own tree.
 */
import { fireEvent, render, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { RemoteTree } from '@/lib/background/sync-engine';
import { t } from '@/lib/i18n';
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
async function shown() {
  const { client } = connectedView(new TestTree().nodes);
  client.remotes = [remote()];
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
    const view = render(RemoteMachines, { client });
    client.setSearch('Story', { now: true });
    await tick();
    const drawn = view.container.querySelectorAll('li.row[data-hit]').length;
    expect(drawn).toBeGreaterThan(10);
    expect(drawn).toBeLessThan(5000);
    expect(view.container.querySelector('li.gap')).not.toBeNull();
  });

  it('only the rows near the view, gaps for the others', async () => {
    const { client, view } = await shown();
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

  it('a device opens and closes', async () => {
    const { client } = connectedView(new TestTree().nodes);
    client.remotes = [remote()];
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

describe('Enter among the other devices’ rows', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(run));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('opens the selected rows from a row, and presses any other button', async () => {
    const { client, sent } = connectedView(new TestTree().nodes);
    client.remotes = [remote()];
    const view = render(RemoteMachines, { client });
    const device = view.getByRole('button', { name: /Laptop/ });
    await fireEvent.click(device);
    const [first, second] = [...view.container.querySelectorAll<HTMLElement>('li.flat-window')];
    const row = first!.querySelector<HTMLElement>('.main')!;
    await fireEvent.click(row, { ctrlKey: true });
    const others = [
      device,
      ...second!.querySelectorAll<HTMLElement>('.chevron, .action'),
      first!.querySelector<HTMLElement>('.chevron')!,
    ];
    expect(others.length).toBe(5);
    for (const button of others) {
      expect(await fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
    }
    expect(sent).toEqual([]);

    expect(await fireEvent.keyDown(row, { key: 'Enter' })).toBe(false);
    expect(sent).toMatchObject([{ type: 'remote-open', asWindow: true }]);
    // Escape lets go of the selection from any of them.
    await fireEvent.keyDown(device, { key: 'Escape' });
    expect(view.container.querySelector('.row.selected')).toBeNull();
  });

  it('several selected windows open as one request, so that many tabs are asked about once', async () => {
    const { client, sent } = connectedView(new TestTree().nodes);
    client.remotes = [remote()];
    const view = render(RemoteMachines, { client });
    await fireEvent.click(view.getByRole('button', { name: /Laptop/ }));
    const windows = [...view.container.querySelectorAll<HTMLElement>('li.flat-window')];
    const [first, second] = windows.map((row) => row.querySelector<HTMLElement>('.main')!);
    await fireEvent.click(first!, { ctrlKey: true });
    await fireEvent.click(second!, { ctrlKey: true });
    await fireEvent.keyDown(second!, { key: 'Enter' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      type: 'batch',
      messages: [
        { type: 'remote-open', asWindow: true },
        { type: 'remote-open', asWindow: true },
      ],
    });
  });
});

describe('a window set to one by one only in a read-only list', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(run));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('"Open as a new window here" opens its pinned tab, pinned, and next tab in front, not all', async () => {
    const tree = new TestTree();
    tree.window('w', { name: 'Reading', locked: true, nextOnClose: 'order' });
    tree.tab('p', 'w', { url: 'https://pinned.example/', title: 'Pinned', pinned: true });
    tree.tab('a', 'w', { url: 'https://a.example/', title: 'A' });
    tree.tab('b', 'w', { url: 'https://b.example/', title: 'B' });
    const { client, sent } = connectedView(new TestTree().nodes);
    client.remotes = [
      {
        machine: { id: 'other', name: 'Laptop', browser: 'Chrome', app: '1.0.0' },
        writtenAt: Date.now(),
        nodes: [...tree.nodes.values()],
      },
    ];
    const view = render(RemoteMachines, { client });
    await fireEvent.click(view.getByRole('button', { name: /Laptop/ }));
    const row = view.container.querySelector('li.flat-window')!;
    await fireEvent.click(
      within(row as HTMLElement).getByRole('button', { name: t.tree.remoteOpenWindow }),
    );
    expect(sent).toEqual([
      {
        type: 'remote-open',
        machineId: 'other',
        tabs: [
          { url: 'https://pinned.example/', title: 'Pinned', pinned: true },
          { url: 'https://a.example/', title: 'A' },
        ],
        asWindow: true,
        front: 1,
      },
    ]);
  });
});
