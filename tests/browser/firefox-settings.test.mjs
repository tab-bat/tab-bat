/* global chrome -- code run in the extension pages */
// Settings in Firefox. The takeover of a setup code with WebDAV, the Tab-Bat server and the page
// text search: Tab-Bat asks for everything in one request in the click on "Take over" (both
// addresses, all pages, `scripting`, and Firefox's consent to send browsing activity), as
// Firefox allows a request only right in a click. The prompt is not answered here: with
// `GRANT_WITHOUT_PROMPT` Firefox grants what a click asks for (see firefox.mjs), so the test
// sees the request, its click and what Firefox then holds, not the prompt. And the settings
// that differ in Firefox: where keys are set (about:addons, no address to copy), the sidebar
// command; the container setting is in firefox-containers.test.mjs, the "no consent" message
// with its way back in about:addons in firefox-consent.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { davFolder, pageServer, removeTempDirs, tabBatServer, waitFor } from './lib.mjs';
import {
  GRANT_WITHOUT_PROMPT,
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let dav;
let server;
let s;
const skip = firefoxSkip();
const PASSWORD = 'setup-test-pass';

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  dav = await davFolder();
  server = await tabBatServer();
});
after(async () => {
  await s?.close();
  await server?.stop();
  await dav?.close();
  await pages?.close();
  removeTempDirs();
});

async function firefox() {
  const session = await launchFirefox({
    profile: firefoxProfile(),
    extension: firefoxExtensionCopy(),
    prefs: GRANT_WITHOUT_PROMPT,
  });
  await session.setStorage({ language: 'en' });
  return session;
}

/** A visible, enabled element with this text, clicked with the mouse (a user's gesture). */
async function click(page, text, selector = 'button, label') {
  const found = await waitFor(async () => {
    const handle = await page.evaluateHandle(
      (sel, wanted) =>
        [...document.querySelectorAll(sel)].find(
          (e) => e.textContent.trim() === wanted && !e.disabled && e.offsetParent !== null,
        ) ?? null,
      selector,
      text,
    );
    const element = handle.asElement();
    if (!element) await handle.dispose();
    return element ?? undefined;
  });
  assert.ok(found, `"${text}" to click`);
  await found.click();
  await found.dispose();
}

/** Puts text into a field as typing does (the page listens to `input`). */
async function fill(page, selector, value, index = 0) {
  await page.waitForSelector(selector);
  await page.evaluate(
    (sel, text, i) => {
      const field = document.querySelectorAll(sel)[i];
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    },
    selector,
    value,
    index,
  );
}

const pageText = (page) => page.evaluate(() => document.body.innerText);

test('Firefox: settings', { timeout: 180000, skip }, async (t) => {
  await t.test('a setup code is taken over with one request in the click', async () => {
    // A: WebDAV, the server and the page text search; its code with the access.
    const a = await firefox();
    let code;
    try {
      await a.setStorage({
        sync: {
          webdav: true,
          target: 'webdav',
          connected: ['webdav'],
          url: dav.url,
          user: 'test',
          password: 'dav-test-password',
          folder: 'Tab-Bat',
          machineName: 'Firefox A',
          encryption: 'none',
        },
        rooms: { server: { url: server.url, token: server.token, enabled: true } },
        searchPageText: true,
      });
      const out = await a.extensionPage('options.html#transfer-out');
      await out.evaluate(() => {
        navigator.clipboard.writeText = async (text) => void (window.__code = text);
      });
      await click(
        out,
        'Include the access to the storage locations (address, login or token, key), encrypted with a password',
      );
      await fill(out, '#transfer-out input[autocomplete="new-password"]', PASSWORD, 0);
      await fill(out, '#transfer-out input[autocomplete="new-password"]', PASSWORD, 1);
      await click(out, 'Copy setup code');
      code = await waitFor(() => out.evaluate(() => window.__code));
      assert.match(code ?? '', /^TBS1-/, 'a setup code');
      assert.deepEqual(await a.pageErrors(), [], 'no errors in the pages of A');
    } finally {
      await a.close();
    }

    // B: new, takes it over with the real buttons; what it asks Firefox for is noted.
    s = await firefox();
    const inPage = await s.extensionPage('options.html#transfer-in');
    const errors = [];
    inPage.on('pageerror', (error) => errors.push(error.message));
    await inPage.evaluate(() => {
      window.__asked = [];
      const request = browser.permissions.request.bind(browser.permissions);
      browser.permissions.request = (access) => {
        window.__asked.push({
          access: JSON.parse(JSON.stringify(access)),
          inClick: navigator.userActivation.isActive,
        });
        return request(access);
      };
    });
    await fill(inPage, '#transfer-in textarea', code);
    await click(inPage, 'Check');
    await fill(inPage, '#transfer-in input[autocomplete="current-password"]', PASSWORD);
    await click(inPage, 'Unlock');
    assert.ok(
      await waitFor(async () =>
        (
          await inPage.evaluate(
            () => document.querySelector('#transfer-in .preview')?.textContent ?? '',
          )
        ).includes('unlocked'),
      ),
      'the access is unlocked',
    );
    await click(inPage, 'Take over');
    const message = await waitFor(
      async () =>
        (await inPage.evaluate(
          () => document.querySelector('#transfer-in .message')?.textContent.trim() ?? '',
        )) || undefined,
      { timeout: 20000 },
    );
    assert.match(message ?? '', /Taken over, storage locations included/);
    assert.deepEqual(errors, []);

    const asked = await inPage.evaluate(() => window.__asked);
    assert.equal(asked.length, 1, `one request: ${JSON.stringify(asked)}`);
    const [{ access, inClick }] = asked;
    assert.equal(inClick, true, 'in the click');
    // Both addresses on this computer, each at its own port: their host once, without a port
    // (Firefox lets no request through with access that names one).
    assert.deepEqual([...access.origins].sort(), ['<all_urls>', 'http://127.0.0.1/*']);
    assert.deepEqual(access.permissions, ['scripting']);
    assert.deepEqual(access.data_collection, ['browsingActivity']);
    await inPage.close();

    // Firefox holds all of it, and B has the settings.
    const held = await s.run(() => chrome.permissions.getAll());
    assert.ok(held.origins.includes('<all_urls>'), JSON.stringify(held));
    assert.ok(held.permissions.includes('scripting'), JSON.stringify(held));
    assert.deepEqual(held.data_collection, ['browsingActivity']);
    const stored = await s.storage(['rooms', 'sync', 'searchPageText']);
    assert.deepEqual(stored.rooms, {
      server: { url: server.url, token: server.token, enabled: true },
    });
    assert.equal(stored.sync.url, dav.url);
    assert.equal(stored.searchPageText, true, 'the page text search is on');
  });

  await t.test('keys are set in about:addons, with no address to copy', async () => {
    // The key of "New tab, alternative behavior" cleared, as a user may in about:addons.
    await s.run(() => browser.commands.update({ name: 'new-tab-other', shortcut: '' }));
    const settings = await s.extensionPage('options.html#new-tabs');
    const text = await waitFor(async () => {
      const now = await pageText(settings);
      return now.includes('It is not set yet') ? now : undefined;
    });
    assert.ok(text, 'the hint for a key not set');
    assert.match(text, /choose a key at about:addons → gear menu → “Manage Extension Shortcuts”/);
    assert.ok(!text.includes('chrome://extensions'), 'not the address of Chrome');
    assert.ok(!text.includes('Copy address'), 'and nothing to copy');
    await settings.close();

    const keys = await s.extensionPage('options.html#shortcuts');
    // The page and then the browser's shortcuts, which it asks for after it is shown: both
    // waited for (on a busy machine the page is read before the shortcuts are there).
    const shortcuts = await waitFor(async () => {
      const now = await pageText(keys);
      return now.includes('Manage Extension Shortcuts') &&
        now.includes('Tab-Bat in the sidebar of the current window')
        ? now
        : undefined;
    });
    assert.ok(shortcuts, 'the keys page says where Firefox sets keys, and its shortcuts came');
    assert.match(shortcuts, /Tab-Bat in the sidebar of the current window: open or close it/);
    assert.ok(!shortcuts.includes('chrome://extensions'));
    await keys.close();
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});

/**
 * "Lists in the settings …" in the menu of a list's head, clicked in the Tab-Bat window (a
 * popup, as the background opens it) with the settings closed. `prepare` runs in that window
 * first; the result has what it returned, and the window of the settings tab.
 */
async function listsFromTreeWindow(f, prepare) {
  await f.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'work', name: 'Work', archiveSize: 50 },
  });
  // The settings page that drives the session is closed, so the settings are not open.
  const page = await f.control();
  const tree = `${f.base}/tree.html?alone=1`;
  await page.evaluate((url) => chrome.windows.create({ type: 'popup', url }), tree);
  await page.close();
  f.page = undefined;
  // The Tab-Bat window as Firefox's browsing context; puppeteer does not see its page.
  const context = await waitFor(async () => {
    const { result } = await f.browser.connection.send('browsingContext.getTree', {});
    return result.contexts.find((c) => c.url === tree)?.context;
  });
  assert.ok(context, 'the Tab-Bat window');
  const inTree = (fn, ...args) => f.inChrome(context, fn, ...args);
  await inTree(() => {
    window.__rejected = [];
    addEventListener('unhandledrejection', (e) =>
      window.__rejected.push(String(e.reason?.message ?? e.reason)),
    );
  });
  const prepared = await inTree(prepare);
  const opened = await waitFor(() =>
    inTree(() => {
      const head = document.querySelector('[data-list-head="work"]');
      if (!head) return false;
      const { left, top } = head.getBoundingClientRect();
      head.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: left + 5,
          clientY: top + 5,
        }),
      );
      return true;
    }),
  );
  assert.ok(opened, 'the head of the list "Work"');
  const clicked = await waitFor(() =>
    inTree(() => {
      const item = [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(
        (b) => b.querySelector('.label')?.textContent.trim() === 'Lists in the settings …',
      );
      item?.click();
      return Boolean(item);
    }),
  );
  assert.ok(clicked, '"Lists in the settings …" in the menu');
  const shown = await waitFor(
    () =>
      inTree(async (url) => {
        const tabs = await browser.tabs.query({ url: `${url}*` });
        return tabs.find((t) => t.url.endsWith('#lists')) ? tabs : undefined;
      }, `${f.base}/options.html`),
    { timeout: 10000 },
  );
  assert.equal(shown?.length, 1, 'the settings, open at Lists');
  assert.deepEqual(await inTree(() => window.__rejected), [], 'no unhandled error');
  return { prepared, windowId: shown[0].windowId };
}

// With the Tab-Bat window as the only window left (every browser window saved and closed),
// Firefox opens no tab without a normal window ("An unexpected error occurred"), so the
// settings open in a window of their own.
test(
  'Firefox: the settings open at Lists from the Tab-Bat window alone',
  { timeout: 120000, skip },
  async () => {
    const f = await firefox();
    try {
      await listsFromTreeWindow(f, async () => {
        for (const w of await browser.windows.getAll({ windowTypes: ['normal'] })) {
          await browser.windows.remove(w.id);
        }
      });
    } finally {
      await f.close();
    }
  },
);

// Beside two normal windows, the one used last gets the settings: Firefox's getLastFocused
// gives the Tab-Bat window and getAll lists the oldest window first.
test(
  'Firefox: the settings open at Lists in the normal window used last',
  { timeout: 120000, skip },
  async () => {
    const f = await firefox();
    try {
      const { prepared, windowId } = await listsFromTreeWindow(f, async () => {
        const me = await browser.windows.getCurrent();
        const [first] = await browser.windows.getAll({ windowTypes: ['normal'] });
        await browser.windows.update(first.id, { focused: true });
        await new Promise((r) => setTimeout(r, 300));
        const later = await browser.windows.create({ url: 'about:blank' });
        await browser.windows.update(later.id, { focused: true });
        await new Promise((r) => setTimeout(r, 300));
        await browser.windows.update(me.id, { focused: true });
        return { first: first.id, later: later.id };
      });
      assert.notEqual(prepared.first, prepared.later);
      assert.equal(windowId, prepared.later, 'the window used last, not the oldest');
    } finally {
      await f.close();
    }
  },
);

// The search across the settings pages: it finds what only Firefox has, and the keys bring the
// focus to the setting, in a section that was shut.
test(
  'Firefox: the settings search finds the container setting and gives it the focus',
  { timeout: 120000, skip },
  async () => {
    const f = await firefox();
    try {
      const page = await f.extensionPage('options.html#data');
      await page.waitForSelector('[role="search"] input');
      await page.focus('[role="search"] input');
      await page.keyboard.type('container');
      assert.ok(
        await waitFor(() =>
          page.evaluate(() =>
            document
              .querySelector('[role="option"][aria-selected="true"] .name')
              ?.textContent.includes('Firefox container'),
          ),
        ),
        'the first match',
      );
      await page.keyboard.press('Enter');
      const seen = await waitFor(() =>
        page.evaluate(() => {
          const element = document.activeElement;
          const { top, bottom } = element.getBoundingClientRect();
          return (
            element.type === 'checkbox' && {
              page: element.closest('[data-page]').dataset.page,
              text: element.closest('label').textContent,
              inView: bottom > top && top >= 0 && bottom <= innerHeight,
            }
          );
        }),
      );
      assert.equal(seen?.page, 'settings');
      assert.match(seen.text, /Firefox container/);
      assert.ok(seen.inView, 'in view');
      assert.deepEqual(await f.pageErrors(), []);
    } finally {
      await f.close();
    }
  },
);
