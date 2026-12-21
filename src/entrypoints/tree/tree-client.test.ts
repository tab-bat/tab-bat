/**
 * The tree view's client without a page: a fake port in place of the background, and just
 * enough of `window`, `document` and `location` for the parts that measure rows (there
 * are none here, so scrolling finds nothing and gives up).
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage, ToViewMessage } from '@/lib/messages';
import { diagnosticsFileName } from '@/lib/diagnostics';
import { t } from '@/lib/i18n';
import { savePageText } from '@/lib/page-text';
import { labsOf } from '@/lib/labs';
import { TestTree } from '@/lib/tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, type TreeNode } from '@/lib/tree/types';
import { addVirtualRows, TreeClient } from './tree-client.svelte';
import { listId } from '../../lib/tree/test-tree';

/** The background's end of the connection: what the view sent, and a way to answer. */
function fakePort() {
  const listeners: ((message: ToViewMessage) => void)[] = [];
  const dropped: (() => void)[] = [];
  const sent: FromViewMessage[] = [];
  const port = {
    name: 'tree-view',
    postMessage: (message: FromViewMessage) => sent.push(message),
    onMessage: {
      addListener: (listener: (message: ToViewMessage) => void) => listeners.push(listener),
    },
    onDisconnect: { addListener: (listener: () => void) => dropped.push(listener) },
    disconnect: () => undefined,
  };
  return {
    port: port as unknown as Browser.runtime.Port,
    sent,
    receive: (message: ToViewMessage) => {
      for (const listener of listeners) listener(message);
    },
    /** The background goes away (stopped, or the extension reloaded). */
    drop: () => {
      for (const listener of dropped) listener();
    },
  };
}

/** A view connected to a fake background, with a tree of one window and two tabs. */
function connectedView() {
  const background = fakePort();
  vi.spyOn(browser.runtime, 'connect').mockReturnValue(background.port);
  const client = new TreeClient();
  client.connect();
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 10, active: true });
  return { client, background, tree };
}

describe('TreeClient', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.useFakeTimers();
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('window', { scrollY: 0, innerHeight: 800, scrollTo: () => undefined });
    vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [] });
    vi.stubGlobal('CSS', { escape: (text: string) => text });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('“Keep in the list” and back are one message each to the background', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.sent.length = 0;
    client.setKeptInList(['w'], true);
    client.setKeptInList(['w'], false);
    expect(background.sent).toEqual([
      { type: 'set-keep-in-list', nodeIds: ['w'], on: true },
      { type: 'set-keep-in-list', nodeIds: ['w'], on: false },
    ]);
  });

  it("pastes OneTab's list as saved windows with titles; plain addresses as before", () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.focusId = 'a';
    background.sent.length = 0;
    const oneTab = ['https://x.example/ | X', '', 'https://y.example/ | Y | Z'].join('\r\n');
    expect(client.paste(oneTab)).toBe(true);
    expect(background.sent).toEqual([
      {
        type: 'paste',
        rowId: 'a',
        items: [
          {
            kind: 'window',
            children: [{ kind: 'tab', url: 'https://x.example/', text: 'X', children: [] }],
          },
          {
            kind: 'window',
            children: [{ kind: 'tab', url: 'https://y.example/', text: 'Y | Z', children: [] }],
          },
        ],
      },
    ]);
    background.sent.length = 0;
    expect(client.paste(['https://x.example/', 'https://y.example/'].join('\n'))).toBe(true);
    expect(background.sent[0]).toMatchObject({
      type: 'paste',
      items: [{ kind: 'tab' }, { kind: 'tab' }],
    });
    expect(background.sent[0]).not.toHaveProperty('skipped');
    // Lines left out of OneTab's list go along, for the background to say so.
    background.sent.length = 0;
    const odd = ['https://x.example/ | X', 'A line between', 'https://y.example/ | Y'].join('\n');
    expect(client.paste(odd)).toBe(true);
    expect(background.sent[0]).toMatchObject({ type: 'paste', skipped: 1 });
    // A group copied from OneTab: its title names the window, its note comes along.
    background.sent.length = 0;
    const copied = ['My tabs', 'Its note', 'https://x.example/ | X'].join('\n');
    expect(client.paste(copied)).toBe(true);
    expect(background.sent[0]).toMatchObject({
      type: 'paste',
      items: [
        {
          kind: 'window',
          text: 'My tabs',
          children: [
            { kind: 'note', text: 'Its note' },
            { kind: 'tab', url: 'https://x.example/' },
          ],
        },
      ],
    });
    expect(background.sent[0]).not.toHaveProperty('skipped');
  });

  it("a paste of OneTab's list leaves out Tab-Bat's own tree page, whatever its title", () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.focusId = 'a';
    background.sent.length = 0;
    const own = browser.runtime.getURL('/tree.html');
    expect(client.paste(['https://x.example/ | X', `${own} | My tree`].join('\n'))).toBe(true);
    expect(background.sent).toEqual([
      {
        type: 'paste',
        rowId: 'a',
        skipped: 1,
        items: [
          {
            kind: 'window',
            children: [{ kind: 'tab', url: 'https://x.example/', text: 'X', children: [] }],
          },
        ],
      },
    ]);
  });

  it("what a closing window's mark says follows its list: its archive size, never stored", () => {
    const { client, background, tree } = connectedView();
    const kept = listId('kept');
    tree.window('c', { chromeWindowId: 4, closingSince: 1000 });
    tree.tab('c1', 'c', { chromeTabId: 40 });
    tree.window('k', { chromeWindowId: 2, closingSince: 1000, listId: kept });
    tree.tab('k1', 'k', { chromeTabId: 20 });
    tree.window('p', { chromeWindowId: 3, closingSince: 1000, listId: PRIVATE_LIST });
    tree.tab('p1', 'p', { chromeTabId: 30 });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.lists = [
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: kept, name: 'Kept', archiveSize: 0 },
      { id: PRIVATE_LIST, name: 'Private', archiveSize: 50 },
    ];
    // A list with an archive keeps the window there; one without none.
    expect(client.closingOutcome('c')).toBe('archive');
    expect(client.closingTitle('c')).toBe('archive');
    expect(client.closingOutcome('k')).toBe('remove');
    // The private windows: nothing of them stays, whatever the size.
    expect(client.closingOutcome('p')).toBe('remove');
  });

  it('Labs, the mark follows the front: a closing window worked tab by tab shows that it keeps its tabs', () => {
    const { client, background, tree } = connectedView();
    tree.window('t', { chromeWindowId: 5, closingSince: 1000, nextOnClose: 'order' });
    tree.tab('t1', 't', { chromeTabId: 50 });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.lists = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }];
    expect(client.closingOutcome('t')).toBe('archive');
    client.drag.labs = labsOf({ markFollowsFront: true });
    expect(client.closingOutcome('t')).toBe('keep');
    expect(client.closingTitle('t')).toBe('keep');
  });

  it('takes the tree from the snapshot and patches', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    expect(client.loaded).toBe(true);
    expect([...client.nodes.keys()].sort()).toEqual(['a', 'root', 'w']);
    background.receive({ type: 'patch', upserts: [], deletes: ['a'] });
    expect(client.nodes.has('a')).toBe(false);
  });

  it('an entry deleted elsewhere leaves its renaming, its menu, the current match and the move', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w');
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.startRename('a');
    client.contextMenu = { nodeId: 'a', x: 0, y: 0 };
    client.currentHit = 'a';
    client.startMoving(['a', 'b']);
    client.dropTarget = { id: 'a', position: 'after' };
    background.receive({ type: 'patch', upserts: [], deletes: ['a'] });
    expect(client.renamingId).toBeUndefined();
    expect(client.contextMenu).toBeUndefined();
    expect(client.currentHit).toBeUndefined();
    expect(client.moveIds).toEqual(['b']);
    expect(client.dragIds).toEqual(['b']);
    expect(client.dropTarget).toBeUndefined();
    // The blur of the renaming field that goes away sends nothing for the entry gone.
    const before = background.sent.length;
    client.finishRename(true);
    expect(background.sent.length).toBe(before);
    // The last entry on the move gone: the move is over.
    background.receive({ type: 'patch', upserts: [], deletes: ['b'] });
    expect(client.moveIds).toEqual([]);
    expect(client.dragIds).toEqual([]);
  });

  it('what points at other entries stays when an entry is deleted', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w');
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.startRename('b');
    client.contextMenu = { nodeId: 'b', x: 0, y: 0 };
    client.currentHit = 'b';
    background.receive({ type: 'patch', upserts: [], deletes: ['a'] });
    expect(client.renamingId).toBe('b');
    expect(client.contextMenu?.nodeId).toBe('b');
    expect(client.currentHit).toBe('b');
  });

  it('keeps what the small window of a link is told', () => {
    const { client, background } = connectedView();
    const link = { url: 'https://a.example/', title: 'A', fromPrivate: {} };
    background.receive({ type: 'link', token: 'k', link });
    expect(client.linkWaiting).toEqual({ token: 'k', link, added: undefined });
    background.receive({ type: 'link', token: 'k', added: true });
    expect(client.linkWaiting).toEqual({ token: 'k', link: undefined, added: true });
  });

  describe('the background goes away', () => {
    /** A view whose background can stop and start: one port for each connection. */
    function restartingView() {
      const ports: ReturnType<typeof fakePort>[] = [];
      const connect = vi.spyOn(browser.runtime, 'connect').mockImplementation(() => {
        const next = fakePort();
        ports.push(next);
        return next.port;
      });
      const client = new TreeClient();
      client.connect();
      const snapshot = { type: 'snapshot' as const, nodes: [...new TestTree().nodes.values()] };
      return { client, ports, connect, snapshot };
    }
    const changes = (port: ReturnType<typeof fakePort>) =>
      port.sent.filter((message) => message.type !== 'ping');
    const rename: FromViewMessage = { type: 'rename', nodeId: 'w', name: 'Work' };
    const remove: FromViewMessage = { type: 'delete', nodeId: 'a' };

    const closeAll: FromViewMessage = { type: 'save-close-all' };

    it('a change made meanwhile goes to the next one, once', () => {
      const { client, ports, snapshot } = restartingView();
      ports[0]!.receive(snapshot);
      ports[0]!.drop();
      client.send(rename);
      vi.advanceTimersByTime(500);
      // Not before its tree: a connection that ends without one did nothing.
      expect(changes(ports[1]!)).toEqual([]);
      ports[1]!.drop();
      client.send(remove);
      vi.advanceTimersByTime(500);
      ports[2]!.receive(snapshot);
      expect(changes(ports[2]!)).toEqual([rename, remove]);
      ports[2]!.receive({ type: 'done' });
      ports[2]!.receive({ type: 'done' });
      ports[2]!.drop();
      vi.advanceTimersByTime(500);
      ports[3]!.receive(snapshot);
      expect(changes(ports[3]!)).toEqual([]);
      expect(client.requestNotices).toEqual([]);
    });

    it('a late request is not done any more and said; what was typed is', () => {
      const { client, ports, snapshot } = restartingView();
      client.send({ type: 'undo' });
      client.send(closeAll);
      client.send(rename);
      client.send({ type: 'list-backups' });
      vi.advanceTimersByTime(3001);
      client.send(remove);
      ports[0]!.receive(snapshot);
      expect(changes(ports[0]!)).toEqual([rename, remove]);
      expect(client.requestNotices).toEqual([t.tree.notDone]);
      client.closeRequestNotice(t.tree.notDone);
      expect(client.requestNotices).toEqual([]);
    });

    it('just in time is not late', () => {
      const { client, ports, snapshot } = restartingView();
      client.send(closeAll);
      vi.advanceTimersByTime(3000);
      ports[0]!.receive(snapshot);
      expect(changes(ports[0]!)).toEqual([closeAll]);
      expect(client.requestNotices).toEqual([]);
    });

    it('while the message shows, all but text is refused at once', () => {
      const { client, ports, snapshot } = restartingView();
      vi.advanceTimersByTime(10_000);
      expect(client.noAnswer).toBe(t.tree.noAnswer);
      client.send({ type: 'list-backups' });
      expect(client.requestNotices).toEqual([]);
      client.send(closeAll);
      client.send(rename);
      expect(client.requestNotices).toEqual([t.tree.notDone]);
      ports[0]!.receive(snapshot);
      expect(changes(ports[0]!)).toEqual([rename]);
    });

    it('a new note asked for several times comes once', () => {
      const { client, ports, snapshot } = restartingView();
      for (let i = 0; i < 3; i++) client.insertBelow('note', 'w');
      ports[0]!.receive(snapshot);
      expect(changes(ports[0]!).map((message) => message.type)).toEqual(['insert']);
    });

    it('a change it may have done or not is said and not made again', () => {
      const { client, ports, snapshot } = restartingView();
      ports[0]!.receive(snapshot);
      client.send(rename);
      ports[0]!.drop();
      expect(client.requestNotices).toEqual([t.tree.backgroundStopped]);
      vi.advanceTimersByTime(500);
      ports[1]!.receive(snapshot);
      // Its first words do not take the place of it.
      ports[1]!.receive({ type: 'notice', message: 'Something else' });
      expect(client.requestNotices).toEqual([t.tree.backgroundStopped]);
      expect(changes(ports[1]!)).toEqual([]);
    });

    it('a ping, a look or a question of the browser menu is no change: not said', () => {
      const { client, ports, snapshot } = restartingView();
      ports[0]!.receive(snapshot);
      vi.advanceTimersByTime(20_000);
      client.send({ type: 'link-ask', token: 'k' });
      client.send({ type: 'reveal-active' });
      ports[0]!.drop();
      client.send({ type: 'stop-titles' });
      vi.advanceTimersByTime(500);
      ports[1]!.receive(snapshot);
      expect(ports[1]!.sent).toEqual([]);
      expect(client.requestNotices).toEqual([]);
    });

    it('a request that cannot be sent is said and counts for no answer', () => {
      const { client, ports, snapshot } = restartingView();
      const refuse = vi.fn((message: FromViewMessage) => {
        if (message.type === 'rename') throw new Error('could not be cloned');
        ports[0]!.sent.push(message);
      });
      (ports[0]!.port as { postMessage: unknown }).postMessage = refuse;
      client.send(rename);
      client.send(remove);
      ports[0]!.receive(snapshot);
      expect(changes(ports[0]!)).toEqual([remove]);
      expect(client.requestNotices).toEqual([t.tree.notSent]);
      client.closeRequestNotice(t.tree.notSent);
      ports[0]!.receive({ type: 'done' });
      ports[0]!.drop();
      expect(client.requestNotices).toEqual([]);
      // And the view connects again.
      vi.advanceTimersByTime(500);
      expect(ports.length).toBe(2);
    });

    it('it says so when no tree comes for long, also over several connections, until one does', () => {
      const { client, ports, snapshot } = restartingView();
      vi.advanceTimersByTime(9000);
      expect(client.noAnswer).toBeUndefined();
      ports[0]!.drop();
      vi.advanceTimersByTime(1000);
      expect(client.noAnswer).toBe(t.tree.noAnswer);
      ports.at(-1)!.receive(snapshot);
      expect(client.noAnswer).toBeUndefined();
      vi.advanceTimersByTime(60_000);
      expect(client.noAnswer).toBeUndefined();
      // The same when it goes later.
      ports.at(-1)!.drop();
      vi.advanceTimersByTime(10_000);
      expect(client.noAnswer).toBe(t.tree.noAnswer);
    });

    it('a background without a tree says why, in place of "does not answer"', () => {
      const { client, ports, snapshot } = restartingView();
      ports[0]!.receive({ type: 'no-tree', message: 'No database' });
      vi.advanceTimersByTime(60_000);
      expect(client.noAnswer).toBe('No database');
      client.send(closeAll);
      expect(client.requestNotices).toEqual([t.tree.notDone]);
      ports[0]!.drop();
      vi.advanceTimersByTime(500);
      ports[1]!.receive(snapshot);
      expect(client.noAnswer).toBeUndefined();
      expect(changes(ports[1]!)).toEqual([]);
    });

    it('a connection the browser refuses is tried again, until the view closes', () => {
      const { client, ports, connect, snapshot } = restartingView();
      ports[0]!.receive(snapshot);
      ports[0]!.drop();
      connect.mockImplementation(() => {
        throw new Error('no connection');
      });
      client.send(rename);
      vi.advanceTimersByTime(60_000);
      expect(client.noAnswer).toBe(t.tree.noAnswer);
      const back = fakePort();
      connect.mockReturnValue(back.port);
      vi.advanceTimersByTime(500);
      back.receive(snapshot);
      expect(changes(back)).toEqual([rename]);
      expect(client.noAnswer).toBeUndefined();
      back.drop();
      client.stop();
      const tries = connect.mock.calls.length;
      vi.advanceTimersByTime(60_000);
      expect(connect.mock.calls.length).toBe(tries);
      expect(client.noAnswer).toBeUndefined();
    });
  });

  it('a snapshot again (the background started anew) takes only what changed', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    const window = client.nodes.get('w');
    const copies = structuredClone([...tree.nodes.values()]).filter((node) => node.id !== 'a');
    const changed = { ...copies.find((node) => node.id === 'w')!, name: 'Renamed' };
    background.receive({
      type: 'snapshot',
      nodes: [...copies.filter((node) => node.id !== 'w'), changed],
    });
    // Unchanged: the same object, so that its row is not drawn again.
    expect(client.nodes.get('root')).toBe(tree.nodes.get('root'));
    expect(client.nodes.get('w')).not.toBe(window);
    expect(client.nodes.get('w')).toMatchObject({ name: 'Renamed' });
    expect(client.nodes.has('a')).toBe(false);
  });

  it('finds a tab by the text of its page, whatever its case', async () => {
    // The database (fake) waits on real timers.
    vi.useRealTimers();
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    const tab = tree.nodes.get('a') as { url: string };
    await savePageText(tab.url, 'An article about SpaceFlight');
    client.searchPageText = true;
    client.setSearch('spaceflight', { now: true });
    await vi.waitFor(() => expect(client.filter?.hits.has('a')).toBe(true));
  });

  it('the trees of other devices are searched as the own one: once typing pauses', () => {
    const { client, tree } = connectedView();
    client.remotes = [
      {
        machine: { id: 'm', label: 'Laptop' },
        writtenAt: 1,
        nodes: [...tree.nodes.values()],
      } as unknown as TreeClient['remotes'][number],
    ];
    client.setSearch('https');
    expect(client.remoteHitOrder).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(client.remoteHitOrder).toEqual(['remote:m|a']);
  });

  // The view connects after an update while the background is still catching up: the
  // active tab is reported before the view has its node.
  it('following the active tab, a tab not here yet is shown once it arrives, without a note', () => {
    const { client, background, tree } = connectedView();
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'active-tab', nodeId: 'b' });
    expect(client.notice).toBeUndefined();
    expect(client.selection.has('b')).toBe(false);

    const later = tree.tab('b', 'w', { chromeTabId: 11 });
    background.receive({ type: 'patch', upserts: [later, tree.nodes.get('w')!], deletes: [] });
    expect(client.notice).toBeUndefined();
    expect([...client.selection]).toEqual(['b']);
  });

  // Closing the last open tab of a window worked through tab by tab makes a tab of another
  // window active for the moment until the window opens again with its next tab.
  it('following waits for a window that opens again with its next tab, then follows it', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: null, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect(client.selection.size).toBe(0);
    // The window opens again with its next tab, which becomes the active one: followed.
    const opened = [
      { ...tree.nodes.get('n')!, chromeWindowId: 5 },
      { ...tree.nodes.get('next')!, chromeTabId: 50 },
    ] as TreeNode[];
    background.receive({ type: 'patch', upserts: opened, deletes: [] });
    background.receive({ type: 'active-tab', nodeId: 'next' });
    expect([...client.selection]).toEqual(['next']);
    background.receive({ type: 'next-opening', windows: [] });
    expect([...client.selection]).toEqual(['next']);
  });

  // The order the browser gives: the background says the window opened before the browser
  // reports its new tab as the active one. No jump to the other window's tab in between.
  it('following, the window opened again before its new tab is reported: no jump in between', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: null, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    const reveal = vi.spyOn(client, 'reveal');
    const opened = [
      { ...tree.nodes.get('n')!, chromeWindowId: 5 },
      { ...tree.nodes.get('next')!, chromeTabId: 50 },
    ] as TreeNode[];
    background.receive({ type: 'patch', upserts: opened, deletes: [] });
    background.receive({ type: 'next-opening', windows: [] });
    expect(reveal).not.toHaveBeenCalled();
    background.receive({ type: 'active-tab', nodeId: 'next' });
    expect(reveal).toHaveBeenCalledTimes(1);
    expect([...client.selection]).toEqual(['next']);
    vi.advanceTimersByTime(2000);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('following, the next tab is brought into view at once, not selected and no jump', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    const reveal = vi.spyOn(client, 'reveal');
    const opening: ToViewMessage = {
      type: 'next-opening',
      windows: [{ windowId: 'n', tabId: 'next' }],
    };
    background.receive(opening);
    expect(reveal).toHaveBeenCalledWith('next', {
      select: false,
      remember: false,
      following: true,
    });
    expect(client.selection.size).toBe(0);
    // Said again (as when another window joins): not once more.
    background.receive(opening);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('not following, the list stays where it is', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = false;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    const reveal = vi.spyOn(client, 'reveal');
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    expect(reveal).not.toHaveBeenCalled();
  });

  it('following, when no next tab opens after all, the active tab is shown then', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: null, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect(client.selection.size).toBe(0);
    background.receive({ type: 'next-opening', windows: [] });
    // A moment for the report of a new active tab, which does not come.
    expect(client.selection.size).toBe(0);
    vi.advanceTimersByTime(1000);
    expect([...client.selection]).toEqual(['a']);
  });

  it('following, the moment it waits for a new active tab ends with the connection or with following', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: null, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    // Following switched off while it waits: nothing shown (but the next tab, at once).
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    const reveal = vi.spyOn(client, 'reveal');
    background.receive({ type: 'active-tab', nodeId: 'a' });
    background.receive({ type: 'next-opening', windows: [] });
    client.followActive = false;
    vi.advanceTimersByTime(1000);
    expect(reveal).not.toHaveBeenCalled();
    // The background goes away while it waits: nothing shown, nothing held.
    client.followActive = true;
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    reveal.mockClear();
    background.receive({ type: 'active-tab', nodeId: 'a' });
    background.receive({ type: 'next-opening', windows: [] });
    background.drop();
    vi.advanceTimersByTime(1000);
    expect(reveal).not.toHaveBeenCalled();
  });

  it('the background gone while a window opens again: nothing shown as opening, following goes on', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: null, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    tree.tab('b', 'w', { chromeTabId: 11 });
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect(client.opensNext('n')).toBe(true);
    background.drop();
    expect(client.nextOpening).toEqual([]);
    expect(client.opensNext('n')).toBe(false);
    // The background back: the next active tab is followed, nothing waits any more.
    vi.advanceTimersByTime(5000);
    background.receive({ type: 'active-tab', nodeId: 'b' });
    expect([...client.selection]).toEqual(['b']);
  });

  it('asked to show the active tab while a window opens again with its next tab, it is shown', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: null, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect(client.selection.size).toBe(0);
    // The button "show the active tab": not held by the wait.
    background.receive({ type: 'active-tab', nodeId: 'a', reveal: true });
    expect([...client.selection]).toEqual(['a']);
  });

  it('an entry only brought into view leaves the focus where it is', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w', { chromeTabId: 11 });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    // The rows are in the page and shown.
    const row = {
      getBoundingClientRect: () => ({ top: 100, bottom: 120, height: 20 }),
      closest: () => null,
      querySelector: () => ({
        focus: () => undefined,
        getBoundingClientRect: () => ({ top: 100, bottom: 120 }),
      }),
    };
    vi.stubGlobal('document', { querySelector: () => row, querySelectorAll: () => [] });
    vi.stubGlobal('window', { scrollY: 0, innerHeight: 800, scrollBy: () => undefined });
    client.focusRow('a');
    client.reveal('b', { select: false, remember: false });
    vi.advanceTimersByTime(2000);
    expect(client.focusId).toBe('a');
    expect(client.selection.size).toBe(0);
  });

  it('asked to show the active tab, one that is not here is said', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'active-tab', nodeId: 'b', reveal: true });
    expect(client.notice).toBe(t.tree.noActiveTab);
  });

  it('a later active tab replaces the one following waited for', () => {
    const { client, background, tree } = connectedView();
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'active-tab', nodeId: 'b' });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect([...client.selection]).toEqual(['a']);
    client.selection.clear();
    // The tab waited for before arrives: it is no longer the active one, nothing jumps.
    const later = tree.tab('b', 'w', { chromeTabId: 11 });
    background.receive({ type: 'patch', upserts: [later], deletes: [] });
    expect(client.selection.size).toBe(0);
    expect(client.notice).toBeUndefined();
  });

  // The background woke up and the view connected again (often as its window comes to the
  // front, in the middle of a double-click): the same active tab is no reason to jump.
  it('following the active tab, the same tab reported again leaves the list alone', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w', { chromeTabId: 11 });
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect([...client.selection]).toEqual(['a']);
    client.select('b');
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect([...client.selection]).toEqual(['b']);
    // Another tab becomes the active one: followed; the button shows the same one again.
    background.receive({ type: 'active-tab', nodeId: 'b' });
    client.select('a');
    background.receive({ type: 'active-tab', nodeId: 'b', reveal: true });
    expect([...client.selection]).toEqual(['b']);
  });

  // A state filter is meant to stay while one works through the tree: following on its own
  // never switches it (or the search) off; a tab it hides is simply not shown.
  it('following, a tab the state filter hides leaves the filter on; asked for, it clears it', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w', { chromeTabId: 11, favoriteAt: 1 });
    tree.window('s', { chromeWindowId: null });
    tree.tab('x', 's', { chromeTabId: null });
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.setStateFilter('saved');
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect(client.stateFilter).toBe('saved');
    expect(client.selection.size).toBe(0);
    // A tab the filter shows is followed as usual.
    client.setStateFilter('favorites');
    background.receive({ type: 'active-tab', nodeId: 'b' });
    expect(client.stateFilter).toBe('favorites');
    expect([...client.selection]).toEqual(['b']);
    // A tab switch the filter hides: the filter and the place in it stay.
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect(client.stateFilter).toBe('favorites');
    expect([...client.selection]).toEqual(['b']);
    // The same with a search.
    client.setSearch('nothing here', { now: true });
    background.receive({ type: 'active-tab', nodeId: 'b' });
    expect(client.query).toBe('nothing here');
    // An entry the quick list or the popup shows in the tree: the filter and the search make way.
    background.receive({ type: 'reveal', nodeId: 'a' });
    expect(client.stateFilter).toBe('all');
    expect(client.query).toBe('');
    expect([...client.selection]).toEqual(['a']);
  });

  it('following, the next tab of a window the state filter hides leaves the filter on', () => {
    const { client, background, tree } = connectedView();
    tree.window('n', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('next', 'n', {});
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.setStateFilter('favorites');
    const cleared = vi.spyOn(client, 'clearSearch');
    background.receive({ type: 'next-opening', windows: [{ windowId: 'n', tabId: 'next' }] });
    expect(cleared).not.toHaveBeenCalled();
    expect(client.stateFilter).toBe('favorites');
  });

  // A search in the whole list draws every row: a tab it does not find is still followed,
  // and the search stays.
  it('following, a search in the whole list follows a tab that is no match and stays', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w', { chromeTabId: 11, title: 'Spaceflight news' });
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.setSearchMode('context');
    client.setSearch('spaceflight', { now: true });
    expect(client.searchHides('a')).toBe(false);
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect([...client.selection]).toEqual(['a']);
    expect(client.query).toBe('spaceflight');
    // The same tab, filtered: not shown, the search stays.
    client.selection.clear();
    client.setSearchMode('filter');
    background.receive({ type: 'active-tab', nodeId: 'b' });
    background.receive({ type: 'active-tab', nodeId: 'a' });
    expect([...client.selection]).toEqual(['b']);
    expect(client.query).toBe('spaceflight');
  });

  it('following, a tab waited for stays waited for when it is reported again', () => {
    const { client, background, tree } = connectedView();
    client.followActive = true;
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.receive({ type: 'active-tab', nodeId: 'b' });
    background.receive({ type: 'active-tab', nodeId: 'b' });
    const later = tree.tab('b', 'w', { chromeTabId: 11 });
    background.receive({ type: 'patch', upserts: [later, tree.nodes.get('w')!], deletes: [] });
    expect([...client.selection]).toEqual(['b']);
  });

  it('showing an entry opens what hides it: parents, the archive and a collapsed list', () => {
    const { client, background, tree } = connectedView();
    const work = listId('work');
    tree.window('old', { chromeWindowId: null, archivedAt: 1, listId: work, collapsed: true });
    tree.tab('deep', 'old', { chromeTabId: null });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.lists = [
      { id: listId('main'), name: 'Main' },
      { id: work, name: 'Work' },
    ];
    client.collapsedLists = [work];
    client.archiveOpen = false;
    background.sent.length = 0;

    client.reveal('deep');
    expect(background.sent).toEqual([{ type: 'set-collapsed', nodeId: 'old', collapsed: false }]);
    expect(client.archiveOpen).toBe(true);
    expect(client.collapsedLists).toEqual([]);
    expect([...client.selection]).toEqual(['deep']);
  });

  it('showing an entry that is gone does nothing', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.select('a');
    background.sent.length = 0;
    client.reveal('gone');
    expect(background.sent).toEqual([]);
    expect([...client.selection]).toEqual(['a']);
  });

  it('closes the other tabs and keeps them only when there are any', () => {
    const { client, background, tree } = connectedView();
    tree.tab('b', 'w', { chromeTabId: 11 });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.sent.length = 0;
    expect(client.closesOthers(['a', 'b'])).toBe(false);
    client.closeOthers(['a', 'b']);
    expect(background.sent).toEqual([]);
    expect(client.closesOthers(['a'])).toBe(true);
    client.closeOthers(['a']);
    expect(background.sent).toEqual([{ type: 'save-close-others', nodeIds: ['a'] }]);
  });

  it('moves windows to the archive: out of the selection, the focus on a row that stays', () => {
    const { client, background, tree } = connectedView();
    const work = listId('work');
    tree.window('x', { listId: work });
    tree.tab('x1', 'x');
    tree.window('y');
    tree.tab('y1', 'y');
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.lists = [
      { id: MAIN_LIST, name: 'Main', archiveSize: 1 },
      { id: work, name: 'Work', archiveSize: 0 },
    ];
    background.sent.length = 0;
    // "Work" keeps no archive: its window is left alone.
    expect(client.archivable(['w', 'x', 'y', 'a'])).toEqual(['w', 'y']);
    client.selectAll(['w', 'y']);
    client.focusId = 'a';
    client.moveToArchive(['w', 'y']);
    expect(background.sent).toEqual([{ type: 'move-to-archive', nodeIds: ['w', 'y'] }]);
    expect([...client.selection]).toEqual([]);
    // Only one finds room; the other stays and is the next row or after it.
    expect(client.focusId).toBe('x');
  });

  it('windows of the archive have no start or end to go to; the others of a selection do', () => {
    const { client, background, tree } = connectedView();
    tree.window('y');
    tree.window('old', { archivedAt: 1 });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    background.sent.length = 0;
    client.moveToEdge(['old'], 'start');
    expect(background.sent).toEqual([]);
    client.moveToEdge(['y', 'old'], 'start');
    expect(JSON.stringify(background.sent)).toContain('"y"');
    expect(JSON.stringify(background.sent)).not.toContain('"old"');
  });

  it('the last window of the tree to the archive: the focus goes nowhere', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.select('w');
    client.moveToArchive(['w']);
    expect(client.focusId).toBeUndefined();
    expect([...client.selection]).toEqual([]);
  });

  it('sends what the view asks for through the port', () => {
    const { client, background } = connectedView();
    background.receive({ type: 'snapshot', nodes: [] });
    client.showActive();
    expect(background.sent).toEqual([{ type: 'reveal-active' }]);
  });
  it('names how private each kind of list is, and nothing for a normal list', () => {
    const { client } = connectedView();
    client.lists = [
      { id: listId('main'), name: 'Main' },
      { id: listId('sealed'), name: 'Sealed', private: true },
      { id: listId('opens'), name: 'Opens', private: true, openPrivately: true },
    ];
    expect(client.privacyOf(PRIVATE_LIST)).toBe(t.tree.privateWindowsHint);
    expect(client.privacyOf(listId('sealed'))).toBe(t.tree.privateListHint);
    expect(client.privacyOf(listId('opens'))).toBe(t.tree.privateListOpensHint);
    expect(client.privacyOf(listId('main'))).toBeUndefined();
    expect(client.opensPrivately(listId('opens'))).toBe(true);
    expect(client.opensPrivately(listId('sealed'))).toBe(false);
    // Saved tabs of any private list never load their icon from their site.
    expect(client.iconFromSite(listId('main'), false)).toBe(true);
    expect(client.iconFromSite(listId('sealed'), false)).toBe(false);
    expect(client.iconFromSite(listId('sealed'), true)).toBe(true);
    expect(client.iconFromSite(listId('opens'), true)).toBe(false);
    expect(client.iconFromSite(PRIVATE_LIST, true)).toBe(false);
  });

  // Firefox, both windows private: moving out of a list that opens privately into the
  // private windows asked "move and reload", but nothing reloads.
  it('asks without a reload when saved entries move into the private windows from a list that opens privately', () => {
    const { client, background, tree } = connectedView();
    tree.nodes.get('w')!.listId = listId('opens');
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.lists = [{ id: listId('opens'), name: 'Opens', private: true, openPrivately: true }];
    client.moveToList(['w'], PRIVATE_LIST);
    expect(client.confirmAcross).toMatchObject({ toPrivate: true, ephemeral: true, reload: false });
    client.confirmAcross!.run();
    expect(background.sent).toContainEqual({
      type: 'move-to-list',
      nodeIds: ['w'],
      listId: PRIVATE_LIST,
    });
  });

  it('asks with a reload when entries move from a normal list into the private windows', () => {
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.moveToList(['w'], PRIVATE_LIST);
    expect(client.confirmAcross).toMatchObject({ toPrivate: true, ephemeral: true, reload: true });
    client.confirmAcross!.run();
    expect(background.sent).toContainEqual({
      type: 'move-to-list',
      nodeIds: ['w'],
      listId: PRIVATE_LIST,
      reopen: true,
    });
  });

  describe('moving or copying out of a private list asks first', () => {
    const VAULT = listId('vault');
    const MAIN = listId('main');
    const OPENS = listId('opens');
    const lists = [
      { id: MAIN, name: 'Main' },
      { id: VAULT, name: 'Vault', private: true },
      { id: OPENS, name: 'Opens', private: true, openPrivately: true },
    ];
    function inVault() {
      const view = connectedView();
      view.tree.nodes.get('w')!.listId = VAULT;
      view.tree.window('m', { listId: MAIN });
      view.tree.tab('mt', 'm');
      view.background.receive({ type: 'snapshot', nodes: [...view.tree.nodes.values()] });
      view.client.lists = lists;
      return view;
    }

    it('a move to the end of a normal list: asked, then sent as agreed', () => {
      const { client, background } = inVault();
      client.moveToList(['w'], MAIN);
      expect(background.sent).toEqual([]);
      expect(client.confirmAcross).toMatchObject({
        reload: false,
        keptNowhere: false,
        leaving: ['Vault'],
        leavingPrivateWindows: false,
        copy: false,
      });
      client.confirmAcross!.run();
      expect(background.sent).toEqual([
        { type: 'move-to-list', nodeIds: ['w'], listId: MAIN, leave: true },
      ]);
    });

    it('a copy into a normal list, and a drag and a Ctrl+drag', () => {
      const { client, background } = inVault();
      client.moveToList(['w'], MAIN, true);
      expect(client.confirmAcross).toMatchObject({ leaving: ['Vault'], copy: true });
      client.confirmAcross!.run();
      expect(background.sent.at(-1)).toEqual({
        type: 'move-to-list',
        nodeIds: ['w'],
        listId: MAIN,
        copy: true,
        leave: true,
      });
      client.confirmAcross = undefined;
      client.moveMany(['a'], 'mt', 'after');
      expect(client.confirmAcross).toMatchObject({ leaving: ['Vault'], copy: false });
      client.copyMany(['a'], 'mt', 'after');
      expect(client.confirmAcross).toMatchObject({ leaving: ['Vault'], copy: true });
      client.confirmAcross!.run();
      expect(JSON.stringify(background.sent.at(-1))).toContain('"leave":true');
    });

    it('merging a window of a private list into one of a normal list', () => {
      const { client, background } = inVault();
      client.mergeWindows(['m', 'w']);
      expect(client.confirmAcross).toMatchObject({ leaving: ['Vault'] });
      client.confirmAcross!.run();
      // A batch even of one move: the background names it by the window merged into.
      expect(background.sent.at(-1)).toEqual({
        type: 'batch',
        label: t.tree.undoMergeWindows,
        messages: [{ type: 'move', nodeId: 'w', targetId: 'm', position: 'inside', leave: true }],
        step: 'merged',
        about: ['m'],
      });
    });

    it('no merge between private and normal windows, nor without windows', () => {
      const { client, background, tree } = inVault();
      tree.window('o', { listId: OPENS });
      background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
      client.mergeWindows(['m', 'o']);
      client.mergeWindows(['a', 'mt']);
      expect(client.confirmAcross).toBeUndefined();
      expect(background.sent).toEqual([]);
    });

    it('the questions switched off in the settings are followed, also in the quick list', async () => {
      vi.useRealTimers();
      const { privateLeaveNoAskSetting, privateMoveNoAskSetting } = await import('@/lib/settings');
      await privateLeaveNoAskSetting.setValue(true);
      await privateMoveNoAskSetting.setValue(true);
      const { client, background } = inVault();
      client.watchLists();
      await vi.waitFor(() => {
        client.lists = lists;
        client.confirmAcross = undefined;
        client.moveToList(['w'], MAIN);
        expect(client.confirmAcross).toBeUndefined();
        expect(background.sent.at(-1)).toMatchObject({ type: 'move-to-list', leave: true });
      });
    });

    it('one question when the move also goes between private and normal windows', () => {
      const { client, background, tree } = connectedView();
      tree.nodes.get('w')!.listId = OPENS;
      background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
      client.lists = lists;
      client.moveToList(['w'], MAIN);
      expect(client.confirmAcross).toMatchObject({ reload: true, leaving: ['Opens'] });
      client.confirmAcross!.run();
      expect(background.sent).toEqual([
        { type: 'move-to-list', nodeIds: ['w'], listId: MAIN, reopen: true, leave: true },
      ]);
    });

    it('out of the private windows into a list that opens privately: they are stored then', () => {
      const { client, background, tree } = connectedView();
      tree.nodes.get('w')!.listId = PRIVATE_LIST;
      background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
      client.lists = lists;
      client.moveToList(['w'], OPENS);
      expect(client.confirmAcross).toMatchObject({
        reload: false,
        leaving: [],
        leavingPrivateWindows: true,
      });
    });

    it('not within the list, and not once switched off', () => {
      const { client, background } = inVault();
      client.moveMany(['a'], 'w', 'inside');
      expect(client.confirmAcross).toBeUndefined();
      (client as unknown as { leaveNoAsk: boolean }).leaveNoAsk = true;
      client.moveToList(['w'], MAIN);
      expect(client.confirmAcross).toBeUndefined();
      expect(background.sent.at(-1)).toEqual({
        type: 'move-to-list',
        nodeIds: ['w'],
        listId: MAIN,
        leave: true,
      });
    });
  });

  it('the side panel closes itself when told to; the tree window stays', () => {
    const close = vi.fn();
    vi.stubGlobal('window', { close });
    vi.stubGlobal('location', { search: '?panel=1' });
    const panel = connectedView();
    panel.background.receive({ type: 'close-panel' });
    expect(close).toHaveBeenCalledTimes(1);
    vi.stubGlobal('location', { search: '' });
    const own = connectedView();
    own.background.receive({ type: 'close-panel' });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('the side panel shows the whole tree and starts at its window, changing nothing', async () => {
    vi.useRealTimers();
    vi.stubGlobal('location', { search: '?panel=1' });
    const scrollBy = vi.fn();
    vi.stubGlobal('window', { scrollY: 0, innerHeight: 800, scrollBy });
    const row = {
      closest: () => null,
      getBoundingClientRect: () => ({ top: 2000, bottom: 2020, height: 20 }),
    };
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (selector.includes('"a"') ? row : null),
      querySelectorAll: () => [],
    });
    vi.spyOn(browser.windows, 'getCurrent').mockResolvedValue({ id: 1 } as never);
    const { client, background, tree } = connectedView();
    expect(client.panel).toBe(true);
    tree.window('v', { chromeWindowId: 2 });
    tree.tab('b', 'v', { chromeTabId: 20, active: true });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    // To the active tab of the panel's window (w, chrome window 1), once its row is there.
    await vi.waitFor(() => expect(scrollBy).toHaveBeenCalledTimes(1));
    expect(scrollBy.mock.calls[0]![1]).toBeGreaterThan(1000);
    // Opening the panel selects nothing, unfolds nothing and leaves no jump to go back to.
    expect(client.selection.size).toBe(0);
    // Only the window it is in, so that the shortcut can close the panel.
    expect(background.sent).toEqual([{ type: 'panel-window', windowId: 1 }]);
    // Only when it opens: a snapshot again (the background woke up) does not move the list.
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    await new Promise((done) => setTimeout(done, 100));
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('a side panel whose window the browser does not tell stays where it is', async () => {
    vi.useRealTimers();
    vi.stubGlobal('location', { search: '?panel=1' });
    const scrollBy = vi.fn();
    vi.stubGlobal('window', { scrollY: 0, innerHeight: 800, scrollBy });
    vi.spyOn(browser.windows, 'getCurrent').mockRejectedValue(new Error('No window'));
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    await new Promise((done) => setTimeout(done, 50));
    expect(client.panelWindowId).toBeUndefined();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('a reveal scrolls to the row once it is shown, and gives it the focus or the keys', async () => {
    const scrollBy = vi.fn();
    vi.stubGlobal('window', { scrollY: 0, innerHeight: 800, scrollBy });
    const focus = vi.fn();
    let shown = false;
    const row = {
      closest: () => null,
      querySelector: () => ({ focus }),
      getBoundingClientRect: () => ({ top: 2000, bottom: 2020, height: shown ? 20 : 0 }),
    };
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (selector.includes('"a"') ? row : null),
      querySelectorAll: () => [],
    });
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    client.reveal('a', { keepFocus: true });
    // Not shown yet (the list draws it in the next frame): it waits.
    expect(scrollBy).not.toHaveBeenCalled();
    shown = true;
    await vi.advanceTimersByTimeAsync(50);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(client.focusId).toBe('a');
    expect(focus).not.toHaveBeenCalled();
    client.reveal('a');
    await vi.advanceTimersByTimeAsync(0);
    expect(scrollBy).toHaveBeenCalledTimes(2);
    expect(focus).toHaveBeenCalled();
  });

  it('Tab-Bat’s own window does not jump to a window when it opens', async () => {
    vi.useRealTimers();
    const getCurrent = vi.spyOn(browser.windows, 'getCurrent');
    const { client, background, tree } = connectedView();
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    expect(client.panel).toBe(false);
    expect(getCurrent).not.toHaveBeenCalled();
  });

  it('a row not in the page is brought there to take the focus', async () => {
    const focus = vi.fn();
    const row = { querySelector: () => ({ focus }), getBoundingClientRect: () => ({ top: 5 }) };
    let drawn = false;
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (drawn && selector.includes('"a"') ? row : null),
      querySelectorAll: () => [],
    });
    const materialize = vi.fn((id: string) => {
      drawn = id === 'a';
      return drawn;
    });
    const remove = addVirtualRows({ materialize, rowTop: () => undefined });
    try {
      const { client, background, tree } = connectedView();
      background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
      client.focusRow('a');
      await Promise.resolve();
      expect(materialize).toHaveBeenCalledWith('a');
      expect(focus).toHaveBeenCalled();
      // A row that is no row of the tree stays away.
      drawn = false;
      client.focusRow('nothing');
      await Promise.resolve();
      expect(materialize).toHaveBeenLastCalledWith('nothing');
    } finally {
      remove();
    }
  });

  it('the next open window is found by where its rows would be', () => {
    const { client, background, tree } = connectedView();
    tree.window('v', { chromeWindowId: 2 });
    tree.tab('b', 'v', { chromeTabId: 20, active: true });
    background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
    // Window w is above the middle of the view, v far below it: down goes to v.
    const rowTop = vi.fn((id: string) => (id === 'a' || id === 'w' ? 100 : 5000));
    // Two virtual lists (the main list and the archive): each is asked until one knows it.
    const none = addVirtualRows({ materialize: () => false, rowTop: () => undefined });
    const remove = addVirtualRows({ materialize: () => false, rowTop });
    try {
      client.jumpToOpenWindow(1);
      expect(rowTop).toHaveBeenCalledWith('a');
      expect([...client.selection]).toEqual(['b']);
    } finally {
      remove();
      none();
    }
  });

  it('with the virtual lists, a row asked for is put into the page by the list it is in', async () => {
    const focus = vi.fn();
    const row = { querySelector: () => ({ focus }), getBoundingClientRect: () => ({ top: 5 }) };
    let drawn = false;
    vi.stubGlobal('document', {
      querySelector: (selector: string) => (drawn && selector.includes('"a"') ? row : null),
      querySelectorAll: () => [],
    });
    const other = vi.fn(() => false);
    const owner = vi.fn((id: string) => (drawn = id === 'a'));
    const removeOther = addVirtualRows({ materialize: other, rowTop: () => undefined });
    const removeOwner = addVirtualRows({ materialize: owner, rowTop: () => undefined });
    try {
      const { client, background, tree } = connectedView();
      background.receive({ type: 'snapshot', nodes: [...tree.nodes.values()] });
      client.focusRow('a');
      await Promise.resolve();
      expect(other).toHaveBeenCalledWith('a');
      expect(owner).toHaveBeenCalledWith('a');
      expect(focus).toHaveBeenCalled();
      // Once removed, a list is asked no more.
      removeOwner();
      drawn = false;
      client.focusRow('a');
      await Promise.resolve();
      expect(owner).toHaveBeenCalledTimes(1);
    } finally {
      removeOther();
      removeOwner();
    }
  });
});

describe('saving the diagnostic log', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('window', { scrollY: 0, innerHeight: 800, scrollTo: () => undefined });
    vi.stubGlobal('CSS', { escape: (text: string) => text });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('offers the file under its name, as the developer menu does', () => {
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', {
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => link,
    });
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    const { client, background } = connectedView();
    const createdAt = Date.UTC(2026, 11, 2, 15, 30);
    background.receive({
      type: 'diagnostics',
      data: {
        format: 'tab-bat-diagnostics',
        createdAt,
        version: '1.1.0',
        userAgent: 'test',
        entries: [],
        tree: [],
      },
    });
    expect(link.download).toBe(diagnosticsFileName(createdAt));
    expect(link.download).toBe('tab-bat-diagnose-202612021530.json');
    expect(link.click).toHaveBeenCalled();
    expect(client.notice).toBe(t.tree.diagnosticsSaved);
  });
});
