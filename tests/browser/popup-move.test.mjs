/* global chrome -- code run in the extension pages and its worker */
// "Move to ›" in the popup as the background does it (`tab-to-target`), and "Move ›" to a target
// in the tree (`move-to-target`): the tab itself moves into the target window, the way a drop
// there does, and undo brings it back; a tab from a private window moves only after the yes in
// the popup. The request goes from an extension page as the popup sends it, where only what the
// background does is looked at; the popup itself is in popup.test.mjs, and here for a question.
// The tab moved from the popup is followed: active in its new window, which gets the focus.
// covers: src/lib/background/link-menu.ts, src/lib/tree/link-targets.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extensionCopy,
  launch,
  openPopup,
  pageServer,
  pastGrace,
  pickInPopup,
  popupGone,
  removeTempDirs,
  settled,
  tempDir,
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

/** "Move to ›" a target for a tab, as the popup asks for it. */
const moveTo = (targetId, tabId) =>
  s.send({ type: 'tab-to-target', token: `move-${tabId}-${targetId}`, tabId, targetId });

const tabsOf = (windowId) =>
  s.run(
    (id) => chrome.tabs.query({ windowId: id }).then((tabs) => tabs.map((x) => x.id)),
    windowId,
  );
/** Whether a tab is the active one of a window, which has the focus unless `focus` is false. */
const inFront = (tabId, windowId, { focus = true } = {}) =>
  waitFor(
    () =>
      s.run(
        async (tab, id, focused) => {
          const window = await chrome.windows.get(id, { populate: true });
          const active = window.tabs.some((x) => x.id === tab && x.active);
          return active && (!focused || window.focused);
        },
        tabId,
        windowId,
        focus,
      ),
    { soft: true },
  );
const nodeOfTab = async (tabId) =>
  (await s.nodes()).find((n) => n.type === 'tab' && n.chromeTabId === tabId);
/** The labels of the undo and redo steps, as the session's memory keeps them. */
const undoSteps = async () => {
  const { undoSteps: steps } = await s.run(() => chrome.storage.session.get('undoSteps'));
  return {
    undo: (steps?.undo ?? []).map((step) => step.label),
    redo: (steps?.redo ?? []).map((step) => step.label),
  };
};
const windowNode = async (windowId) =>
  (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);

test('move the current tab to', { timeout: 180000 }, async (t) => {
  const officeId = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url('office'),
  );
  const readingId = await s.run(
    (urls) => chrome.windows.create({ url: urls, focused: false }).then((w) => w.id),
    [pages.url('reading'), pages.url('more')],
  );
  assert.deepEqual(await settled(s, 15000), []);
  const office = await windowNode(officeId);
  await s.send({ type: 'rename', nodeId: office.id, name: 'Office' });
  // The second tab of Reading, which has no tabs below it; its window keeps the first.
  const [, first] = await tabsOf(readingId);

  await t.test(
    'the tab itself moves to the end of the window; undo moves it back open',
    async () => {
      // A page with a history: undo must not load it anew, which would lose it.
      const page = await waitFor(async () =>
        (await s.browser.pages()).find((p) => p.url() === pages.url('more')),
      );
      await page.goto(pages.url('more-next'));
      const before = await waitFor(async () => {
        const node = await nodeOfTab(first);
        return node?.url === pages.url('more-next') ? node : undefined;
      });
      await s.run((id) => chrome.tabs.update(id, { active: true }), first);
      await waitFor(async () => (await nodeOfTab(first))?.active);
      await moveTo(office.id, first);
      assert.ok(
        await waitFor(async () => (await tabsOf(officeId)).includes(first)),
        'in Office in the browser',
      );
      const moved = await waitFor(async () => {
        const node = await nodeOfTab(first);
        return node?.parentId === office.id ? node : undefined;
      });
      assert.equal(moved.id, before.id, 'the same entry, not a copy');
      const strip = await tabsOf(officeId);
      assert.equal(strip.at(-1), first, 'at the end');
      assert.ok(await inFront(first, officeId), 'followed: its window, with the tab');
      assert.equal((await tabsOf(readingId)).includes(first), false, 'gone where it was');

      await s.send({ type: 'undo' });
      const back = await waitFor(async () => {
        const node = (await s.nodes()).find((n) => n.id === before.id);
        return node?.chromeTabId && node.parentId !== office.id ? node : undefined;
      });
      assert.ok(back, 'back out of Office, open');
      assert.equal(back.chromeTabId, first, 'the same tab, moved back, not opened anew');
      assert.ok((await tabsOf(readingId)).includes(first), 'in its window again');
      assert.equal((await tabsOf(officeId)).includes(first), false);
      assert.ok(await inFront(first, readingId, { focus: false }), 'active there again');
      // Its history is still there: the same page in the browser, and back goes where it was.
      assert.equal(page.url(), pages.url('more-next'));
      assert.equal(await page.evaluate(() => history.length), 2);
      await page.goBack();
      assert.equal(page.url(), pages.url('more'));
    },
  );

  await t.test("a window's only tab: the emptied window is no step of its own", async () => {
    const aloneId = await s.run(
      (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
      pages.url('alone'),
    );
    const [alone] = await tabsOf(aloneId);
    // With its title: the step is named after it, as the tree has it when the move runs.
    const node = await waitFor(async () => {
      const now = await nodeOfTab(alone);
      return now?.title === 'alone' ? now : undefined;
    });
    const windowId = node.parentId;
    await moveTo(office.id, alone);
    assert.ok(await waitFor(async () => (await tabsOf(officeId)).includes(alone)), 'moved');
    assert.ok(
      await waitFor(
        async () => !(await s.run(() => chrome.windows.getAll())).some((w) => w.id === aloneId),
      ),
      'the browser closed the emptied window',
    );
    // Past the grace after which a closed window becomes a step "Window closed": the steps
    // kept for undo are as they were right after the move (a late step would show there).
    const lastUndoIsAlone = async () => {
      const steps = await undoSteps();
      return steps.redo.length === 0 && /[„“"]alone[“”"]/.test(steps.undo.at(-1) ?? '')
        ? steps
        : undefined;
    };
    const afterMove = await waitFor(lastUndoIsAlone);
    assert.ok(afterMove, 'the move is the last step');
    await pastGrace();
    assert.deepEqual(await undoSteps(), afterMove, 'no step "Window closed" came');
    await s.send({ type: 'undo' });
    const back = await waitFor(async () => {
      const now = (await s.nodes()).find((n) => n.id === node.id);
      return now?.parentId === windowId && now.chromeTabId === alone ? now : undefined;
    });
    assert.ok(back, 'one undo: the tab is back in its window, the same tab');
    const window = (await s.nodes()).find((n) => n.id === windowId);
    assert.notEqual(window.chromeWindowId, null, 'its window open again');
    assert.deepEqual(await tabsOf(window.chromeWindowId), [alone]);

    // Redo empties it again, with no step of its own either: the next undo is the move.
    await s.send({ type: 'redo' });
    assert.ok(await waitFor(async () => (await tabsOf(officeId)).includes(alone)), 'redone');
    assert.ok(
      await waitFor(
        async () =>
          !(await s.run(() => chrome.windows.getAll())).some((w) => w.id === window.chromeWindowId),
      ),
      'the browser closed it again',
    );
    const afterRedo = await waitFor(lastUndoIsAlone);
    assert.ok(afterRedo, 'the redone move is the last step');
    await pastGrace();
    assert.deepEqual(await undoSteps(), afterRedo, 'no step "Window closed" after the redo');
    await s.send({ type: 'undo' });
    assert.ok(
      await waitFor(async () => {
        const now = (await s.nodes()).find((n) => n.id === node.id);
        return now?.parentId === windowId && now.chromeTabId === alone;
      }),
      'undone again: back in its window',
    );
  });

  await t.test('into a closed window: it opens with the tab, or keeps it saved', async () => {
    const savedId = await s.run(
      (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
      pages.url('kept'),
    );
    const saved = await waitFor(() => windowNode(savedId));
    await s.send({ type: 'rename', nodeId: saved.id, name: 'Kept' });
    await s.run((id) => chrome.windows.remove(id), savedId);
    assert.ok(
      await waitFor(async () => {
        const now = (await s.nodes()).find((n) => n.id === saved.id);
        return now?.chromeWindowId === null && now.closingSince === undefined;
      }),
      'Kept is closed and saved',
    );
    const sourceId = await s.run(
      (urls) => chrome.windows.create({ url: urls, focused: false }).then((w) => w.id),
      [pages.url('source-1'), pages.url('source-2'), pages.url('source-3')],
    );
    assert.deepEqual(await settled(s, 15000), []);
    const [one, two] = await tabsOf(sourceId);
    // As set by default: the window opens with just this tab, still the same tab.
    const first = await waitFor(() => nodeOfTab(one));
    await moveTo(saved.id, one);
    const opened = await waitFor(async () => {
      const now = (await s.nodes()).find((n) => n.id === saved.id);
      return now?.chromeWindowId ? now : undefined;
    });
    assert.ok(opened, 'Kept opened');
    assert.ok((await tabsOf(opened.chromeWindowId)).includes(one), 'with the tab, the same one');
    assert.equal((await s.nodes()).find((n) => n.id === first.id)?.parentId, saved.id);
    assert.ok(await inFront(one, opened.chromeWindowId), 'followed into the window opened');
    await s.run((id) => chrome.windows.remove(id), opened.chromeWindowId);
    assert.ok(
      await waitFor(
        async () => (await s.nodes()).find((n) => n.id === saved.id)?.chromeWindowId === null,
      ),
      'Kept closed again',
    );

    // "Close the moved tabs": saved there first, then closed here.
    await s.setStorage({ moveIntoSaved: 'close' });
    const second = await waitFor(() => nodeOfTab(two));
    await s.run((id) => chrome.windows.update(id, { focused: true }), officeId);
    const focused = () =>
      s.run(() =>
        chrome.windows.getAll().then((all) => all.flatMap((w) => (w.focused ? [w.id] : []))),
      );
    await waitFor(async () => (await focused()).includes(officeId));
    const inFrontBefore = await focused();
    await moveTo(saved.id, two);
    const kept = await waitFor(async () => {
      const now = (await s.nodes()).find((n) => n.id === second.id);
      return now?.parentId === saved.id && now.chromeTabId === null ? now : undefined;
    });
    assert.ok(kept, 'saved in Kept');
    assert.equal(kept.url, second.url);
    assert.ok(
      await waitFor(async () => !(await tabsOf(sourceId)).includes(two)),
      'closed where it was',
    );
    assert.deepEqual(await focused(), inFrontBefore, 'nothing came to the front');
    await s.setStorage({ moveIntoSaved: 'open-moved' });
  });

  await t.test('"Move ›" in the tree moves a tab the same way', async () => {
    const [tabId] = await tabsOf(readingId);
    assert.equal((await tabsOf(officeId)).includes(tabId), false, 'starts in the reading window');
    const node = await nodeOfTab(tabId);
    await s.run((id) => chrome.windows.update(id, { focused: true }), readingId);
    await s.send({ type: 'move-to-target', nodeIds: [node.id], targetId: office.id });
    assert.ok(await waitFor(async () => (await tabsOf(officeId)).includes(tabId)), 'moved');
    assert.ok(
      await waitFor(
        async () => (await s.nodes()).find((n) => n.id === node.id)?.parentId === office.id,
      ),
      'in Office in the tree too',
    );
    const stripNow = await s.run((id) => chrome.tabs.get(id), tabId);
    assert.equal(stripNow.active, false, 'not followed from the tree');
  });

  await t.test(
    '"Move ›" → "Find a target …" in the tree: the window picked gets the tab',
    async () => {
      await s.setStorage({ language: 'en' });
      const pickId = await s.run(
        (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
        pages.url('picked-page'),
      );
      const [tabId] = await tabsOf(pickId);
      const node = await waitFor(async () => {
        const now = await nodeOfTab(tabId);
        return now?.title === 'picked-page' ? now : undefined;
      });
      const tree = await s.browser.newPage();
      tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
      await tree.goto(`${s.base}/tree.html`);
      const row = await tree.waitForSelector(`.row[data-id="${node.id}"] .main`);
      await row.click({ button: 'right' });
      /** Clicks the menu's entry with this label, once it shows. */
      const choose = async (label) => {
        await tree.waitForFunction(
          (wanted) =>
            [...document.querySelectorAll('.context-menu .label')].some(
              (entry) => entry.textContent.trim() === wanted,
            ),
          {},
          label,
        );
        await tree.evaluate((wanted) => {
          [...document.querySelectorAll('.context-menu [role="menuitem"]')]
            .find((entry) => entry.querySelector('.label')?.textContent.trim() === wanted)
            ?.click();
        }, label);
      };
      await choose('Move ›');
      await choose('Find a target …');
      const field = await tree.waitForSelector('.quick-overlay input');
      await field.type('Office');
      await tree.waitForFunction(() =>
        [...document.querySelectorAll('.quick-overlay [role="option"]')].some((option) =>
          option.textContent.includes('Office'),
        ),
      );
      await tree.keyboard.press('Enter');
      await tree.waitForSelector('.quick-overlay', { hidden: true });
      assert.ok(await waitFor(async () => (await tabsOf(officeId)).includes(tabId)), 'moved');
      assert.ok(
        await waitFor(
          async () => (await s.nodes()).find((n) => n.id === node.id)?.parentId === office.id,
        ),
        'in Office in the tree too',
      );
      assert.match((await undoSteps()).undo.at(-1) ?? '', /^Moved.*picked-page/);
      await tree.close();
    },
  );

  await t.test('a minimized window opens for the tab that is followed', async () => {
    const [from, to] = await Promise.all(
      [['mini-1', 'mini-2'], ['mini-target']].map((names) =>
        s.run(
          (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
          names.map((name) => pages.url(name)),
        ),
      ),
    );
    assert.deepEqual(await settled(s, 15000), []);
    const stateOf = () => s.run((id) => chrome.windows.get(id).then((w) => w.state), to);
    await s.run((id) => chrome.windows.update(id, { state: 'minimized' }), to);
    assert.ok(await waitFor(async () => (await stateOf()) === 'minimized'), 'minimized');
    const [tabId] = await tabsOf(from);
    await moveTo((await windowNode(to)).id, tabId);
    assert.ok(await inFront(tabId, to), 'active, its window with the focus');
    assert.ok(await waitFor(async () => (await stateOf()) !== 'minimized'), 'not minimized');
  });

  await t.test('Labs: the reading mark follows the tab to its new window', async () => {
    await s.setStorage({ labs: { markFollowsFront: true } });
    const [from, to] = await Promise.all(
      [
        ['mark-1', 'mark-2'],
        ['mark-3', 'mark-4'],
      ].map((names) =>
        s.run(
          (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
          names.map((name) => pages.url(name)),
        ),
      ),
    );
    assert.deepEqual(await settled(s, 15000), []);
    // By the browser's tabs, as a tab may hang below another one in the tree.
    const marked = async (windowId) => {
      const ids = await tabsOf(windowId);
      return (await s.nodes())
        .filter((n) => n.type === 'tab' && n.readingMark === true && ids.includes(n.chromeTabId))
        .map((n) => n.chromeTabId);
    };
    for (const id of [from, to]) {
      await s.send({ type: 'set-next-on-close', nodeId: (await windowNode(id)).id, mode: 'order' });
    }
    // The last one, which has no tabs below it that would come along.
    const [left, first] = await tabsOf(from);
    const [there] = await tabsOf(to);
    for (const [id, tab] of [
      [from, first],
      [to, there],
    ]) {
      await s.run((tabId) => chrome.tabs.update(tabId, { active: true }), tab);
      assert.ok(await waitFor(async () => (await marked(id)).join() === String(tab)), 'marked');
    }
    await moveTo((await windowNode(to)).id, first);
    assert.ok(await inFront(first, to), 'followed');
    assert.ok(await waitFor(async () => (await marked(to)).join() === String(first)), 'with it');
    assert.ok(
      await waitFor(async () => (await marked(from)).join() === String(left)),
      'its old window marks the tab in front there',
    );
    await s.setStorage({ labs: {} });
  });

  await t.test('from a private window only after the yes, as a normal tab', async () => {
    const privateId = await s.run(
      (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
      pages.url('private-page'),
    );
    const [privateTab] = await tabsOf(privateId);
    const tab = await waitFor(async () => {
      const now = await s.run((id) => chrome.tabs.get(id), privateTab);
      return now.url ? now : undefined;
    });
    // In the tree (private windows are not stored, so not read from the database here).
    assert.deepEqual(await settled(s, 15000), []);
    const popup = await openPopup(s, privateId);
    await pickInPopup(popup, 'move', 'Office');
    const yes = await popup.waitForSelector('dialog[open] .btn-primary', { timeout: 10000 });
    assert.equal(await popup.$('dialog[open] input[type="checkbox"]'), null, 'always asked');
    assert.deepEqual(await tabsOf(privateId), [privateTab], 'nothing moved before the yes');
    // The popup may close before the click is answered.
    await yes.click().catch(() => undefined);
    const opened = await waitFor(async () =>
      (await s.run(() => chrome.tabs.query({}))).find(
        (x) => x.windowId === officeId && x.url === tab.url,
      ),
    );
    assert.ok(opened, 'open in Office');
    assert.equal(opened.incognito, false, 'as a normal tab');
    assert.ok(await inFront(opened.id, officeId), 'followed, opened anew');
  });

  /** The browser's `windows.create` for a moved tab, held until `self.letGo`, or refused. */
  const createOf = (how) =>
    s.inWorker((mode) => {
      self.realCreate ??= chrome.windows.create.bind(chrome.windows);
      const held = new Promise((resolve) => (self.letGo = resolve));
      chrome.windows.create = async (data) => {
        if (data?.tabId !== undefined && mode === 'refused') throw new Error('refused');
        if (data?.tabId !== undefined && mode === 'held') await held;
        return self.realCreate(data);
      };
    }, how);

  await t.test('the popup closes before the move is done, which goes on all the same', async () => {
    const kept = (await s.nodes()).find((n) => n.name === 'Kept');
    assert.equal(kept.chromeWindowId, null, 'Kept is closed');
    const source = (name) =>
      s.run(
        (url) => chrome.windows.create({ url, focused: true }).then((w) => w.id),
        pages.url(name),
      );
    const sourceId = await source('find-1');
    const otherId = await source('find-2');
    assert.deepEqual(await settled(s, 15000), []);
    const [[one], [two]] = [await tabsOf(sourceId), await tabsOf(otherId)];
    /** Picks Kept in the popup of a window; whether the popup closed. */
    const pickKept = async (windowId) => {
      const popup = await openPopup(s, windowId);
      await pickInPopup(popup, 'move', 'Kept');
      return popupGone(s);
    };
    await createOf('held');
    assert.ok(await pickKept(sourceId), 'closed while the browser still opens the window');
    assert.ok((await tabsOf(sourceId)).includes(one), 'the tab has not moved yet');
    await s.inWorker(() => self.letGo());
    const opened = await waitFor(async () => {
      const now = (await s.nodes()).find((n) => n.id === kept.id);
      return now?.chromeWindowId ? now : undefined;
    });
    assert.ok((await tabsOf(opened.chromeWindowId)).includes(one), 'then it moved');
    await s.run((id) => chrome.windows.remove(id), opened.chromeWindowId);
    await waitFor(
      async () => (await s.nodes()).find((n) => n.id === kept.id)?.chromeWindowId === null,
    );

    // Refused after that, with no Tab-Bat window open: it opens and says so.
    await createOf('refused');
    const tree = s.browser.waitForTarget((x) => x.url().includes('/tree.html'), {
      timeout: 10000,
    });
    assert.ok(await pickKept(otherId), 'closed');
    const page = await (await tree).page();
    const said = await page.waitForSelector('.notice', { timeout: 10000 });
    assert.match(await said.evaluate((n) => n.textContent), /abgelehnt|refused/);
    assert.ok((await tabsOf(otherId)).includes(two), 'the tab stayed');
    await createOf('real');
    await s.closeTreeWindow();
  });

  assert.deepEqual(s.errors, []);
});
