/* global chrome -- code run in the extension pages and its worker */
// Flow 3: save and close, open again, delete, undo. Tabs come back at their old
// place, in the tree and in the browser, and so do tab groups. Each step on a window of its
// own, so that one failure does not hide the next.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  sleep,
  tempDir,
  viewGreeting,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The window in the tree as text: entries with their depth (prefix of the window taken off). */
function shape(nodes, windowNodeId, prefix) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = (n) => {
    let d = 0;
    for (let p = byId.get(n.parentId); p && p.id !== windowNodeId; p = byId.get(p.parentId)) d++;
    return d;
  };
  return descendants(nodes, windowNodeId).map((n) => {
    const label =
      n.type === 'tab'
        ? n.url.slice(`${pages.base}/${prefix}-`.length)
        : n.type === 'group'
          ? `[${n.title}/${n.color}]`
          : n.type;
    return `${'  '.repeat(depth(n))}${label}`;
  });
}

/** The window in the browser as text: tabs in order, with their group. */
async function strip(windowId, prefix) {
  if (!windowId) return [];
  return s.run(
    async (id, start) => {
      const tabs = await chrome.tabs.query({ windowId: id }).catch(() => []);
      const groups = new Map(
        (await chrome.tabGroups.query({ windowId: id }).catch(() => [])).map((g) => [g.id, g]),
      );
      return tabs.map((tab) => {
        const g = groups.get(tab.groupId);
        return `${(tab.pendingUrl || tab.url).replace(start, '')}${g ? ` [${g.title}/${g.color}]` : ''}`;
      });
    },
    windowId,
    `${pages.base}/${prefix}-`,
  );
}

/**
 * A named window: a, b (opened from a, so below it), a green group "Group" with g1 and
 * g2, c, d. Its tree and tab strip as they are now.
 */
async function makeWindow(prefix) {
  const windowId = await s.run(
    async (urls) => {
      const w = await chrome.windows.create({ url: urls[0], focused: false });
      const [first] = await chrome.tabs.query({ windowId: w.id });
      const ids = [first.id];
      for (const url of urls.slice(1)) {
        const opener = url.endsWith('-b') ? first.id : undefined;
        ids.push(
          (await chrome.tabs.create({ windowId: w.id, url, active: false, openerTabId: opener }))
            .id,
        );
        await new Promise((r) => setTimeout(r, 150));
      }
      const group = await chrome.tabs.group({
        tabIds: [ids[2], ids[3]],
        createProperties: { windowId: w.id },
      });
      await chrome.tabGroups.update(group, { title: 'Group', color: 'green' });
      return w.id;
    },
    ['a', 'b', 'g1', 'g2', 'c', 'd'].map((n) => pages.url(`${prefix}-${n}`)),
  );
  assert.deepEqual(await settled(s, 15000), []);
  const win = (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  await s.send({ type: 'rename', nodeId: win.id, name: prefix });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === prefix));
  const nodes = await s.nodes();
  const w = {
    id: win.id,
    prefix,
    tree: shape(nodes, win.id, prefix),
    strip: await strip(windowId, prefix),
    entries: new Map(descendants(nodes, win.id).map((n) => [n.id, n.type])),
    tab: (name) => nodes.find((n) => n.type === 'tab' && n.url === pages.url(`${prefix}-${name}`)),
    group: () => nodes.find((n) => n.type === 'group' && n.parentId === win.id),
    open: async () => (await s.nodes()).find((n) => n.id === win.id)?.chromeWindowId ?? null,
    treeNow: async () => shape(await s.nodes(), win.id, prefix),
    stripNow: async () => strip(await w.open(), prefix),
  };
  assert.deepEqual(w.tree, ['a', '  b', '[Group/green]', '  g1', '  g2', 'c', 'd']);
  assert.deepEqual(w.strip, ['a', 'b', 'g1 [Group/green]', 'g2 [Group/green]', 'c', 'd']);
  return w;
}

/** Tree and tab strip are as before, after the browser caught up. */
async function asBefore(w) {
  await waitFor(async () => (await w.stripNow()).join() === w.strip.join());
  assert.deepEqual(await settled(s), []);
  assert.deepEqual(
    { tree: await w.treeNow(), strip: await w.stripNow() },
    { tree: w.tree, strip: w.strip },
    'tree and tab strip as before',
  );
  assert.deepEqual(
    new Map(descendants(await s.nodes(), w.id).map((n) => [n.id, n.type])),
    w.entries,
    'the same entries',
  );
}

test('save and close, restore, delete, undo', { timeout: 180000 }, async (t) => {
  // Chrome stops a quiet background after 30 seconds; the undo steps were in its memory only.
  // First, so that the tests after it run with a background that woke up: once, the tree
  // window was open from the start and the screen the tests give the worker went with the
  // stop; headless Chrome crashed on the next window, which was missing from the tree.
  await t.test('delete a tab, the background sleeps, undo: back in its old place', async () => {
    const views = () => s.extensionPages().map((p) => p.url().slice(s.base.length));
    assert.deepEqual(views(), [], 'no tree window at the start');
    const w = await makeWindow('asleep');
    await s.send({ type: 'delete', nodeId: w.tab('c').id });
    await waitFor(async () => !(await w.stripNow()).includes('c'));
    // The view stays open: closing it would be a step of its own (a tab closed). A fixed
    // wait: no tree window may open meanwhile.
    await sleep(300);
    assert.deepEqual(views(), ['/options.html'], 'no tree window before the stop');
    assert.ok(await s.stopWorker(), 'the background is stopped');
    await s.send({ type: 'undo' });
    await asBefore(w);
    assert.deepEqual(views(), ['/options.html'], 'no tree window: it opens at a browser start');
    await makeWindow('after-waking');
  });

  await t.test(
    'save and close a window, then restore it: everything in its place, with the group',
    async () => {
      const w = await makeWindow('window');
      await s.send({ type: 'save-close', nodeId: w.id });
      assert.ok(await waitFor(async () => (await w.open()) === null), 'saved');
      assert.deepEqual(await w.treeNow(), w.tree, 'saved as before');
      await s.send({ type: 'restore', nodeId: w.id, confirmed: true });
      assert.ok(await waitFor(() => w.open()), 'open again');
      await asBefore(w);
    },
  );

  await t.test('delete a tab and undo: back in its old place', async () => {
    const w = await makeWindow('tab');
    await s.send({ type: 'delete', nodeId: w.tab('c').id });
    await waitFor(async () => !(await w.stripNow()).includes('c'));
    await s.send({ type: 'undo' });
    await asBefore(w);
  });

  await t.test('delete a tab with a child and undo: the child below it again', async () => {
    const w = await makeWindow('child');
    await s.send({ type: 'delete', nodeId: w.tab('a').id, withChildren: true });
    await waitFor(async () => !(await w.stripNow()).includes('b'));
    await s.send({ type: 'undo' });
    await asBefore(w);
  });

  // Once, the tab opened outside its group, in the tree and in the browser.
  await t.test('save and close a tab in a group, then open it: in the group again', async () => {
    const w = await makeWindow('grouptab');
    await s.send({ type: 'save-close', nodeId: w.tab('g1').id });
    await waitFor(async () => !(await w.stripNow()).some((x) => x.startsWith('g1')));
    assert.deepEqual(await w.treeNow(), w.tree, 'saved in its place in the group');
    await s.send({ type: 'restore', nodeId: w.tab('g1').id });
    await waitFor(async () => (await w.stripNow()).some((x) => x.startsWith('g1')));
    await asBefore(w);
  });

  await t.test('save and close a group, then open it', async () => {
    const w = await makeWindow('groupclosed');
    await s.send({ type: 'save-close', nodeId: w.group().id });
    await waitFor(async () => !(await w.stripNow()).some((x) => x.startsWith('g1')));
    assert.deepEqual(await w.treeNow(), w.tree, 'saved in its place');
    await s.send({ type: 'restore', nodeId: w.group().id });
    await waitFor(async () => (await w.stripNow()).some((x) => x.startsWith('g2 [')));
    await asBefore(w);
  });

  await t.test('ungroup and undo: the group is back', async () => {
    const w = await makeWindow('ungroup');
    await s.send({ type: 'delete', nodeId: w.group().id });
    await waitFor(async () => !(await w.stripNow()).some((x) => x.startsWith('g1 [')));
    await s.send({ type: 'undo' });
    await asBefore(w);
  });

  // Once, undo brought the tabs back but not the group.
  await t.test(
    'delete a group with its tabs and undo: the group with its tabs is back',
    async () => {
      const w = await makeWindow('groupgone');
      await s.send({ type: 'delete', nodeId: w.group().id, withChildren: true });
      await waitFor(async () => !(await w.stripNow()).some((x) => x.startsWith('g1')));
      await s.send({ type: 'undo' });
      await waitFor(async () => (await w.stripNow()).some((x) => x.startsWith('g1')));
      await asBefore(w);
    },
  );

  await t.test('links dropped on an open window open there; undo closes them', async () => {
    const w = await makeWindow('drop');
    const links = ['x', 'y'].map((n) => pages.url(`drop-${n}`));
    await s.send({
      type: 'paste',
      items: links.map((url) => ({ kind: 'tab', url, text: url, children: [] })),
      rowId: w.tab('c').id,
      position: 'before',
      open: true,
    });
    assert.ok(
      await waitFor(
        async () => (await w.stripNow()).join() === 'a,b,g1 [Group/green],g2 [Group/green],x,y,c,d',
      ),
      `opened before c: ${(await w.stripNow()).join()}`,
    );
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.treeNow(), [
      'a',
      '  b',
      '[Group/green]',
      '  g1',
      '  g2',
      'x',
      'y',
      'c',
      'd',
    ]);
    await s.send({ type: 'undo' });
    await asBefore(w);
  });

  await t.test('delete a whole window and undo: in its old place, open again', async () => {
    const w = await makeWindow('whole');
    const place = (await s.nodes()).find((n) => n.type === 'root').children.indexOf(w.id);
    const was = await w.open();
    await s.send({ type: 'delete', nodeId: w.id });
    await waitFor(async () => !(await s.nodes()).some((n) => n.id === w.id));
    assert.ok(!(await s.windows()).some((x) => x.id === was), 'closed in the browser');
    await s.send({ type: 'undo' });
    assert.ok(await waitFor(() => w.open()), 'open again');
    await asBefore(w);
    assert.equal(
      (await s.nodes()).find((n) => n.type === 'root').children.indexOf(w.id),
      place,
      'in its old place',
    );
  });

  /** The browser's ids of the window's tabs, by name, and what a page of it remembers. */
  const tabIds = async (w) =>
    new Map(
      descendants(await s.nodes(), w.id)
        .filter((n) => n.type === 'tab')
        .map((n) => [n.url.slice(`${pages.base}/${w.prefix}-`.length), n.chromeTabId]),
    );

  await t.test('reorder open tabs, undo, redo: the same tabs, moved, not loaded', async () => {
    const w = await makeWindow('order');
    const ids = await tabIds(w);
    await s.send({
      type: 'move',
      nodeId: w.tab('d').id,
      targetId: w.tab('a').id,
      position: 'before',
    });
    const moved = ['d', 'a', 'b', 'g1 [Group/green]', 'g2 [Group/green]', 'c'].join();
    assert.ok(await waitFor(async () => (await w.stripNow()).join() === moved));
    await s.send({ type: 'undo' });
    await asBefore(w);
    assert.deepEqual(await tabIds(w), ids, 'the same tabs of the browser');
    await s.send({ type: 'redo' });
    assert.ok(await waitFor(async () => (await w.stripNow()).join() === moved), 'again');
    await s.send({ type: 'undo' });
    await asBefore(w);

    // The group as a whole behind the others, then a nested tab out of its place.
    await s.send({
      type: 'move',
      nodeId: w.group().id,
      targetId: w.tab('d').id,
      position: 'after',
    });
    assert.ok(await waitFor(async () => (await w.stripNow()).at(-1) === 'g2 [Group/green]'));
    await s.send({
      type: 'move',
      nodeId: w.tab('b').id,
      targetId: w.tab('d').id,
      position: 'after',
    });
    assert.ok(await waitFor(async () => (await w.stripNow()).slice(0, 4).join() === 'a,c,d,b'));
    // Both at once, by the id of the second as the history knows it.
    const history = (await viewGreeting(s)).findLast((m) => m.type === 'undo-state');
    await s.send({ type: 'undo', through: history.undo[1].id });
    await asBefore(w);
    assert.deepEqual(await tabIds(w), ids);
  });

  await t.test('a pinned tab stays left: dropped behind the others, no step', async () => {
    const w = await makeWindow('pin');
    const ids = await tabIds(w);
    await s.run((id) => chrome.tabs.update(id, { pinned: true }), ids.get('c'));
    assert.deepEqual(await settled(s), []);
    const before = { tree: await w.treeNow(), strip: await w.stripNow() };
    const steps = async () =>
      (await viewGreeting(s)).findLast((m) => m.type === 'undo-state').undo.length;
    const had = await steps();
    await s.send({
      type: 'move',
      nodeId: w.tab('c').id,
      targetId: w.tab('d').id,
      position: 'after',
    });
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.stripNow(), before.strip);
    assert.equal(await steps(), had, `no step; the tree: ${(await w.treeNow()).join()}`);
  });

  await t.test(
    'merge an open window into another, undo: back open, pin and group too',
    async () => {
      const w = await makeWindow('merge');
      const target = await makeWindow('into');
      const ids = await tabIds(w);
      const targetIds = await tabIds(target);
      await s.run((id) => chrome.tabs.update(id, { pinned: true }), ids.get('a'));
      assert.deepEqual(await settled(s), []);
      w.tree = await w.treeNow();
      w.strip = await w.stripNow();
      const pinned = () => s.run((id) => chrome.tabs.get(id).then((x) => x.pinned), ids.get('a'));
      assert.equal(await pinned(), true);

      for (const again of [false, true]) {
        await s.send(
          again
            ? { type: 'redo' }
            : { type: 'move', nodeId: w.id, targetId: target.id, position: 'inside' },
        );
        assert.ok(
          await waitFor(async () => !(await s.nodes()).some((n) => n.id === w.id)),
          'nothing of the merged window is left',
        );
        const now = await s.nodes();
        const inside = new Set(descendants(now, target.id).map((n) => n.id));
        assert.deepEqual(
          [...w.entries].filter(([id]) => !inside.has(id)).map(([, type]) => type),
          [],
          `every entry came along: ${(await target.treeNow()).join()} | ${(await target.stripNow()).join()}`,
        );
        assert.deepEqual(await settled(s), []);

        await s.send({ type: 'undo' });
        assert.ok(await waitFor(() => w.open()), 'its window is open again');
        await asBefore(w);
        assert.equal((await s.nodes()).find((n) => n.id === w.id).name, 'merge');
        assert.deepEqual(await tabIds(w), ids, 'the same tabs, not loaded again');
        assert.equal(await pinned(), true, 'pinned as before');
        await asBefore(target);
        assert.deepEqual(await tabIds(target), targetIds);
      }
    },
  );

  await t.test(
    'undone at once, before the emptied window is reported closed: one window, the same tabs',
    async () => {
      const w = await makeWindow('quick');
      const target = await makeWindow('quickly');
      const ids = await tabIds(w);
      const named = async (name) => (await s.nodes()).filter((n) => n.name === name).length;
      const windowCount = async () => (await s.nodes()).filter((n) => n.type === 'window').length;
      const had = await windowCount();
      const merge = { type: 'move', nodeId: w.id, targetId: target.id, position: 'inside' };
      for (const first of [merge, { type: 'redo' }]) {
        // Undo waits in the queue right behind the move.
        await Promise.all([s.send(first), s.send({ type: 'undo' })]);
        await asBefore(w);
        await asBefore(target);
        assert.deepEqual(await tabIds(w), ids, 'the same tabs, not loaded again');
        assert.deepEqual([await named('quick'), await windowCount()], [1, had], 'no second one');
      }

      // The same for the last tab moved out of a window.
      const url = pages.url('quick-last');
      const id = await s.run(
        (u) => chrome.windows.create({ url: u, focused: false }).then((x) => x.id),
        url,
      );
      assert.deepEqual(await settled(s), []);
      const all = await s.nodes();
      const last = all.find((n) => n.type === 'window' && n.chromeWindowId === id);
      const tab = all.find((n) => n.parentId === last.id);
      await Promise.all([
        s.send({ type: 'move', nodeId: tab.id, targetId: target.id, position: 'inside' }),
        s.send({ type: 'undo' }),
      ]);
      const back = await waitFor(async () => {
        const now = await s.nodes();
        const window = now.find((n) => n.id === last.id);
        const open = window?.chromeWindowId ? now.find((n) => n.id === tab.id) : undefined;
        return open?.parentId === last.id && open.chromeTabId === tab.chromeTabId;
      });
      assert.ok(back, 'open again in its window, not loaded again');
      assert.deepEqual(await settled(s), []);
      assert.equal(await windowCount(), had + 1);
      await asBefore(target);
    },
  );

  await t.test('three steps undone at once through the history, redone one by one', async () => {
    // The tree view first: a tab it opens or closes later would be a step of its own.
    // In a window of its own, so that the tree has no tab of it (as Tab-Bat's own window).
    const url = `${s.base}/tree.html`;
    await s.run((u) => chrome.windows.create({ url: u, focused: false }), url);
    const target = await s.browser.waitForTarget((x) => x.url().startsWith(url));
    const tree = await target.page();
    tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
    await tree.waitForSelector('.tree .row');
    const w = await makeWindow('history');
    for (const name of ['c', 'd', 'g1']) {
      await s.send({ type: 'delete', nodeId: w.tab(name).id });
      await waitFor(async () => !(await w.stripNow()).some((x) => x.startsWith(name)));
    }
    assert.deepEqual(await w.treeNow(), ['a', '  b', '[Group/green]', '  g2']);
    // Opened with a click, then the keys: the step Undo takes next (right above "Now") has the
    // focus, two up to the oldest of the three, Enter.
    await tree.waitForSelector('.history-button:not([disabled])');
    await tree.click('.history-button');
    await tree.waitForSelector('[role="menu"] [role="menuitem"]');
    await waitFor(() =>
      tree.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem'),
    );
    assert.equal(
      await tree.evaluate(() => document.activeElement?.querySelector('.label')?.textContent),
      await tree.$eval(
        '.steps [role="menuitem"]:not(.redo):last-of-type .label',
        (e) => e.textContent,
      ),
    );
    await tree.keyboard.press('ArrowUp');
    await tree.keyboard.press('ArrowUp');
    await tree.keyboard.press('Enter');
    await asBefore(w);
    // Each went onto the redo side as a step of its own: three below the line.
    await tree.waitForSelector('.history-button:not([disabled])');
    await tree.click('.history-button');
    await tree.waitForSelector('[role="menu"] [role="menuitem"]');
    assert.equal(await tree.$$eval('[role="menuitem"].redo', (items) => items.length), 3);
    await tree.keyboard.press('Escape');
    // Redo takes the one undone last again, the oldest of the three: c goes, alone.
    await s.send({ type: 'redo' });
    await waitFor(async () => !(await w.stripNow()).includes('c'));
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.treeNow(), ['a', '  b', '[Group/green]', '  g1', '  g2', 'd']);
  });

  await t.test('"Clear history" by the keys: asks on Cancel, then nothing is left', async () => {
    const [target] = s.extensionPages().filter((x) => x.url().startsWith(`${s.base}/tree.html`));
    const tree = await target.page();
    await tree.bringToFront();
    const openHistory = async () => {
      await tree.waitForSelector('.history-button:not([disabled])');
      await tree.focus('.history-button');
      await tree.keyboard.press('Enter');
      await waitFor(() =>
        tree.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem'),
      );
      await tree.keyboard.press('End');
      await tree.keyboard.press('Enter');
      await tree.waitForSelector('dialog[aria-labelledby="ask-title"][open]');
      // "Cancel" has the focus: Enter alone clears nothing.
      await waitFor(() =>
        tree.evaluate(() => document.activeElement?.matches('dialog .actions .btn:first-child')),
      );
    };
    await openHistory();
    await tree.keyboard.press('Enter');
    await tree.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.ok(await tree.$('.history-button:not([disabled])'), 'the history is still there');
    assert.ok(
      await tree.evaluate(() => document.activeElement?.matches('.history-button')),
      'the focus is back on its button',
    );
    await openHistory();
    await tree.keyboard.press('Tab');
    await tree.keyboard.press('Enter');
    await tree.waitForSelector('.history-button[disabled]');
    assert.ok(
      await waitFor(() => tree.evaluate(() => document.activeElement?.closest('.tree') !== null)),
      'the focus goes on in the tree',
    );
    const state = (await viewGreeting(s)).findLast((m) => m.type === 'undo-state');
    assert.deepEqual([state?.undo ?? [], state?.redo ?? []], [[], []]);
  });

  await t.test(
    'the history names the entries; at 320 px a long name is cut, what the step did stays',
    async () => {
      const url = `${s.base}/tree.html`;
      for (const language of ['en', 'de']) {
        // The background writes a step's label in the language of the moment.
        await s.setStorage({ language });
        await s.run((u) => chrome.windows.create({ url: u, focused: false }), url);
        const target = await s.browser.waitForTarget(
          (x) => x.url().startsWith(url) && !x.url().includes('#'),
        );
        const tree = await target.page();
        tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
        await tree.setViewport({ width: 320, height: 600 });
        await tree.waitForSelector('.tree .row');
        const prefix = `names-${language}`;
        const w = await makeWindow(prefix);
        // A copy of a tab, and a window renamed to a name far wider than the view.
        await s.send({
          type: 'copy',
          nodeId: w.tab('c').id,
          targetId: w.tab('d').id,
          position: 'after',
        });
        await waitFor(async () => (await w.treeNow()).at(-1) === 'c');
        const long = `Holidays ${language} ${'and more plans '.repeat(20)}`.trim();
        await s.send({ type: 'rename', nodeId: w.id, name: long });
        await waitFor(async () => (await s.nodes()).some((n) => n.name === long));
        await tree.waitForSelector('.history-button:not([disabled])');
        await tree.click('.history-button');
        await tree.waitForSelector('[role="menu"] [role="menuitem"]');
        const rows = await tree.$$eval('.steps [role="menuitem"]:not(.redo)', (items) =>
          items.map((item) => {
            const label = item.querySelector('.label');
            const box = item.getBoundingClientRect();
            const shown = label.getBoundingClientRect();
            // What the step did: the text before the first name's quote.
            const text = label.firstChild;
            const quote = label.textContent.search(/[“„]/);
            let verbRight = 0;
            if (text && quote > 0) {
              const range = document.createRange();
              range.setStart(text, 0);
              range.setEnd(text, quote);
              verbRight = range.getBoundingClientRect().right;
            }
            return {
              text: label.textContent,
              cut: label.scrollWidth > label.clientWidth,
              oneLine: shown.height < 2 * parseFloat(getComputedStyle(label).lineHeight || '20'),
              verbShown: verbRight <= shown.right + 0.5,
              left: box.left,
              right: box.right,
              tooltip: item.title,
            };
          }),
        );
        const texts = rows.map((row) => row.text);
        const [open, close] = language === 'en' ? ['“', '”'] : ['„', '“'];
        const named = (name) => rows.filter((row) => row.text.includes(`${open}${name}${close}`));
        // Action, colon, name.
        const copied = named(`${prefix}-c`);
        assert.equal(copied.length, 1, `the copy named (${language}): ${texts.join(' | ')}`);
        assert.match(copied[0].text, language === 'en' ? /^Copied: “/ : /^Kopiert: „/);
        const renamed = rows.find((row) => row.text.includes(`${open}Holidays ${language}`));
        assert.ok(renamed, `the long rename (${language}): ${texts.join(' | ')}`);
        assert.match(renamed.text, language === 'en' ? /^Renamed: “/ : /^Umbenannt: „/);
        assert.ok(renamed.text.includes('…'), 'the name in the label is cut');
        assert.ok(renamed.cut, 'the history cuts the label further, with an ellipsis');
        assert.ok(renamed.tooltip.includes(renamed.text), 'the tooltip has the whole label');
        assert.ok(!/: [^\n]*: [“„]/.test(renamed.tooltip.split('\n')[0]), 'no double colon');
        const width = await tree.evaluate(() => window.innerWidth);
        for (const row of rows) {
          assert.ok(row.oneLine, `one line: ${row.text}`);
          assert.ok(row.verbShown, `what the step did stays in view (${language}): ${row.text}`);
          assert.ok(row.left >= 0 && row.right <= width, `in the view at 320 px: ${row.text}`);
        }
        const sideways = await tree.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        assert.ok(sideways <= 0, `the view scrolls ${sideways} px sideways`);
        await tree.keyboard.press('Escape');
        await tree.close();
      }
      await s.setStorage({ language: 'en' });
    },
  );

  assert.deepEqual(s.errors, []);
});
