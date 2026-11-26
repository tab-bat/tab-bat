/**
 * Where a jump puts a row: a tab together with its window if both fit, in the tree with
 * nested rows and in the virtual tree, whose rows are siblings and whose window row may
 * not be in the page.
 */
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';
import { addVirtualRows } from './tree-client.svelte';

/** A row at a place in the view, as the page would have laid it out. */
function row(id: string, top: number): HTMLElement {
  const element = document.createElement('div');
  element.className = 'row';
  element.dataset.id = id;
  element.getBoundingClientRect = () => new DOMRect(0, top, 400, 24);
  return element;
}

function item(className: string, windowId: string | undefined, ...children: HTMLElement[]) {
  const element = document.createElement('li');
  element.className = className;
  if (windowId !== undefined) element.dataset.window = windowId;
  element.append(...children);
  return element;
}

/** A window far down the page with a tab in it; the search is at the tab after one step. */
function view() {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
  const { client } = connectedView(tree.nodes);
  client.setSearch('Example', { now: true });
  return client;
}

/** How far the page scrolled for the jump to the tab. */
async function jump(): Promise<number | undefined> {
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  view().goToHit(1);
  await tick();
  return scrollBy.mock.calls[0]?.[1] as number | undefined;
}

describe('where a jump puts a tab', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.stubGlobal('innerHeight', 800);
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // The window's row 80 px below the top of the view (a little of what is above it stays).
  const WITH_WINDOW = 500 - 80;

  it('nested rows: with its window near the top', async () => {
    const tab = item('', undefined, row('a', 600));
    const list = document.createElement('ul');
    list.append(tab);
    document.body.append(item('window-item', undefined, row('w', 500), list));
    expect(await jump()).toBe(WITH_WINDOW);
  });

  it('the virtual tree: the same, the window named by the row', async () => {
    document.body.append(
      item('flat window-item', 'w', row('w', 500)),
      item('flat', 'w', row('a', 600)),
    );
    expect(await jump()).toBe(WITH_WINDOW);
  });

  it('the virtual tree: a window row out of the page is brought in to be measured', async () => {
    document.body.append(item('flat', 'w', row('a', 600)));
    const asked: string[] = [];
    const remove = addVirtualRows({
      materialize(id) {
        asked.push(id);
        if (id === 'w') document.body.prepend(item('flat window-item', 'w', row('w', 500)));
        return id === 'w';
      },
      rowTop: () => undefined,
    });
    expect(await jump()).toBe(WITH_WINDOW);
    expect(asked).toEqual(['w']);
    remove();
  });

  it('the virtual tree: a window is its own window row', async () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Example' });
    const { client } = connectedView(tree.nodes);
    document.body.append(item('flat window-item', 'w', row('w', 500)));
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    client.setSearch('Example', { now: true });
    client.goToHit(1);
    await tick();
    expect(scrollBy.mock.calls[0]?.[1]).toBe(WITH_WINDOW);
  });

  it('a row that is not in the page moves nothing', async () => {
    expect(await jump()).toBeUndefined();
  });
});
