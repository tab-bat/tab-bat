/**
 * Setting windows to "Open tabs one by one only" in the view: the notice says that pinned
 * tabs open with the window, and offers tab by tab once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { nextOnCloseKnownSetting } from '@/lib/settings';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';

function view() {
  const tree = new TestTree();
  tree.window('a');
  tree.tab('at', 'a');
  tree.window('b', { nextOnClose: 'order' });
  tree.tab('bt', 'b');
  tree.window('c', { locked: true });
  tree.tab('ct', 'c');
  return connectedView(tree.nodes);
}

describe('setting a window to one by one in the view', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('the first time: offers tab by tab, saying that pinned tabs open with the window', () => {
    const { client, sent } = view();
    expect(client.toggleLocked(['a'])).toBe(true);
    expect(sent).toEqual([{ type: 'set-locked', nodeIds: ['a'], locked: true }]);
    expect(client.notice).toBe(t.tree.lockSuggestNext);
    expect(t.tree.lockSuggestNext).toContain(t.tree.lockStartTabs.split('. ')[1]!);
  });

  it('once tab by tab is known, or for a window that works tab by tab: says it alone', async () => {
    const { client } = view();
    client.toggleLocked(['b']);
    expect(client.notice).toBe(t.tree.lockStartTabs);
    client.notice = undefined;
    await nextOnCloseKnownSetting.setValue(true);
    client.watchSettings();
    await vi.waitFor(() => {
      client.toggleLocked(['a']);
      expect(client.notice).toBe(t.tree.lockStartTabs);
    });
  });

  it('several at once: says it; taking the mark off says nothing', () => {
    const { client, sent } = view();
    client.toggleLocked(['a', 'b']);
    expect(client.notice).toBe(t.tree.lockStartTabs);
    client.notice = undefined;
    client.toggleLocked(['c']);
    expect(sent.at(-1)).toEqual({ type: 'set-locked', nodeIds: ['c'], locked: false });
    expect(client.notice).toBeUndefined();
    expect(client.toggleLocked(['at'])).toBe(false);
  });
});
