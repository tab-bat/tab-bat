/**
 * The view and opening without loading: it follows the setting for windows (the menu offers
 * the other way), and opening a selection unloaded sends that with each saved entry.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { openLoadSetting } from '@/lib/settings';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';

function view() {
  const tree = new TestTree();
  tree.window('s');
  tree.tab('st', 's');
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 10, active: true });
  tree.tab('b', 'w');
  return connectedView(tree.nodes);
}

describe('opening without loading in the view', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('follows the setting, also when it changes', async () => {
    await openLoadSetting.setValue('unloaded');
    const { client } = view();
    client.watchSettings();
    await vi.waitFor(() => expect(client.openLoad).toBe('unloaded'));
    await openLoadSetting.setValue('load');
    await vi.waitFor(() => expect(client.openLoad).toBe('load'));
  });

  it('a selection opened unloaded: each saved entry with the mark, in one step', () => {
    const { client, sent } = view();
    client.openMany(['s', 'a', 'b'], { unloaded: true });
    expect(sent).toEqual([
      {
        type: 'batch',
        label: expect.any(String) as string,
        messages: [
          { type: 'restore', nodeId: 's', unloaded: true, together: true },
          { type: 'restore', nodeId: 'b', unloaded: true, together: true },
        ],
        step: 'opened',
      },
    ]);
  });

  it('one entry opened unloaded keeps the mark; opened plainly it opens as with a click', () => {
    const { client, sent } = view();
    client.openMany(['b'], { unloaded: true });
    expect(sent.at(-1)).toEqual({ type: 'restore', nodeId: 'b', unloaded: true });
    client.openMany(['b']);
    expect(sent.at(-1)).toEqual({ type: 'restore', nodeId: 'b' });
  });

  it('a selection opened loading all its tabs says so, against the setting', () => {
    const { client, sent } = view();
    client.openMany(['s'], { unloaded: false });
    expect(sent.at(-1)).toEqual({ type: 'restore', nodeId: 's', unloaded: false });
  });
});
