/* global chrome -- code run in the extension pages */
// Firefox's menus for extensions (`menus`), as Firefox shows them: "Tab-Bat: Add link to ›" in
// the menu on a link, opened with a real right-click on a page (headless too). Firefox says on
// which tab the menu opens (`menus.onShown`): in a private window every target gets ⚠, back
// in a normal window none; the open windows' entries count their tabs. "Tab-Bat: Add this
// page to ›" on the page itself, with the same targets and marks; a click there adds the page
// to the target, from a private page only after the yes in Tab-Bat's small window, as in
// Chrome (`page-menu.test.mjs`), or in the Tab-Bat window while that is open. And the entry in the menu of
// the tab strip, which Chrome does not let extensions into: a new tab below the tab, alone
// there (with two entries Firefox would put them under "Tab-Bat ›").
// The menus are read and clicked in Firefox's own window (see firefox.mjs); the menu of the tab
// strip is opened there by script, as BiDi has no pointer on Firefox's own interface.
// covers: src/lib/background/link-menu.ts, src/lib/tree/link-targets.ts, src/lib/tree/sync.ts
// covers: src/entrypoints/quicklist/LinkWindow.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { linkAnswer, pageServer, questionOver, removeTempDirs, waitFor } from './lib.mjs';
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
  // The interface in English: the test reads the menu's labels.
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
    // Each page with its title loaded: the menu on a page takes the tab's title as it is.
    const loaded = tabs.every((n) => n.title === new URL(n.url).pathname.slice(1));
    return tabs.length === urls.length && loaded ? window : undefined;
  });
  assert.ok(node, `${name} is in the tree with its tabs`);
  await s.send({ type: 'rename', nodeId: node.id, name });
  return windowId;
}

/** The page at this address, with a link on it, as puppeteer drives it. */
async function linkPage(url) {
  const page = await waitFor(async () => (await s.browser.pages()).find((p) => p.url() === url));
  assert.ok(page, `the page ${url} to right-click on`);
  await page.evaluate((href) => {
    const link = document.createElement('a');
    link.id = 'link';
    link.href = href;
    link.textContent = 'A linked page';
    link.style.cssText = 'display:block;font-size:40px';
    document.body.prepend(link);
  }, pages.url('linked'));
  return page;
}

/**
 * Right-clicks the link (or, with `selector`, another element of the page) and waits until the
 * menu shows entries that pass `check`.
 */
async function menuOnLink(page, check, selector = '#link') {
  await s.closeMenus();
  await page.bringToFront();
  await page.click(selector, { button: 'right' });
  // A right-click can get lost while several Firefox instances run at once: no menu open at
  // all after a while, then once more. (A menu with other entries is waited for below.)
  const anyMenu = await waitFor(() => s.shownPageMenu(), { timeout: 3000, soft: true });
  if (!anyMenu) {
    await s.closeMenus();
    await page.bringToFront();
    await page.click(selector, { button: 'right' });
  }
  // Firefox shows the menu first and Tab-Bat builds it again after `onShown`: waited for.
  let last;
  const shown = await waitFor(async () => {
    last = await s.shownPageMenu();
    return last && check(last.labels) ? last : undefined;
  });
  assert.ok(
    shown,
    last
      ? `the menu as expected (last seen: ${JSON.stringify(last)})`
      : 'the menu on the link did not open (no window of Firefox shows it)',
  );
  return shown;
}

const targets = (labels) => labels.filter((l) => / \(\d+\)$/.test(l));

/** Closes the page of the Tab-Bat window the background opened at the start, if it is open. */
const closeTabBatWindow = (base) =>
  s.run(async (url) => {
    const tabs = await chrome.tabs.query({});
    await chrome.tabs.remove(tabs.filter((x) => x.url === url).map((x) => x.id));
  }, `${base}/tree.html`);

/** A spot of the page away from the link, for the menu on the page itself. */
async function blankSpot(page) {
  await page.evaluate(() => {
    const spot = document.createElement('div');
    spot.id = 'spot';
    spot.style.cssText = 'height:120px';
    spot.textContent = ' ';
    document.body.append(spot);
  });
  return '#spot';
}

/**
 * Clicks the entry with this label in the open menu on a page, in the submenu of Tab-Bat's
 * entry `root`: the submenu is opened first and the entry activated there, as a click does
 * (Firefox then fires `menus.onClicked` with the tab the menu was opened on). False if the
 * entry is not there. Tab-Bat builds its menu again a second after a change, also while it is
 * open (`menus.refresh`): entries replaced on the way to this one are looked for anew, as
 * the person at the menu does.
 */
async function clickPageMenu(root, label) {
  return (
    await waitFor(async () => {
      const clicked = await clickPageMenuOnce(root, label);
      return clicked === 'replaced' ? undefined : { clicked };
    })
  ).clicked;
}

/** One way through the open menu: 'replaced' when its entries were built anew meanwhile. */
async function clickPageMenuOnce(root, label) {
  for (const context of await s.chromeWindows()) {
    const clicked = await s.inChrome(
      context,
      async (rootLabel, wanted) => {
        const menu = document.getElementById('contentAreaContextMenu');
        if (menu.state !== 'open') return null;
        const sub = [...menu.querySelectorAll('menu')].find(
          (entry) => entry.id.startsWith('tab-bat') && !entry.hidden && entry.label === rootLabel,
        );
        const item = [...(sub?.querySelectorAll('menuitem') ?? [])].find(
          (entry) => !entry.hidden && entry.label === wanted,
        );
        if (!item) return false;
        // The submenus from `root` down to the entry, each opened in turn.
        const path = [];
        for (let at = item.parentElement; at && at !== menu; at = at.parentElement) {
          if (at.localName === 'menu') path.unshift(at);
        }
        for (const entry of path) {
          const popup = entry.menupopup;
          const shown = new Promise((r) => popup.addEventListener('popupshown', r, { once: true }));
          entry.open = true;
          const opened = await Promise.race([
            shown.then(() => true),
            new Promise((r) => setTimeout(() => r(false), 5000)),
          ]);
          if (!entry.isConnected) return 'replaced';
          if (!opened) throw new Error(`"${entry.label}" did not open (state: ${popup.state})`);
        }
        if (!item.isConnected || item.hidden) return 'replaced';
        item.parentNode.activateItem(item);
        return true;
      },
      root,
      label,
    );
    if (clicked !== null) return clicked;
  }
  return false;
}

test('Firefox: the link menu and the tab strip menu', { timeout: 180000, skip }, async (t) => {
  const normalUrls = ['a', 'b', 'c'].map((p) => pages.url(`menu-normal-${p}`));
  const privateUrl = pages.url('menu-private');
  const normalId = await namedWindow('Normal three', normalUrls);
  await namedWindow('Private one', [privateUrl], { incognito: true });
  const normalPage = await linkPage(normalUrls[0]);
  const privatePage = await linkPage(privateUrl);

  await t.test('on a link in a normal window: the targets with their tab counts', async () => {
    const shown = await menuOnLink(normalPage, (labels) => labels.includes('Normal three (3)'));
    assert.equal(shown.private, false);
    assert.equal(shown.labels[0], 'Tab-Bat: Add link to');
    assert.ok(shown.labels.includes('Find a target …'), shown.labels.join(' | '));
    assert.ok(
      shown.labels.every((l) => !l.includes('⚠')),
      `no ⚠ in a normal window: ${shown.labels.join(' | ')}`,
    );
    assert.ok(
      !shown.labels.some((l) => l.startsWith('Private one')),
      'the private window is no target',
    );
    await s.closeMenus();
  });

  await t.test('on a link in a private window: ⚠ on every target', async () => {
    const shown = await menuOnLink(privatePage, (labels) => labels.includes('⚠ Normal three (3)'));
    assert.equal(shown.private, true);
    const marked = targets(shown.labels);
    assert.ok(marked.length >= 1, shown.labels.join(' | '));
    assert.ok(
      marked.every((l) => l.startsWith('⚠ ')),
      `every target marked: ${shown.labels.join(' | ')}`,
    );
    await s.closeMenus();
  });

  await t.test('back in the normal window, the marks are gone again', async () => {
    const shown = await menuOnLink(normalPage, (labels) => labels.includes('Normal three (3)'));
    assert.ok(
      shown.labels.every((l) => !l.includes('⚠')),
      shown.labels.join(' | '),
    );
    await s.closeMenus();
  });

  await t.test('on the page itself: "Add this page to", not "Add link to"', async () => {
    const spot = await blankSpot(normalPage);
    const shown = await menuOnLink(
      normalPage,
      (labels) => labels.includes('Normal three (3)'),
      spot,
    );
    // With "Move this tab to" beside it, both are under Tab-Bat's own entry, short.
    assert.equal(shown.labels[0], 'Tab-Bat', shown.labels.join(' | '));
    assert.ok(shown.labels.includes('Add this page to'), shown.labels.join(' | '));
    assert.ok(shown.labels.includes('Move this tab to'), shown.labels.join(' | '));
    assert.ok(
      !shown.labels.some((l) => l.startsWith('Tab-Bat: ')),
      'Tab-Bat is not named twice: ' + shown.labels.join(' | '),
    );
    assert.ok(!shown.labels.includes('Tab-Bat: Add link to'), shown.labels.join(' | '));
    assert.ok(shown.labels.includes('Find a target …'), shown.labels.join(' | '));
    assert.ok(
      shown.labels.every((l) => !l.includes('⚠')),
      shown.labels.join(' | '),
    );
    await s.closeMenus();
  });

  await t.test('on a private page: ⚠ on every target of "Add this page to"', async () => {
    const spot = await blankSpot(privatePage);
    const shown = await menuOnLink(
      privatePage,
      (labels) => labels.includes('⚠ Normal three (3)'),
      spot,
    );
    assert.equal(shown.private, true);
    assert.ok(shown.labels.includes('Add this page to'), shown.labels.join(' | '));
    const marked = targets(shown.labels);
    assert.ok(marked.length >= 1 && marked.every((l) => l.startsWith('⚠ ')), shown.labels.join());
    await s.closeMenus();
  });

  await t.test('the tab strip menu: only a new tab below the tab', async () => {
    const window = await s.chromeWindowWith(normalUrls[0]);
    const labels = await s.openTabMenu(window, 0);
    // "Add this page to" stays out of it, so that Firefox keeps the entry at the top level.
    assert.deepEqual(labels, ['New tab below']);
    const first = (await s.nodes()).find((n) => n.type === 'tab' && n.url === normalUrls[0]);
    assert.equal(await s.clickTabMenu(window, 'New tab below'), true);
    const below = await waitFor(async () =>
      (await s.nodes()).find((n) => n.type === 'tab' && n.parentId === first.id),
    );
    assert.ok(below, 'the new tab is below the tab in the tree');
    const tabs = await s.run((id) => chrome.tabs.query({ windowId: id }), normalId);
    const index = tabs.findIndex((tab) => tab.id === below.chromeTabId);
    assert.equal(index, 1, 'and right after it in the browser');
    assert.equal(tabs.length, normalUrls.length + 1);
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});

test('Firefox: a click on "Add this page to"', { timeout: 180000, skip }, async (t) => {
  // Windows of their own, with names no other test uses: the labels count their tabs.
  const targetUrl = pages.url('page-target');
  const sourceUrl = pages.url('page-source');
  const privateUrl = pages.url('page-private');
  const targetId = await namedWindow('Page target', [targetUrl]);
  const sourceId = await namedWindow('Page source', [sourceUrl]);
  await namedWindow('Page private', [privateUrl], { incognito: true });
  const target = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === targetId,
  );
  const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);

  await t.test('a normal page: added to the open window, the page stays', async () => {
    const page = await linkPage(sourceUrl);
    const spot = await blankSpot(page);
    await menuOnLink(page, (labels) => labels.includes('Page target (1)'), spot);
    assert.equal(await clickPageMenu('Add this page to', 'Page target (1)'), true);
    const copy = await waitFor(async () =>
      (await withUrl(sourceUrl)).find((n) => n.parentId === target.id && n.chromeTabId !== null),
    );
    assert.ok(copy, 'a copy of the page is open in Page target');
    assert.equal(copy.title, 'page-source', "with the tab's title");
    const strip = await s.run((id) => chrome.tabs.query({ windowId: id }), targetId);
    assert.equal(strip.find((x) => x.id === copy.chromeTabId)?.active, false, 'in the background');
    const still = await s.run((id) => chrome.tabs.query({ windowId: id }), sourceId);
    assert.deepEqual(
      still.map((x) => x.url),
      [sourceUrl],
      'the page is still open where it was',
    );
  });

  await t.test('a private page: only after the yes in the small window', async () => {
    // With the Tab-Bat window open, that would ask (the test at the end).
    await closeTabBatWindow(s.base);
    const page = await linkPage(privateUrl);
    const spot = await blankSpot(page);
    // Its tab count does not matter here (one more if the step before added the page).
    const marked = (labels) => labels.find((l) => /^⚠ Page target \(\d+\)$/.test(l));
    const shown = await menuOnLink(page, marked, spot);
    assert.equal(await clickPageMenu('Add this page to', marked(shown.labels)), true);
    const asked = await waitFor(async () =>
      (await s.run(() => chrome.tabs.query({}))).find((x) =>
        x.url.includes('quicklist.html?link='),
      ),
    );
    assert.ok(asked, "Tab-Bat's small window opens");
    assert.ok(asked.url.includes('&page=1'), asked.url);
    // Firefox does not tell BiDi where an extension page went (see firefox.mjs): the page is
    // found by its own address.
    const small = await waitFor(async () => {
      for (const p of await s.browser.pages()) {
        // ignore: a page that is closing or loading answers later or never.
        const href = await p.evaluate(() => location.href).catch(() => '');
        if (href === asked.url) return p;
      }
      return undefined;
    });
    assert.ok(small, 'the small window as puppeteer drives it');
    // The question shown is the sign that the click was handled: nothing may be added by then.
    const question = await waitFor(() =>
      small
        .evaluate(() => {
          const add = document.querySelector('dialog[open] button[type="submit"]');
          return add
            ? { add: add.textContent.trim(), h1: document.querySelector('h1')?.textContent.trim() }
            : undefined;
        })
        // ignore: the page may not have loaded yet; asked again.
        .catch(() => undefined),
    );
    assert.ok(question, 'the small window asks');
    assert.deepEqual(await withUrl(privateUrl), [], 'nothing added before the yes');
    assert.equal(question.add, 'Add page');
    assert.equal(question.h1, 'Where should the page go?');
    await small.click('dialog[open] button[type="submit"]');
    assert.ok(await waitFor(async () => (await withUrl(privateUrl)).length === 1), 'added');
    const [added] = await withUrl(privateUrl);
    assert.equal(added.parentId, target.id, 'in Page target');
    assert.equal(added.title, 'page-private');
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});

test('Firefox: a click on "Move this tab to"', { timeout: 180000, skip }, async (t) => {
  // Windows of their own, with names no other test uses: the labels count their tabs.
  const targetUrl = pages.url('move-target');
  const keepUrl = pages.url('move-keep');
  const sourceUrl = pages.url('move-source');
  const previousUrl = pages.url('move-previous');
  const targetId = await namedWindow('Move target', [targetUrl]);
  const sourceId = await namedWindow('Move source', [keepUrl, previousUrl]);
  const source = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === sourceId,
  );
  // A page with a history: undo must move it back as it is, not load it anew.
  const history = await waitFor(async () =>
    (await s.browser.pages()).find((p) => p.url() === previousUrl),
  );
  await history.goto(sourceUrl);
  const target = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === targetId,
  );

  await t.test(
    'the tab itself goes to the end of the open window; undo moves it back',
    async () => {
      const before = await waitFor(async () =>
        (await s.nodes()).find((n) => n.type === 'tab' && n.url === sourceUrl),
      );
      const page = await linkPage(sourceUrl);
      const spot = await blankSpot(page);
      await menuOnLink(page, (labels) => labels.includes('Move target (1)'), spot);
      assert.equal(await clickPageMenu('Move this tab to', 'Move target (1)'), true);
      const strip = await waitFor(async () => {
        const tabs = await s.run((id) => chrome.tabs.query({ windowId: id }), targetId);
        return tabs.at(-1)?.url === sourceUrl ? tabs : undefined;
      });
      assert.ok(strip, 'at the end of Move target in the browser');
      const left = await s.run((id) => chrome.tabs.query({ windowId: id }), sourceId);
      assert.deepEqual(
        left.map((x) => x.url),
        [keepUrl],
        'gone where it was',
      );
      const moved = await waitFor(async () => {
        const node = (await s.nodes()).find((n) => n.id === before.id);
        return node?.parentId === target.id ? node : undefined;
      });
      assert.ok(moved, 'the same entry, now in Move target');

      await s.send({ type: 'undo' });
      const back = await waitFor(async () => {
        const node = (await s.nodes()).find((n) => n.id === before.id);
        return node?.parentId === source.id && node.chromeTabId === before.chromeTabId
          ? node
          : undefined;
      });
      assert.ok(back, 'back in Move source, the same tab');
      const again = await s.run((id) => chrome.tabs.query({ windowId: id }), sourceId);
      assert.deepEqual(
        again.map((x) => x.url),
        [keepUrl, sourceUrl],
        'at its place again',
      );
      assert.equal(await history.evaluate(() => window.history.length), 2, 'with its history');
      await history.goBack();
      assert.ok(
        await waitFor(async () => (await history.evaluate(() => location.href)) === previousUrl),
        'back goes to the page before',
      );
    },
  );

  await t.test('"Move ›" in the tree into a closed window: it opens with the tab', async () => {
    const closedId = await namedWindow('Move closed', [pages.url('move-closed')]);
    const closed = (await s.nodes()).find(
      (n) => n.type === 'window' && n.chromeWindowId === closedId,
    );
    await s.run((id) => chrome.windows.remove(id), closedId);
    assert.ok(
      await waitFor(async () => {
        const now = (await s.nodes()).find((n) => n.id === closed.id);
        return now?.chromeWindowId === null && now.closingSince === undefined;
      }),
      'Move closed is saved',
    );
    const keep = (await s.nodes()).find((n) => n.type === 'tab' && n.url === keepUrl);
    await s.send({ type: 'move-to-target', nodeIds: [keep.id], targetId: closed.id });
    const opened = await waitFor(async () => {
      const now = (await s.nodes()).find((n) => n.id === closed.id);
      return now?.chromeWindowId ? now : undefined;
    });
    assert.ok(opened, 'Move closed opened');
    const tabs = await s.run((id) => chrome.tabs.query({ windowId: id }), opened.chromeWindowId);
    assert.ok(
      tabs.some((x) => x.id === keep.chromeTabId),
      'with the tab, the same one',
    );
    assert.equal((await s.nodes()).find((n) => n.id === keep.id)?.parentId, closed.id);
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});

test('Firefox: the question in the open Tab-Bat window', { timeout: 180000, skip }, async (t) => {
  const privateUrl = pages.url('view-private');
  await namedWindow('View target', [pages.url('view-target')]);
  const privateId = await namedWindow('View private', [privateUrl], { incognito: true });
  const target = (await s.nodes()).find((n) => n.type === 'window' && n.name === 'View target');
  const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);
  const smallWindows = async () =>
    (await s.run(() => chrome.tabs.query({}))).filter((x) => x.url.includes('quicklist.html?link='))
      .length;
  const marked = (labels) => labels.find((l) => /^⚠ View target \(\d+\)$/.test(l));
  /** "Add this page to" › View target on the private page. */
  const addPrivatePage = async () => {
    // Back from the Tab-Bat window, which the question before brought to the front.
    await s.run((id) => chrome.windows.update(id, { focused: true }), privateId);
    const page = await linkPage(privateUrl);
    const spot = await blankSpot(page);
    const shown = await menuOnLink(page, marked, spot);
    assert.equal(await clickPageMenu('Add this page to', marked(shown.labels)), true);
  };
  // The Tab-Bat window, as the background opens it and knows it.
  const treeUrl = `${s.base}/tree.html`;
  const treeWindowId = await s.run(
    (url) =>
      chrome.windows.create({ url, type: 'popup', width: 480, height: 700 }).then(async (w) => {
        await chrome.storage.session.set({ treeWindowId: w.id });
        return w.id;
      }),
    treeUrl,
  );
  // Firefox does not tell BiDi where an extension page went (see firefox.mjs): found by its address.
  const tree = await waitFor(async () => {
    for (const p of await s.browser.pages()) {
      // ignore: a page that is closing or loading answers later or never.
      const href = await p.evaluate(() => location.href).catch(() => '');
      if (href === treeUrl) return p;
    }
    return undefined;
  });
  assert.ok(tree, 'the Tab-Bat window as puppeteer drives it');
  await waitFor(() => tree.evaluate(() => Boolean(document.querySelector('.tree .row'))));
  const before = await smallWindows();

  await t.test('asked there, no small window; added after the yes', async () => {
    await addPrivatePage();
    const question = await waitFor(() =>
      tree
        .evaluate(() => {
          const dialog = document.querySelector('dialog[open]');
          const add = dialog?.querySelector('button[type="submit"]');
          return add
            ? {
                add: add.textContent.trim(),
                name: document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent,
                subject: dialog.querySelector('.subject')?.textContent,
                focus: document.activeElement?.textContent.trim(),
              }
            : undefined;
        })
        // ignore: asked again.
        .catch(() => undefined),
    );
    assert.ok(question, 'the Tab-Bat window asks');
    assert.deepEqual(await withUrl(privateUrl), [], 'nothing added before the yes');
    assert.equal(question.add, 'Add page');
    assert.equal(question.name, 'Add a page from a private window?');
    assert.equal(question.subject, 'view-private');
    assert.equal(question.focus, 'Cancel');
    assert.ok(
      await waitFor(() =>
        s.run((id) => chrome.windows.get(id).then((w) => w.focused), treeWindowId),
      ),
      'the Tab-Bat window is in front',
    );
    assert.equal(await smallWindows(), before, 'no small window');
    await tree.click('dialog[open] button[type="submit"]');
    assert.ok(await waitFor(async () => (await withUrl(privateUrl)).length === 1), 'added');
    // Read again: the entry keeps its address while its tab starts (no blank one in between).
    assert.equal((await withUrl(privateUrl))[0]?.parentId, target.id, 'in View target');
    assert.ok(
      await waitFor(() => s.run((id) => chrome.windows.get(id).then((w) => w.focused), privateId)),
      'the window of the page is in front again',
    );
  });

  await t.test('a view closed while it asks: no, its yes later adds nothing', async () => {
    // A view of the test's own in the Tab-Bat window's page, connected last: it gets the
    // question (its token), then goes away while it asks.
    await tree.evaluate(() => {
      window.__token = undefined;
      const port = chrome.runtime.connect({ name: 'tree-view' });
      window.__asking = port;
      port.onMessage.addListener((m) => {
        if (m.type === 'link-question') window.__token = m.token;
      });
    });
    await addPrivatePage();
    const token = await waitFor(() => tree.evaluate(() => window.__token));
    assert.equal(typeof token, 'string', 'the test view got the question');
    await tree.evaluate(() => window.__asking.disconnect());
    await questionOver(tree, token);
    // The yes it would have sent, from another view: nothing waits under the token any more.
    const answer = await linkAnswer(tree, {
      type: 'link-add',
      token,
      targetId: target.id,
      leave: true,
    });
    assert.deepEqual(answer, { type: 'link', token }, 'handled, and nothing added');
    assert.equal((await withUrl(privateUrl)).length, 1, 'nothing more added');
    assert.equal(await smallWindows(), before, 'no small window');
    await s.run((id) => chrome.windows.remove(id), treeWindowId);
  });

  await t.test('no Tab-Bat window: the small window asks, as before', async () => {
    await addPrivatePage();
    const asked = await waitFor(async () =>
      (await s.run(() => chrome.tabs.query({}))).find((x) =>
        x.url.includes('quicklist.html?link='),
      ),
    );
    assert.ok(asked, "Tab-Bat's small window opens");
    await s.run((id) => chrome.windows.remove(id), asked.windowId);
    // Closed without an answer, maybe before its page had loaded and could say no: the
    // background, asked after that, has added nothing.
    const token = new URL(asked.url).searchParams.get('link');
    const { added } = await linkAnswer(await s.control(), { type: 'link-ask', token });
    assert.equal(added, undefined, 'not added');
    assert.equal((await withUrl(privateUrl)).length, 1, 'nothing more added');
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
