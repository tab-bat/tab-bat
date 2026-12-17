/* global chrome -- code run in the extension pages */
// Firefox's sidebar (`sidebar_action`): Tab-Bat's panel is the tree page with `?panel=1`. Opened
// in a window, it shows the tree and starts at the window it is in (scrolled to its active
// tab), without the setup, which belongs to Tab-Bat's own window. The sidebar is opened in
// Firefox's own window, as its button does (`sidebarAction.open` needs a user's click, which
// BiDi cannot give to Firefox's interface); its page is read through `extension.getViews`.
// covers: src/lib/side-panel.ts, src/entrypoints/tree/main.ts, src/entrypoints/tree/App.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, pageServer, removeTempDirs, waitFor } from './lib.mjs';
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
/** Saved windows above the open one: more rows than fit in the sidebar. */
const MANY = 25;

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

/** The sidebar's page, as Firefox lists it: its address and what it shows. */
const sidebar = () =>
  s.run(() => {
    const [view] = browser.extension.getViews({ type: 'sidebar' });
    if (!view) return undefined;
    const rows = [...view.document.querySelectorAll('.tree .row[data-id]')].map((row) => {
      const box = row.getBoundingClientRect();
      return {
        title: row.querySelector('.title')?.textContent.trim(),
        inView: box.bottom > 0 && box.top < view.innerHeight,
      };
    });
    return {
      url: view.location.href,
      scrolled: view.scrollY,
      rows,
      setup: view.document.body.innerText.includes('Set up Tab-Bat'),
    };
  });

test('Firefox: the sidebar', { timeout: 120000, skip }, async (t) => {
  await t.test('the panel is the tree page with ?panel=1', async () => {
    const panel = await s.run(() => browser.sidebarAction.getPanel({}));
    assert.equal(panel, `${s.base}/tree.html?panel=1`);
  });

  await t.test('opened in a window, it starts at that window', async () => {
    await s.send({
      type: 'import',
      data: backupOf(
        Array.from({ length: MANY }, (_, w) => ({
          id: `s${w}`,
          name: `Saved ${w}`,
          tabs: Array.from({ length: 4 }, (_, i) => ({
            id: `s${w}t${i}`,
            url: pages.url(`saved-${w}-${i}`),
          })),
        })),
      ),
    });
    assert.ok(
      await waitFor(async () => (await s.nodes()).some((n) => n.name === `Saved ${MANY - 1}`)),
    );
    const url = pages.url('sidebar-here');
    const windowId = await s.run((u) => chrome.windows.create({ url: u }).then((w) => w.id), url);
    assert.ok(
      await waitFor(async () =>
        (await s.nodes()).some((n) => n.type === 'tab' && n.url === url && n.chromeTabId),
      ),
      'the window is in the tree',
    );
    // The window is the last one in the tree, below all saved ones.
    const top = (await s.nodes()).find((n) => n.type === 'root').children;
    const last = (await s.nodes()).find((n) => n.id === top.at(-1));
    assert.equal(last.chromeWindowId, windowId, 'the open window is at the end');

    await s.openSidebar(await s.chromeWindowWith(url));
    const shown = await waitFor(async () => {
      const now = await sidebar();
      return now?.rows.some((row) => row.title === 'sidebar-here' && row.inView) ? now : undefined;
    });
    assert.ok(shown, `the window's tab is in view (${JSON.stringify(await sidebar())})`);
    assert.equal(shown.url, `${s.base}/tree.html?panel=1`);
    assert.ok(shown.scrolled > 0, 'scrolled down from the top');
    assert.equal(shown.setup, false, 'no setup in the sidebar');
    // Which Tab-Bat's own window shows (the check sees it).
    const tree = await s.extensionPage('tree.html');
    assert.ok(
      await waitFor(() => tree.evaluate(() => document.body.innerText.includes('Set up Tab-Bat'))),
      'the setup is in the tree window',
    );
    await tree.close();
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
