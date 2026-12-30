/**
 * The tree view's client with its selection and search parts: what the components read and
 * set on the client reaches the parts, and what the parts hold shows on the client.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import {
  labsSetting,
  searchPageTextSetting,
  searchWordsSetting,
  settingsWaiting,
  startWindowHintShownSetting,
} from '@/lib/settings';
import { t } from '@/lib/i18n';
import { TestTree } from '@/lib/tree/test-tree';
import { TreeClient } from './tree-client.svelte';

/** A view connected to a fake background, with the tree already there. */
function connectedView() {
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const sent: FromViewMessage[] = [];
  const port = {
    name: 'tree-view',
    postMessage: (message: FromViewMessage) => sent.push(message),
    onMessage: { addListener: (l: (message: ToViewMessage) => void) => listeners.push(l) },
    onDisconnect: { addListener: () => undefined },
    disconnect: () => undefined,
  };
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(port as unknown as Browser.runtime.Port);
  const client = new TreeClient();
  client.connect();
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 10, title: 'Apple', splitViewId: 3 });
  tree.tab('b', 'w', { chromeTabId: 11, title: 'Banana', splitViewId: 3, collapsed: true });
  tree.tab('c', 'b', { title: 'Cherry' });
  tree.window('v');
  tree.tab('d', 'v', { title: 'Apricot' });
  const receive = (message: ToViewMessage) => listeners.forEach((l) => l(message));
  receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
  return { client, sent, receive };
}

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers();
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('window', {
    scrollY: 0,
    innerHeight: 800,
    scrollTo: () => undefined,
    scrollBy: () => undefined,
  });
  vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [] });
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  vi.stubGlobal('queueMicrotask', () => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the selection on the client', () => {
  it('selects, focuses and clears through the client', () => {
    const { client } = connectedView();
    expect(client.order).toEqual(['w', 'a', 'b', 'v', 'd']);
    expect(client.tabStopId).toBe('w');
    client.select('a');
    client.select('d', { range: true });
    expect([...client.selection]).toEqual(['a', 'b', 'v', 'd']);
    expect(client.anchorId).toBe('a');
    expect(client.focusId).toBe('d');
    expect(client.targetsFor('a')).toEqual(['a', 'b', 'v']);
    expect(client.selectedFor('a')).toEqual(['a', 'b', 'v']);
    expect(client.splitPartners('a')).toEqual(['b']);
    client.selectAll(['w'], { add: true });
    expect(client.selection.has('w')).toBe(true);
    client.clearSelection();
    expect(client.selection.size).toBe(0);
    expect(client.anchorId).toBeUndefined();
  });

  it('what the components set reaches the selection', () => {
    const { client } = connectedView();
    client.anchorId = 'a';
    client.focusId = 'b';
    client.showFocus = true;
    client.dragIds = ['a'];
    client.dragAlone = true;
    client.dropTarget = { id: 'd', position: 'after' };
    expect(client.anchorId).toBe('a');
    expect(client.focusId).toBe('b');
    expect(client.showFocus).toBe(true);
    expect(client.dragIds).toEqual(['a']);
    expect(client.dragAlone).toBe(true);
    expect(client.dropTarget).toEqual({ id: 'd', position: 'after' });
    expect(client.tabStopId).toBe('b');
  });

  it('a drag with the mouse counts as dragging, a move with Ctrl+X does not', () => {
    const { client } = connectedView();
    expect(client.dragging).toBe(false);
    client.dragIds = ['a'];
    expect(client.dragging).toBe(true);
    client.dragIds = [];
    client.startMoving(['c']);
    expect(client.dragIds).toEqual(['c']);
    expect(client.dragging).toBe(false);
    client.cancelMoving();
  });

  it('a deleted node leaves the selection', () => {
    const { client, receive } = connectedView();
    client.select('d');
    receive({ type: 'patch', upserts: [], deletes: ['d'] });
    expect(client.selection.size).toBe(0);
    expect(client.focusId).toBeUndefined();
  });

  it('moving without dragging: a notice to cancel, and the entries go to the mark', () => {
    const { client, sent } = connectedView();
    client.startMoving([]);
    expect(client.moveIds).toEqual([]);
    client.startMoving(['c']);
    expect(client.moveIds).toEqual(['c']);
    expect(client.dragIds).toEqual(['c']);
    expect(client.noticeAction).toBeDefined();
    client.noticeAction!.run();
    expect(client.moveIds).toEqual([]);
    expect(client.notice).toBeUndefined();
    client.cancelMoving();
    client.startMoving(['c']);
    client.dropTarget = { id: 'd', position: 'after' };
    client.finishMoving();
    expect(sent.at(-1)).toMatchObject({ type: 'move', nodeId: 'c', targetId: 'd' });
    // From the keyboard: next to the focus.
    client.startMoving(['c']);
    client.focusId = 'd';
    client.finishMoving('focus');
    expect(sent.at(-1)).toMatchObject({ type: 'move', nodeId: 'c', targetId: 'd' });
    // Nowhere to go: nothing is sent.
    const count = sent.length;
    client.startMoving(['c']);
    client.finishMoving();
    expect(sent.length).toBe(count);
  });
});

describe('the search on the client', () => {
  it('follows the field, and goes through the matches', async () => {
    const { client } = connectedView();
    client.setSearch('ap');
    expect(client.searchText).toBe('ap');
    expect(client.query).toBe('');
    vi.advanceTimersByTime(1000);
    expect(client.query).toBe('ap');
    expect(client.hitOrder).toEqual(['a', 'd']);
    expect(client.allHits).toEqual(['a', 'd']);
    expect(client.remoteHitOrder).toEqual([]);
    expect(client.searchHides('b')).toBe(true);
    client.goToHit(1);
    expect(client.currentHit).toBe('a');
    client.goToHit(1, { keepFocus: true });
    expect(client.currentHit).toBe('d');
    expect(client.focusId).toBe('d');
    client.currentHit = undefined;
    expect(client.currentHit).toBeUndefined();
    // In the whole list: nothing hidden, collapsed stays collapsed without a match below.
    client.setSearchMode('context');
    expect(client.searchMode).toBe('context');
    expect(client.inContext).toBe(true);
    expect(client.searchHides('b')).toBe(false);
    expect(client.expandedNow(client.nodes.get('b')!)).toBe(false);
    client.searchMode = 'filter';
    expect(client.inContext).toBe(false);
    // No matches: nowhere to go.
    client.setSearch('zzz', { now: true });
    client.goToHit(1);
    expect(client.currentHit).toBeUndefined();
    expect(client.filter?.hits.size).toBe(0);
  });

  it('reads Labs and follows changes; not readable, every experiment stays off', async () => {
    vi.useRealTimers();
    const { client } = connectedView();
    await labsSetting.setValue({ markFollowsFront: true });
    expect(client.labsReady).toBe(false);
    client.watchSettings();
    await vi.waitFor(() => expect(client.labsReady).toBe(true));
    expect(client.labs.markFollowsFront).toBe(true);
    await labsSetting.setValue({});
    await vi.waitFor(() => expect(client.labs.markFollowsFront).toBe(false));
    vi.spyOn(labsSetting, 'getValue').mockRejectedValueOnce(new Error('gone'));
    const other = connectedView().client;
    other.watchSettings();
    await vi.waitFor(() => expect(other.labsReady).toBe(true));
    expect(other.labs.markFollowsFront).toBe(false);
  });

  it('searching in words and page texts follows the settings', async () => {
    vi.useRealTimers();
    const { client } = connectedView();
    await searchWordsSetting.setValue(true);
    await searchPageTextSetting.setValue(true);
    client.watchSettings();
    await vi.waitFor(() => expect(client.searchWords && client.searchPageText).toBe(true));
    // Switched on the settings page meanwhile.
    await searchWordsSetting.setValue(false);
    await searchPageTextSetting.setValue(false);
    await vi.waitFor(() => expect(client.searchWords || client.searchPageText).toBe(false));
    client.searchWords = true;
    expect(client.searchWords).toBe(true);
    client.searchWords = false;
    expect(client.searchWords).toBe(false);
    client.searchPageText = false;
    expect(client.searchPageText).toBe(false);
  });
});

describe('closing a notice', () => {
  it('is the "no" of a notice that asks, and only of that one', () => {
    const { client } = connectedView();
    const no = vi.fn();
    client.showNotice('Do this?', { onClose: no });
    client.closeNotice();
    expect(client.notice).toBeUndefined();
    expect(no).toHaveBeenCalledTimes(1);
    // Replaced by another notice: closing that one answers nothing.
    client.showNotice('Do this?', { onClose: no });
    client.notice = 'Something else';
    client.closeNotice();
    client.showNotice('Just so', { transient: true });
    client.closeNotice();
    expect(no).toHaveBeenCalledTimes(1);
  });
});

describe('titles being fetched', () => {
  it('shows how far it is, until the background says it is over', () => {
    const { client, receive } = connectedView();
    receive({ type: 'title-progress', done: 0, total: 3 });
    expect(client.titles).toEqual({ done: 0, total: 3 });
    receive({ type: 'title-progress' });
    expect(client.titles).toBeUndefined();
  });
});

describe('a private window opened from a saved one closed', () => {
  it('"Update the entry" sends back its tabs and what opened there', () => {
    const { client, receive, sent } = connectedView();
    const window = { id: 7, focused: false, tabs: [] };
    const opened = [{ id: 'a', tabId: 70, print: 'x' }];
    receive({ type: 'private-closed', window, sourceId: 'w', sourceTitle: 'Mine', opened });
    expect(client.notice).toBe(t.privateWindows.closedFromNotice('Mine'));
    client.noticeAction?.run();
    expect(sent).toContainEqual({ type: 'private-update', nodeId: 'w', window, opened });
  });
});

describe('the browser start', () => {
  it('says that the start window was closed, with the way to the setting, and notes it', async () => {
    const { client, receive } = connectedView();
    const query = vi.spyOn(browser.tabs, 'query').mockImplementation(async () => []);
    receive({ type: 'start-window-closed' });
    expect(client.notice).toBe(t.tree.startWindowClosed);
    expect(client.noticeAction?.label).toBe(t.tree.startWindowClosedSetting);
    client.noticeAction?.run();
    expect(query).toHaveBeenCalled();
    await vi.waitFor(async () => expect(await startWindowHintShownSetting.getValue()).toBe(true));
  });
});

describe('settings from another device that wait', () => {
  it('a notice says so once per new change, with the way to the settings', async () => {
    vi.useRealTimers();
    const { client } = connectedView();
    await settingsWaiting.setValue({ privateClose: { v: 'discard', t: 200 } });
    client.watchSettings();
    await vi.waitFor(() =>
      expect(client.notice).toBe(
        'A setting from another device is waiting for you. Tab-Bat did not take it over by itself.',
      ),
    );
    expect(client.noticeAction?.label).toBe('Show');
    const create = vi
      .spyOn(browser.tabs, 'create')
      .mockImplementation((() => Promise.resolve({})) as never);
    vi.spyOn(browser.tabs, 'query').mockImplementation((() => Promise.resolve([])) as never);
    vi.spyOn(browser.windows, 'getLastFocused').mockImplementation((() =>
      Promise.resolve({ id: 1, type: 'normal', incognito: false })) as never);
    vi.spyOn(browser.windows, 'update').mockImplementation((() => Promise.resolve({})) as never);
    client.noticeAction?.run();
    await vi.waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        windowId: 1,
        url: expect.stringMatching(/options\.html#transfer-waiting$/) as unknown,
      }),
    );
    // Closed, and the same one stored again: no new notice.
    client.notice = undefined;
    await settingsWaiting.setValue({
      privateClose: { v: 'discard', t: 200 },
      backupsKept: { v: 1, t: 100 },
    });
    await new Promise((done) => setTimeout(done, 20));
    expect(client.notice).toBeUndefined();
    // A newer one: said again, with the count.
    await settingsWaiting.setValue({
      privateClose: { v: 'discard', t: 300 },
      backupsKept: { v: 1, t: 100 },
    });
    await vi.waitFor(() => expect(client.notice).toMatch(/^2 settings from another device/));
  });
});

describe('tabs that were in the window already', () => {
  const step = (id: string) => ({ id, label: 'Move', at: 0 });
  const undoState = (...ids: string[]) =>
    ({ type: 'undo-state', undo: ids.map(step), redo: [] }) as unknown as ToViewMessage;
  const pairs = [{ added: 'a', older: 'd' }];
  const said = (stepId?: string): ToViewMessage => ({
    type: 'notice',
    message: 'Twice now',
    twice: { pairs, key: 'k', ...(stepId === undefined ? {} : { stepId }) },
  });

  it('the notice stays, with both buttons about that step', () => {
    const { client, receive, sent } = connectedView();
    receive(undoState('s1'));
    receive(said('s1'));
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(client.notice).toBe('Twice now');
    expect(client.noticeAction?.label).toBe(t.alreadyThere.keepOlder(1));
    client.noticeAction?.run();
    expect(sent).toContainEqual({ type: 'keep-older', pairs, key: 'k' });
    expect(client.noticeMore?.label).toBe(t.tree.undo);
    client.noticeMore?.run();
    expect(sent.at(-1)).toMatchObject({ type: 'undo' });
  });

  it('goes with the next step, and does not show for one that is past; another notice stays', () => {
    const { client, receive } = connectedView();
    receive(undoState('s1'));
    receive(said('s1'));
    receive(undoState('s2', 's1'));
    expect(client.notice).toBeUndefined();
    receive(said('s1'));
    expect(client.notice).toBeUndefined();
    receive(undoState('s1'));
    receive(said('s1'));
    client.showNotice('Something else');
    receive(undoState('s3', 's1'));
    expect(client.notice).toBe('Something else');
    expect(client.noticeMore).toBeUndefined();
  });

  it('without a step to undo there is only the one button', () => {
    const { client, receive } = connectedView();
    receive(said());
    expect(client.noticeAction).toBeDefined();
    expect(client.noticeMore).toBeUndefined();
  });

  it('a paste of what was copied here names the windows it came from; other text does not', async () => {
    const { client, sent } = connectedView();
    const pasted = () => sent.findLast((m) => m.type === 'paste');
    let text = '';
    const writeText = async (value: string) => void (text = value);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await client.copyTree(['a', 'b']);
    client.paste(text);
    expect(pasted()).toMatchObject({ from: ['w'] });
    client.paste('- [Else](https://example.com/else)');
    expect(pasted()).not.toHaveProperty('from');
  });
});
