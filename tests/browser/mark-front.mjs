/* global chrome -- code run in the extension's worker */
// Labs "Tab by tab: the reading mark follows the active tab", as the tests for Chrome and
// Firefox share it: the example of the experiment in a real browser, in an unnamed window. a
// opens on its own and takes the mark once in front; b, c, d wait in the queue; E and F open
// from a in the background. F in front takes the mark after a moment; E brought to the front
// and the window closed at once leaves the mark on E, and a and F stay saved in the window.
// E opened again and done: b opens.
import assert from 'node:assert/strict';
import { backupOf, descendants, waitFor } from './lib.mjs';

/**
 * Runs the example in the browser of `s`. `url(name)`: a page of the test's page server;
 * `tag`: what makes the window's pages unique in this browser. The window has no name and is
 * not set to "one by one only", so that nothing but the experiment keeps its open tabs when it
 * closes.
 */
export async function markFollowsFront(s, url, tag) {
  const page = (id) => url(`front-${id}-${tag}`);
  await s.setStorage({ labs: { markFollowsFront: true } });
  try {
    await s.send({
      type: 'import',
      target: 'keep',
      data: backupOf([
        {
          id: 'w',
          nextOnClose: 'order',
          tabs: ['a', 'b', 'c', 'd'].map((id) => ({ id, url: page(id) })),
        },
      ]),
    });
    const windowId = await waitFor(
      async () => (await s.nodes()).find((n) => n.url === page('a'))?.parentId,
    );
    assert.ok(windowId, 'imported');
    const tabs = async () => descendants(await s.nodes(), windowId).filter((n) => n.type === 'tab');
    const byUrl = async (id) => (await tabs()).find((n) => n.url === page(id));
    const marked = async () =>
      (await tabs())
        .filter((n) => n.readingMark === true)
        .map((n) => n.url.split('/').pop().split('-')[1]);

    // a opens on its own (the window opens with it) and, in front, carries the mark. (Opening
    // the whole window would open all its tabs: it is not set to "one by one only".)
    await s.send({ type: 'restore', nodeId: (await byUrl('a')).id });
    assert.ok(
      await waitFor(async () => (await byUrl('a'))?.chromeTabId != null, { timeout: 15000 }),
      'a opened',
    );
    assert.ok(await waitFor(async () => (await marked()).join() === 'a'), 'a carries the mark');
    const ids = Object.fromEntries(
      await Promise.all(['b', 'c', 'd'].map(async (id) => [id, (await byUrl(id)).id])),
    );
    await s.send({ type: 'queue', nodeIds: [ids.b, ids.c, ids.d], move: 'end' });
    assert.ok(
      await waitFor(async () => (await byUrl('d'))?.queueOrder !== undefined),
      'b, c, d wait',
    );

    // E and F open from a in the background: the mark stays on a.
    const a = await byUrl('a');
    const browserWindow = (await s.nodes()).find((n) => n.id === windowId).chromeWindowId;
    const opened = {};
    for (const id of ['E', 'F']) {
      opened[id] = await s.run(
        (windowId, url, openerTabId) =>
          chrome.tabs.create({ windowId, url, active: false, openerTabId }).then((tab) => tab.id),
        browserWindow,
        page(id),
        a.chromeTabId,
      );
    }
    assert.ok(await waitFor(async () => (await byUrl('F'))?.chromeTabId === opened.F));
    await new Promise((resolve) => setTimeout(resolve, 2000));
    assert.equal((await marked()).join(), 'a', 'tabs opened in the background leave the mark');

    // F in front: it takes the mark after a moment.
    await s.run((id) => chrome.tabs.update(id, { active: true }), opened.F);
    assert.ok(await waitFor(async () => (await marked()).join() === 'F'), 'F carries the mark');

    // E in front and the window closed at once: the mark is on E all the same.
    await s.run(
      (tabId, windowId) =>
        chrome.tabs.update(tabId, { active: true }).then(() => chrome.windows.remove(windowId)),
      opened.E,
      browserWindow,
    );
    assert.ok(
      await waitFor(
        async () => (await s.nodes()).find((n) => n.id === windowId)?.chromeWindowId === null,
        { timeout: 15000 },
      ),
      'the window closed',
    );
    assert.equal((await marked()).join(), 'E', 'E keeps the mark');
    // Everything stays saved in the window, A and F outside the queue.
    for (const id of ['a', 'F']) {
      const tab = await byUrl(id);
      assert.equal(tab?.chromeTabId, null, `${id} stays saved in the window`);
      assert.equal(tab.queueOrder, undefined, `${id} does not wait`);
    }
    assert.equal((await s.nodes()).find((n) => n.id === windowId).archivedAt, undefined);
    for (const id of ['b', 'c', 'd']) {
      assert.notEqual((await byUrl(id)).queueOrder, undefined, `${id} still waits`);
    }

    // E opens first (`nextTab`, in the unit tests); opened on its own, then done: the queue
    // goes on with b.
    await s.send({ type: 'restore', nodeId: (await byUrl('E')).id });
    const e = await waitFor(async () => (await byUrl('E'))?.chromeTabId, { timeout: 15000 });
    assert.ok(e, 'E opened');
    assert.equal((await byUrl('b')).chromeTabId, null, 'b waits');
    await s.run((id) => chrome.tabs.remove(id), e);
    assert.ok(
      await waitFor(async () => (await byUrl('b'))?.chromeTabId != null, { timeout: 20000 }),
      'E done: b opened',
    );
    assert.ok(await waitFor(async () => (await marked()).join() === 'b'), 'b carries the mark');
    // Gone again, so that the tests after it find the tree as before.
    await s.send({ type: 'delete', nodeId: windowId });
    assert.ok(
      await waitFor(async () => !(await s.nodes()).some((n) => n.id === windowId)),
      'the window is deleted',
    );
  } finally {
    await s.setStorage({ labs: {} });
  }
}
