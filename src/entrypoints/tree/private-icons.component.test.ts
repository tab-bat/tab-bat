/**
 * The icon of a private tab is never loaded from a web address, in every view that shows
 * icons: that would put it into the normal browser's cache and tell its site, by the network
 * address, when the tab is shown (decision 0002). The rule is `iconFromSite`; here, that each
 * view asks it. A tab of a normal list next to them shows that the view does load such icons.
 *
 * Both kinds of browser: with an icon store of its own (Chrome), which is asked first and
 * here only knows its globe, and without one (Firefox), where the address is all there is.
 */
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ListInfo } from '@/lib/tree/lists';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { PRIVATE_LIST, ROOT_ID, type ListId, type NodeId } from '@/lib/tree/types';
import { connectedView } from '@/test/view';
import DropGhost from './DropGhost.svelte';
import QuickList from './QuickList.svelte';
import RemoteMachines from './RemoteMachines.svelte';
import VirtualTree from './VirtualTree.svelte';

const platform = vi.hoisted(() => ({ store: false }));
vi.mock('@/lib/platform', async (original) => ({
  ...(await original<typeof import('@/lib/platform')>()),
  get hasFaviconStore() {
    return platform.store;
  },
}));
// The pictures themselves are not looked at (no canvas here): each is the store's globe.
vi.mock('@/lib/favicon', async (original) => ({
  ...(await original<typeof import('@/lib/favicon')>()),
  faviconTone: () => Promise.resolve(undefined),
  isGenericFavicon: () => Promise.resolve(true),
}));

const MAIN = listId('main');
const SEALED = listId('sealed');
const OPENS = listId('opens');
const LISTS: ListInfo[] = [
  { id: MAIN, name: 'Main' },
  { id: SEALED, name: 'Sealed', private: true },
  { id: OPENS, name: 'Opens', private: true, openPrivately: true },
];

/** A window with one tab per case; every tab has an icon on its site. */
const CASES: { name: string; list: ListId; open: boolean; fromSite: boolean }[] = [
  { name: 'normal', list: MAIN, open: false, fromSite: true },
  { name: 'private-window', list: PRIVATE_LIST, open: true, fromSite: false },
  { name: 'private-list-saved', list: SEALED, open: false, fromSite: false },
  { name: 'opens-privately', list: OPENS, open: true, fromSite: false },
  { name: 'opens-privately-saved', list: OPENS, open: false, fromSite: false },
];
const PUBLIC = CASES.filter((c) => c.fromSite).map((c) => iconOf(c.name));

function iconOf(name: string): string {
  return `https://${name}.example/icon.png`;
}

function windowsOf(cases: typeof CASES): TestTree {
  const tree = new TestTree();
  for (const [index, { name, list, open }] of cases.entries()) {
    tree.window(name, { listId: list, chromeWindowId: open ? 100 + index : null });
    tree.tab(`${name}-tab`, name, {
      chromeTabId: open ? 1000 + index : null,
      url: `https://${name}.example/page`,
      title: `Page ${name}`,
      favIconUrl: iconOf(name),
    });
  }
  return tree;
}

function view() {
  const { nodes } = windowsOf(CASES);
  const { client } = connectedView(nodes);
  client.lists = LISTS;
  return { client, top: [...nodes.get(ROOT_ID)!.children] };
}

/**
 * The web addresses images are loaded from: as first drawn, once each loaded, and once one
 * failed, as a view may go on to another address then.
 */
async function loadedFrom(container: HTMLElement): Promise<string[]> {
  const seen = new Set<string>();
  const look = () => {
    const images = [...container.querySelectorAll('img')];
    for (const { src } of images) if (/^https?:/.test(src)) seen.add(src);
    return images;
  };
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await tick();
  };
  await settle();
  for (const event of ['load', 'error']) {
    for (const image of look()) await fireEvent(image, new Event(event));
    await settle();
  }
  look();
  return [...seen].sort();
}

for (const [browser, store] of [
  ['without an icon store', false],
  ['with an icon store', true],
] as const) {
  describe(`icons of private tabs in a browser ${browser}`, () => {
    beforeEach(() => {
      fakeBrowser.reset();
      platform.store = store;
      vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(run));
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    /** The tree's rows of these top-level entries. */
    const drawTree = (client: ReturnType<typeof view>['client'], ids: NodeId[]) => {
      const list = document.createElement('ul');
      document.body.append(list);
      return render(VirtualTree, {
        target: list,
        props: { client, list, groups: [{ ids }], shown: () => true },
      }).container;
    };

    it('the rows of the tree', async () => {
      const { client, top } = view();
      // The windows' names say their sites, without icons: only the tabs' rows have one.
      client.windowLabel = 'domains';
      const container = drawTree(client, top);
      expect(container.textContent).toContain('Page private-window');
      expect(container.querySelector('.site-icon')).toBeNull();
      expect(await loadedFrom(container)).toEqual(PUBLIC);
    });

    it('the names of unnamed windows made of their sites’ icons', async () => {
      const { client, top } = view();
      client.windowLabel = 'favicons';
      // Collapsed: only the windows' rows.
      for (const id of top) client.nodes.get(id)!.collapsed = true;
      const container = drawTree(client, top);
      expect(container.textContent).not.toContain('Page private-window');
      expect(await loadedFrom(container)).toEqual(PUBLIC);
    });

    it('the quick list', async () => {
      const { client, top } = view();
      // Favorites: it shows those also when they are closed and have no name.
      for (const id of top) Object.assign(client.nodes.get(id)!, { favoriteAt: 1 });
      const { container } = render(QuickList, { client, onClose: vi.fn(), onReveal: vi.fn() });
      expect(container.querySelectorAll('[role=option]').length).toBeGreaterThanOrEqual(
        CASES.length,
      );
      expect(await loadedFrom(container)).toEqual(PUBLIC);
    });

    it('the preview at the landing spot of a drag', async () => {
      const found: string[] = [];
      for (const { name } of CASES) {
        const { client } = view();
        client.dragIds = [`${name}-tab`];
        const { container, unmount } = render(DropGhost, {
          client,
          level: 1,
          windowId: undefined,
          lines: { guides: [], end: true },
          above: undefined,
          below: undefined,
          measure: () => undefined,
        });
        expect(container.querySelector('.name')?.textContent).toContain(name);
        found.push(...(await loadedFrom(container)));
        unmount();
      }
      expect(found).toEqual(PUBLIC);
    });

    it('the lists shown read-only', async () => {
      const { client } = connectedView(new TestTree().nodes);
      client.lists = LISTS;
      // Nothing of them is open here.
      const saved = CASES.filter((c) => c.list !== PRIVATE_LIST && !c.open);
      client.remotes = saved.map((c) => ({
        machine: { id: `list:${c.list}`, name: c.name, browser: '', app: '' },
        writtenAt: Date.now(),
        nodes: [...windowsOf([c]).nodes.values()],
      }));
      const { container } = render(RemoteMachines, { client });
      client.setSearch('Page', { now: true });
      await tick();
      expect(container.querySelectorAll('li.flat-tab')).toHaveLength(saved.length);
      expect(await loadedFrom(container)).toEqual(PUBLIC);
    });
  });
}
