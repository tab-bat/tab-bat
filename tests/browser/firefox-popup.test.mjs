/* global chrome -- code run in the extension pages */
// The popup of the toolbar button in Firefox, opened for real: "This tab" › "Move to" takes the
// tab itself to the end of the target window (undo moves it back with its history), "Add a copy
// to" adds the page there in the background, a private page only after the yes in the popup,
// a popup closed before its answer adds nothing, and the X closes the window and keeps it. Its
// page is read and clicked through `extension.getViews`, as BiDi does not reach it.
// The buttons of a window worked tab by tab open the next tab and keep this one.
// covers: src/entrypoints/quicklist/App.svelte, src/entrypoints/quicklist/ThisTab.svelte
// covers: src/entrypoints/quicklist/NextTab.svelte
// covers: src/entrypoints/quicklist/TargetPick.svelte, src/lib/background/link-menu.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageServer, removeTempDirs, sleep, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** A window with these pages, named in the tree; its browser id. */
async function namedWindow(name, urls, { incognito = false } = {}) {
  const windowId = await s.run(
    (u, i) => chrome.windows.create({ url: u, incognito: i }).then((w) => w.id),
    urls,
    incognito,
  );
  const node = await waitFor(async () => {
    const nodes = incognito ? await s.viewNodes() : await s.nodes();
    const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const tabs = nodes.filter((n) => n.type === 'tab' && n.parentId === window?.id);
    const loaded = tabs.every((n) => n.title === new URL(n.url).pathname.slice(1));
    return tabs.length === urls.length && loaded ? window : undefined;
  });
  assert.ok(node, `${name} is in the tree with its tabs`);
  await s.send({ type: 'rename', nodeId: node.id, name });
  return windowId;
}
const tabsOf = (windowId) => s.run((id) => chrome.tabs.query({ windowId: id }), windowId);
const windowOf = async (windowId) =>
  (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);
const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);

/** Clicks the element in the popup once it is there. */
async function press(selector) {
  assert.ok(
    await waitFor(() =>
      s.inPopup((v, wanted) => {
        const found = v?.document.querySelector(wanted);
        found?.click();
        return Boolean(found);
      }, selector),
    ),
    `${selector} in the popup`,
  );
}
/** "This tab" › "Move to" or "Add a copy to", then the target of this name. */
async function pick(what, name) {
  await press('.this-tab .lead');
  await press(`.this-tab .entries button:nth-of-type(${what === 'move' ? 1 : 2})`);
  assert.ok(
    await waitFor(() =>
      s.inPopup((v, wanted) => {
        const found = [...(v?.document.querySelectorAll('section [role="option"]') ?? [])].find(
          (option) => option.textContent.includes(wanted),
        );
        found?.click();
        return Boolean(found);
      }, name),
    ),
    `${name} among the targets`,
  );
}
/** Whether a tab is the active one of a window, which has the focus unless `focus` is false. */
const inFront = (tabId, windowId, { focus = true } = {}) =>
  waitFor(async () => {
    const tab = (await tabsOf(windowId)).find((x) => x.id === tabId);
    if (!tab?.active) return false;
    return !focus || (await s.run((id) => chrome.windows.get(id), windowId)).focused;
  });
const popupGone = () => waitFor(() => s.inPopup((v) => v === undefined), { soft: true });

test('Firefox: the popup', { timeout: 180000, skip }, async (t) => {
  const keepUrl = pages.url('move-keep');
  const sourceUrl = pages.url('move-source');
  const previousUrl = pages.url('move-previous');
  const targetId = await namedWindow('Move target', [pages.url('move-target')]);
  const sourceId = await namedWindow('Move source', [keepUrl, previousUrl]);
  const [target, source] = [await windowOf(targetId), await windowOf(sourceId)];
  // A page with a history: undo must move it back as it is, not load it anew.
  const history = await waitFor(async () =>
    (await s.browser.pages()).find((p) => p.url() === previousUrl),
  );
  await history.goto(sourceUrl);
  const before = await waitFor(async () => (await withUrl(sourceUrl))[0]);
  await s.run((id) => chrome.tabs.update(id, { active: true }), before.chromeTabId);

  await t.test('the search has the focus; Esc leads back a step at a time', async () => {
    await s.openPopup(sourceId);
    const inSearch = () => s.inPopup((v) => v?.document.activeElement?.type === 'search');
    if (!(await waitFor(inSearch, { soft: true }))) {
      // Failed now and then without a cause found: what has the focus instead.
      const state = await s.inPopup(
        (v) => v && [v.document.activeElement?.outerHTML.slice(0, 200), v.document.hasFocus()],
      );
      assert.fail(`the search has no focus: ${JSON.stringify(state)}`);
    }
    await press('.this-tab .lead');
    await press('.this-tab .entries button');
    const label = () => s.inPopup((v) => v.document.activeElement.getAttribute('aria-label'));
    assert.ok(await waitFor(async () => (await label()) === 'Find a target'));
    const esc = () =>
      s.inPopup((v) =>
        v.document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        ),
      );
    assert.equal(await esc(), false, 'taken: Firefox would close the popup');
    const at = () => s.inPopup((v) => v.document.activeElement.textContent.trim());
    assert.ok(await waitFor(async () => (await at()) === 'Move to ›'), 'on the entry again');
    await s.inPopup((v) => v.close());
    assert.ok(await popupGone());
  });

  await t.test('a copy opens in the background; the page stays', async () => {
    await s.openPopup(sourceId);
    await pick('copy', 'Move target');
    const copy = await waitFor(async () =>
      (await withUrl(sourceUrl)).find((n) => n.parentId === target.id && n.chromeTabId !== null),
    );
    assert.ok(copy, 'open in Move target');
    assert.equal(copy.title, 'move-source', "with the tab's title");
    assert.ok(await popupGone(), 'the popup closes');
    const strip = await tabsOf(targetId);
    assert.equal(strip.find((x) => x.id === copy.chromeTabId)?.active, false, 'in the background');
    assert.ok(
      (await tabsOf(sourceId)).some((x) => x.id === before.chromeTabId),
      'still there',
    );
  });

  await t.test('the tab itself moves to the end; undo moves it back', async () => {
    await s.openPopup(sourceId);
    await pick('move', 'Move target');
    // The copy from before is there: the popup asks about that first.
    await press('dialog[open] .btn:nth-of-type(2)');
    assert.ok(
      await waitFor(async () => (await tabsOf(targetId)).at(-1)?.id === before.chromeTabId),
      'at the end of Move target in the browser',
    );
    assert.ok(await inFront(before.chromeTabId, targetId), 'followed: its window, with the tab');
    assert.deepEqual(
      (await tabsOf(sourceId)).map((x) => x.url),
      [keepUrl],
      'gone where it was',
    );
    const now = () =>
      s.nodes().then((nodes) => nodes.find((n) => n.id === before.id) ?? assert.fail('lost'));
    assert.ok(await waitFor(async () => (await now()).parentId === target.id), 'the same entry');

    await s.send({ type: 'undo' });
    assert.ok(
      await waitFor(async () => {
        const node = await now();
        return node.parentId === source.id && node.chromeTabId === before.chromeTabId;
      }),
      'back in Move source, the same tab',
    );
    assert.deepEqual(
      (await tabsOf(sourceId)).map((x) => x.url),
      [keepUrl, sourceUrl],
      'at its place again',
    );
    assert.equal(await history.evaluate(() => window.history.length), 2, 'with its history');
    assert.ok(await inFront(before.chromeTabId, sourceId, { focus: false }), 'active there again');
  });

  await t.test('a minimized window opens for the tab that is followed', async () => {
    const miniId = await namedWindow('Move small', [pages.url('move-small')]);
    const fromId = await namedWindow('Move from', [pages.url('from-1'), pages.url('from-2')]);
    const stateOf = () => s.run((id) => chrome.windows.get(id).then((w) => w.state), miniId);
    await s.run((id) => chrome.windows.update(id, { state: 'minimized' }), miniId);
    assert.ok(await waitFor(async () => (await stateOf()) === 'minimized'), 'minimized');
    const tab = (await tabsOf(fromId)).at(-1).id;
    const targetId = (await windowOf(miniId)).id;
    await s.send({ type: 'tab-to-target', token: 'small', tabId: tab, targetId });
    assert.ok(await inFront(tab, miniId, { focus: false }), 'active in its new window');
    assert.ok(await waitFor(async () => (await stateOf()) !== 'minimized'), 'not minimized');
  });

  await t.test('"Move ›" in the tree into a closed window: it opens with the tab', async () => {
    const closedId = await namedWindow('Move closed', [pages.url('move-closed')]);
    const closed = await windowOf(closedId);
    await s.run((id) => chrome.windows.remove(id), closedId);
    const saved = () => s.nodes().then((nodes) => nodes.find((n) => n.id === closed.id));
    assert.ok(
      await waitFor(async () => {
        const now = await saved();
        return now?.chromeWindowId === null && now.closingSince === undefined;
      }),
      'Move closed is saved',
    );
    const [keep] = await withUrl(keepUrl);
    await s.send({ type: 'move-to-target', nodeIds: [keep.id], targetId: closed.id });
    const opened = await waitFor(async () => {
      const now = await saved();
      return now?.chromeWindowId ? now : undefined;
    });
    assert.ok(opened, 'Move closed opened');
    assert.ok(
      (await tabsOf(opened.chromeWindowId)).some((x) => x.id === keep.chromeTabId),
      'with the tab, the same one',
    );
  });

  await t.test('tab by tab: the next opens, this one closes and stays saved', async () => {
    const urls = [pages.url('step-1'), pages.url('step-2')];
    const windowId = await namedWindow('Step by step', urls);
    const window = await windowOf(windowId);
    const entry = async (at) => (await withUrl(urls[at]))[0];
    const isOpen = async (at) => (await entry(at)).chromeTabId !== null;
    await s.send({ type: 'save-close', nodeId: (await entry(1)).id });
    assert.ok(await waitFor(async () => !(await isOpen(1))));
    await s.send({ type: 'set-next-on-close', nodeId: window.id, mode: 'order' });
    await s.openPopup(windowId);
    const line = () =>
      s.inPopup((v) => v?.document.querySelector('.step-on p')?.textContent.replace(/\s+/g, ' '));
    assert.ok(await waitFor(async () => /next: step-2/.test((await line()) ?? '')), 'named');
    await press('.step-on button');
    assert.ok(await waitFor(async () => (await isOpen(1)) && !(await isOpen(0))));
    assert.ok(await popupGone());
    assert.deepEqual(
      (await tabsOf(windowId)).map((x) => x.url),
      [urls[1]],
      'in the same window',
    );
    await s.send({ type: 'undo' });
    assert.ok(await waitFor(async () => (await isOpen(0)) && (await isOpen(1))), 'undone');
    assert.deepEqual(
      (await tabsOf(windowId)).map((x) => x.url),
      [urls[0], urls[1]],
      'beside the next one, which stays open',
    );
    await s.send({ type: 'save-close', nodeId: (await withUrl(urls[1]))[0].id });
    assert.ok(await waitFor(async () => !(await isOpen(1))));
    await s.openPopup(windowId);
    await press('.step-on button:nth-of-type(2)');
    assert.ok(await waitFor(async () => (await isOpen(0)) && (await isOpen(1))), 'beside');
    const front = (await tabsOf(windowId)).find((x) => x.active);
    assert.equal(front.url, urls[1], 'in front');
    assert.ok(await popupGone());
  });

  await t.test('there already: asked first; only this one closes, one undo opens it', async () => {
    const shared = pages.url('shared');
    const hereId = await namedWindow('Has it too', [shared, pages.url('beside')]);
    const thereId = await namedWindow('Shared shelf', [pages.url('shelf'), shared]);
    const [here, there] = [await windowOf(hereId), await windowOf(thereId)];
    // A favorite: a closed window is among the targets without a search then.
    await s.send({ type: 'set-favorite', nodeIds: [there.id], favorite: true });
    await s.send({ type: 'save-close', nodeId: there.id });
    const closed = async () =>
      (await s.nodes()).find((n) => n.id === there.id)?.chromeWindowId === null;
    assert.ok(await waitFor(closed));
    const [tab] = (await withUrl(shared)).filter((n) => n.parentId === here.id);
    await s.run((id) => chrome.tabs.update(id, { active: true }), tab.chromeTabId);
    await s.openPopup(hereId);
    await pick('move', 'Shared shelf');
    const question = () => s.inPopup((v) => v.document.querySelector('dialog[open]')?.innerText);
    assert.ok(
      await waitFor(async () => /Already in “Shared shelf”/.test((await question()) ?? '')),
    );
    assert.equal(await s.inPopup((v) => v.document.activeElement.textContent.trim()), 'Cancel');
    await press('dialog[open] .btn-primary');
    const inHere = async () => (await tabsOf(hereId)).map((x) => x.url);
    assert.ok(await waitFor(async () => (await inHere()).join() === pages.url('beside')));
    assert.ok(await popupGone());
    assert.deepEqual(
      (await withUrl(shared)).map((n) => n.parentId),
      [there.id],
    );
    assert.ok(await closed(), 'the target stays closed');
    await s.send({ type: 'undo' });
    assert.ok(await waitFor(async () => (await inHere()).includes(shared)), 'open again');
    assert.equal((await withUrl(shared)).length, 2);
  });

  await t.test('a private page only after the yes in the popup', async () => {
    const url = pages.url('page-private');
    const privateId = await namedWindow('Page private', [url], { incognito: true });
    const yes = 'dialog[open] button[type="submit"]';
    // A page of the extension in that window, behind the one in front.
    const viewer = `${s.base}/options.html#viewer`;
    await s.run(
      (id, page) => chrome.tabs.create({ windowId: id, url: page, active: false }),
      privateId,
      viewer,
    );
    s.popupViewer = await waitFor(async () => {
      for (const page of await s.browser.pages()) {
        // ignore: a page that is closing or loading answers later or never.
        const href = await page.evaluate(() => location.href).catch(() => '');
        if (href === viewer) return page;
      }
      return undefined;
    });
    await s.openPopup(privateId);
    assert.equal(await s.inPopup((v) => v.document.querySelector('.close-window')), null, 'no X');
    await pick('copy', 'Move target');
    assert.ok(
      await waitFor(() => s.inPopup((v, q) => Boolean(v.document.querySelector(q)), yes)),
      'the popup asks',
    );
    assert.equal(await s.inPopup((v) => v.document.activeElement.textContent.trim()), 'Cancel');
    // Closed without an answer.
    await s.inPopup((v) => v.close());
    assert.ok(await popupGone());
    await sleep(1000);
    assert.deepEqual(await withUrl(url), [], 'nothing added before the yes');
    await s.openPopup(privateId);
    await pick('copy', 'Move target');
    await press(yes);
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added');
    assert.equal((await withUrl(url))[0].parentId, target.id);
    s.popupViewer = undefined;
    await s.run((id) => chrome.windows.remove(id), privateId);
  });

  await t.test('the X closes the window and keeps it', async () => {
    await s.openPopup(sourceId);
    await press('.close-window');
    assert.ok(
      await waitFor(
        async () => (await s.nodes()).find((n) => n.id === source.id)?.chromeWindowId === null,
      ),
      'saved',
    );
    assert.equal((await withUrl(sourceUrl)).filter((n) => n.parentId === source.id).length, 1);
    assert.ok(await popupGone(), 'and the popup goes with it');
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
