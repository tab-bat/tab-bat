/* global chrome, gBrowser, Services -- code run in the extension pages and in Firefox's own window */
// Firefox's containers (decision 0017): a tab in a container shows a neutral mark in its row,
// open and saved; while saved tabs do not open in their container, the tree offers it once,
// and the offer's button asks for `cookies` (Firefox's condition to open a tab in a container);
// then a saved tab opens in its container again. The setting "Open saved tabs in their Firefox
// container" (Firefox only) is that permission: switched off, saved tabs open without it.
// Containers on in the test profile (`WITH_CONTAINERS`); the permission asked for in a click
// is granted without the prompt (`GRANT_WITHOUT_PROMPT`). A tab is put into a container in
// Firefox's own window, as a user does, without the permission Tab-Bat would need for it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, pageServer, removeTempDirs, waitFor } from './lib.mjs';
import {
  GRANT_WITHOUT_PROMPT,
  WITH_CONTAINERS,
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;
let tree;
const skip = firefoxSkip();
const MARK = '[aria-label="In a Firefox container"]';
const COOKIES = { permissions: ['cookies'] };

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({
    profile: firefoxProfile(),
    extension: firefoxExtensionCopy(),
    prefs: { ...WITH_CONTAINERS, ...GRANT_WITHOUT_PROMPT },
  });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const tabNode = async (url) => (await s.nodes()).find((n) => n.type === 'tab' && n.url === url);
const hasCookies = () => s.run((p) => chrome.permissions.contains(p), COOKIES);
/** Whether the row of the tab with this title shows the container mark (undefined: no row). */
const marked = (title) =>
  tree.evaluate(
    (wanted, mark) => {
      const row = [...document.querySelectorAll('.tree .row[data-id]')].find(
        (r) => r.querySelector('.title')?.textContent.trim() === wanted,
      );
      return row ? row.querySelector(mark) !== null : undefined;
    },
    title,
    MARK,
  );
/** Opens a saved tab as a click in the tree does; the cookie store of the tab it opened as. */
async function openSaved(url) {
  const node = await tabNode(url);
  assert.ok(node && !node.chromeTabId, `${url} is saved`);
  await s.send({ type: 'restore', nodeId: node.id, confirmed: true });
  const opened = await waitFor(async () => (await tabNode(url))?.chromeTabId);
  assert.ok(opened, `${url} opened`);
  return s.run((id) => chrome.tabs.get(id).then((tab) => tab.cookieStoreId), opened);
}

test('Firefox: containers', { timeout: 180000, skip }, async (t) => {
  const openUrl = pages.url('in-container-open');
  const savedIn = pages.url('in-container-saved');
  const savedAgain = pages.url('in-container-again');
  const savedPlain = pages.url('no-container-saved');
  // Saved: two tabs in container 2 (Work), one in none.
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'w',
        name: 'Saved with containers',
        tabs: [
          { id: 't1', url: savedIn, title: 'in-container-saved', container: 'firefox-container-2' },
          {
            id: 't2',
            url: savedAgain,
            title: 'in-container-again',
            container: 'firefox-container-2',
          },
          { id: 't3', url: savedPlain, title: 'no-container-saved' },
        ],
      },
    ]),
  });
  assert.ok(await waitFor(() => tabNode(savedPlain)), 'imported');
  // Open: a tab in container 1 (Personal), opened in Firefox's own window.
  const window = (await s.chromeWindows())[0];
  await s.inChrome(
    window,
    (url) =>
      void gBrowser.addTab(url, {
        userContextId: 1,
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      }),
    openUrl,
  );

  await t.test('the tree keeps the container of an open tab and of saved ones', async () => {
    const open = await waitFor(async () => {
      const node = await tabNode(openUrl);
      return node?.container ? node : undefined;
    });
    assert.equal(open?.container, 'firefox-container-1');
    assert.equal((await tabNode(savedIn)).container, 'firefox-container-2');
    assert.equal((await tabNode(savedPlain)).container, undefined);
  });

  await t.test('rows in a container show the mark, others not', async () => {
    tree = await s.extensionPage('tree.html');
    assert.ok(await waitFor(() => marked('in-container-open')), 'the open tab');
    assert.equal(await marked('in-container-saved'), true, 'the saved tab');
    assert.equal(await marked('no-container-saved'), false, 'not the tab without one');
  });

  await t.test('the tree offers to open saved tabs in their container; yes asks', async () => {
    assert.equal(await hasCookies(), false, 'off at install');
    const offer = await waitFor(() =>
      tree.evaluate(() => document.querySelector('.notice span')?.textContent ?? ''),
    );
    assert.match(offer, /Some of your tabs are in Firefox containers/);
    await tree.click('.notice .notice-action');
    assert.ok(await waitFor(hasCookies), 'the permission is granted');
    const said = await waitFor(async () => {
      const text = await tree.evaluate(
        () => document.querySelector('.notice span')?.textContent ?? '',
      );
      return text.startsWith('Saved tabs now open in their container') ? text : undefined;
    });
    assert.ok(said, 'the tree says so');
    assert.equal((await s.storage('containerOfferAnswered')).containerOfferAnswered, true);
  });

  await t.test('a saved tab opens in its container, one without in none', async () => {
    assert.equal(await openSaved(savedIn), 'firefox-container-2');
    assert.equal(await openSaved(savedPlain), 'firefox-default');
  });

  await t.test('the setting (Firefox only) is the permission; off, no container', async () => {
    const settings = await s.extensionPage('options.html#clicking');
    const box = () =>
      settings.evaluate(() => {
        const label = [...document.querySelectorAll('label')].find((l) =>
          l.textContent.includes('Open saved tabs in their Firefox container'),
        );
        return label ? label.querySelector('input').checked : undefined;
      });
    assert.equal(await waitFor(box), true, 'shown, and on');
    const handle = await settings.evaluateHandle(() =>
      [...document.querySelectorAll('label')]
        .find((l) => l.textContent.includes('Open saved tabs in their Firefox container'))
        .querySelector('input'),
    );
    await handle.asElement().click();
    assert.ok(await waitFor(async () => !(await hasCookies())), 'the permission is given back');
    assert.equal(await box(), false);
    await settings.close();
    assert.equal(await openSaved(savedAgain), 'firefox-default', 'opens without its container');
    assert.equal(
      (await tabNode(savedAgain)).container,
      'firefox-container-2',
      'and its entry keeps the container it had',
    );
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
