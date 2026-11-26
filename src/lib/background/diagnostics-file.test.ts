/**
 * The diagnostic file (`diagnostics-file.ts`) as the background makes it (see
 * `test-background.ts`): the tree's shape without anything of private windows or private
 * lists, not even their ids, and the log as it was written.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DIAGNOSTICS_FORMAT, PRIVATE_MARK } from '../diagnostics';
import { listOf, type ListInfo } from '../tree/lists';
import { listId, TestTree } from '../tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId } from '../tree/types';
import { diagnosticsFile } from './diagnostics-file';
import { testBackground } from './test-background';

const SECRET: ListId = listId('secret');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: SECRET, name: 'Vault', private: true, archiveSize: 50 },
];

describe('the diagnostic file', () => {
  it('has the shape of the normal tree, nothing of private windows or private lists', async () => {
    const t = await testBackground({ lists: LISTS });
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(1, 10, 'https://example.com/normal'));
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    t.events.tabCreated(t.browserModel.addTab(2, 20, 'https://example.com/secretPRIVATE'));
    t.commit.enqueue(() => {
      t.state.sync.tree.insert(
        { id: 'vault-window', type: 'window', chromeWindowId: null, createdAt: 0, listId: SECRET },
        ROOT_ID,
      );
      t.state.sync.tree.insert(
        {
          id: 'vault-tab',
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/secretVAULT',
          title: 'secretVAULT',
          pinned: false,
          active: false,
        },
        'vault-window',
      );
    });
    await t.settle();
    const privateIds = [...t.state.sync.tree.all()]
      .filter((n) => n.id !== ROOT_ID)
      .filter((n) => [SECRET, PRIVATE_LIST].includes(listOf(t.state.sync.tree.map, n.id)))
      .map((n) => n.id);
    const normal = t.state.sync.nodeOfTab(10)!;
    const file = t.diagnostics();
    expect(file.format).toBe(DIAGNOSTICS_FORMAT);
    const ids = file.tree.map((n) => n.id);
    expect(ids).toContain(normal.id);
    expect(ids).toContain(normal.parentId);
    const text = JSON.stringify(file);
    expect(text).not.toContain('secret');
    expect(privateIds).toContain(t.state.sync.nodeOfTab(20)!.id);
    for (const id of ['vault-window', 'vault-tab', ...privateIds]) {
      expect(text).not.toContain(`"${id}"`);
    }
    // The private list's window is in the root, as a mark only.
    expect(file.tree.find((n) => n.id === ROOT_ID)?.children).toContain(PRIVATE_MARK);
    // The private window is not even a mark: it is no part of what is stored.
    expect(file.tree.find((n) => n.id === ROOT_ID)?.children).toHaveLength(2);
    // The log as written, its private ids already taken out.
    expect(file.entries.map((e) => e.kind)).toEqual(t.logged.map((e) => e.kind));
  });

  it('without a list to leave out, every stored node is in it, with what it is about', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 10, url: 'https://example.com/a' });
    const file = diagnosticsFile(
      [{ t: 5, kind: 'tab-created', data: { tab: 10 } }],
      tree.nodes.values(),
      { storableNodes: (nodes) => [...nodes] },
      { version: '1.2.3', userAgent: 'agent', now: 99 },
    );
    expect(file).toMatchObject({
      format: DIAGNOSTICS_FORMAT,
      createdAt: 99,
      version: '1.2.3',
      userAgent: 'agent',
      entries: [{ t: 5, kind: 'tab-created', data: { tab: 10 } }],
    });
    expect(file.tree.map((n) => n.id).sort()).toEqual(['a', 'root', 'w']);
    expect(JSON.stringify(file.tree)).not.toContain('example.com');
  });
});
