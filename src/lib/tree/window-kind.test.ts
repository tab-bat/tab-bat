/**
 * A private window is never followed as a window of a list that does not open privately
 * (`TreeSync.checkKinds`), asked of the tree and the browser's windows as they are.
 */
import { describe, expect, it } from 'vitest';
import { withinBudget } from '../test/large';
import type { ListInfo } from './lists';
import { listPrivacy } from './private-list';
import { TreeSync, type BrowserWindow } from './sync';
import { listId } from './test-tree';
import { Tree } from './tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId, type WindowNode } from './types';

const VAULT: ListId = listId('vault');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main' },
  { id: VAULT, name: 'Vault', private: true, openPrivately: true },
];

const win = (id: number, urls: string[], incognito?: boolean): BrowserWindow => ({
  id,
  ...(incognito === undefined ? {} : { incognito }),
  tabs: urls.map((url, i) => ({
    id: id * 100 + i,
    windowId: id,
    url,
    title: url,
    pinned: false,
    active: i === 0,
  })),
});

/** The vault with private window 1 open, whose list then no longer opens privately. */
function setup({ isPrivateWindow }: { isPrivateWindow?: (id: number) => boolean } = {}) {
  const lists = { now: LISTS };
  const options = {
    privacy: listPrivacy(() => lists.now),
    listForPrivateWindow: () => VAULT,
    ...(isPrivateWindow ? { isPrivateWindow } : {}),
  };
  const first = new TreeSync(Tree.empty(), options);
  first.syncWindow(win(1, ['https://a.example/', 'https://b.example/'], true));
  first.syncWindow(win(2, ['https://normal.example/']));
  const node = first.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.listId === VAULT)!;
  options.listForPrivateWindow = () => PRIVATE_LIST;
  lists.now = [LISTS[0]!, { ...LISTS[1]!, openPrivately: false }];
  /** The background woken on the same tree. */
  const woken = () => new TreeSync(first.tree, options);
  return { first, id: node.id, woken };
}

const windowNode = (sync: TreeSync, id: string) => sync.tree.get(id) as WindowNode;
const urls = (sync: TreeSync, id: string) =>
  sync.tree.descendantsOf(id).map((n) => (n.type === 'tab' ? n.url : n.type));

describe('on waking', () => {
  it('lets go of the window before the page it shows now is taken in', () => {
    const { id, woken } = setup();
    const sync = woken();
    sync.reconcile([win(1, ['https://secret.example/', 'https://b.example/'], true)], {
      waking: true,
    });
    expect(windowNode(sync, id)).toMatchObject({ chromeWindowId: null, listId: VAULT });
    expect(urls(sync, id)).toEqual(['https://a.example/', 'https://b.example/']);
    expect(JSON.stringify([...sync.tree.all()])).not.toContain('secret.example');
    expect(sync.takeLetGo()).toEqual([{ nodeId: id, windowId: 1, listId: VAULT }]);
    expect(sync.takeLetGo()).toEqual([]);
  });

  it('goes by what was known before where the windows could not be read', () => {
    const { id, woken } = setup({ isPrivateWindow: (windowId) => windowId === 1 });
    const sync = woken();
    sync.checkKinds();
    expect(windowNode(sync, id).chromeWindowId).toBeNull();
  });

  it('leaves a window whose kind nobody knows, until the browser says it', () => {
    const { id, woken } = setup();
    const sync = woken();
    sync.checkKinds();
    expect(windowNode(sync, id).chromeWindowId).toBe(1);
    sync.windowSeen(1, true);
    expect(windowNode(sync, id).chromeWindowId).toBeNull();
  });
});

it('leaves normal windows alone, also in a list that opens privately', () => {
  const { first } = setup();
  const normal = first.tree.childrenOf(ROOT_ID).find((n) => (n as WindowNode).listId !== VAULT)!;
  const sync = new TreeSync(first.tree, { privacy: listPrivacy(() => LISTS) });
  sync.tree.update<WindowNode>(normal.id, { listId: VAULT });
  sync.reconcile([win(2, ['https://normal.example/'])], { waking: true });
  expect(windowNode(sync, normal.id).chromeWindowId).toBe(2);
  expect(sync.takeLetGo()).toEqual([]);
});

it('an entry linked again to a window that is in the tree by its own kind lets go; that one stays', () => {
  const sync = new TreeSync(Tree.empty(), { privacy: listPrivacy(() => LISTS) });
  sync.syncWindow(win(1, ['https://a.example/'], true));
  const own = sync.tree.childrenOf(ROOT_ID)[0]!;
  // As an undo puts it back.
  sync.tree.insert(
    { id: 'old', type: 'window', chromeWindowId: 1, createdAt: 0, listId: MAIN_LIST },
    ROOT_ID,
  );
  sync.checkKinds();
  expect(windowNode(sync, 'old').chromeWindowId).toBeNull();
  expect(windowNode(sync, own.id).chromeWindowId).toBe(1);
  expect(sync.takeLetGo()).toEqual([]);
  // Still followed.
  sync.syncWindow(win(1, ['https://a.example/', 'https://c.example/'], true));
  expect(urls(sync, own.id)).toEqual(['https://a.example/', 'https://c.example/']);
});

it('costs next to nothing with many windows, though it runs with every save', () => {
  const sync = new TreeSync(Tree.empty(), { privacy: listPrivacy(() => LISTS) });
  const pages = Array.from({ length: 13 }, (_, i) => `https://example.com/${i}`);
  for (let id = 1; id <= 450; id++) sync.syncWindow(win(id, pages));
  withinBudget('100 looks at 450 open windows', 100, () => {
    for (let i = 0; i < 100; i++) sync.checkKinds();
  });
});
