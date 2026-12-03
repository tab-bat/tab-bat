/* global chrome -- code run in the extension page */
// A setup code carries the access to WebDAV and to the Tab-Bat server: device A, with both
// set up, makes a code with the access; device B, new, takes it over with the real buttons,
// gets both, and syncs with the server. The preview names both and never shows a secret.
// The access to the addresses is in the manifest of the test copy: headless Chrome cannot
// answer a question, but the request must still come in the click.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  davFolder,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  rounds,
  tabBatServer,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let dav;
let server;
let a;
let b;

const PASSWORD = 'setup-test-pass';

async function device(name) {
  const s = await launch({
    profile: tempDir(`profile-${name}`),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  await s.setStorage({ language: 'en' });
  await s.closeViews();
  s.name = name;
  return s;
}

before(async () => {
  pages = await pageServer();
  dav = await davFolder();
  server = await tabBatServer();
  a = await device('Device A');
  b = await device('Device B');
  await a.setStorage({
    sync: {
      webdav: true,
      target: 'webdav',
      connected: ['webdav'],
      url: dav.url,
      user: 'test',
      password: 'dav-test-password',
      folder: 'Tab-Bat',
      machineName: 'Device A',
      encryption: 'none',
    },
    rooms: { server: { url: server.url, token: server.token, enabled: true } },
  });
});
after(async () => {
  await a?.close();
  await b?.close();
  await server?.stop();
  await dav?.close();
  await pages?.close();
  removeTempDirs();
});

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
async function fill(page, selector, value) {
  await page.waitForSelector(selector);
  await page.evaluate(
    (sel, text) => {
      const field = document.querySelector(sel);
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    },
    selector,
    value,
  );
}

const windowNamed = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);

test(
  'a setup code brings WebDAV and the Tab-Bat server to a new device',
  { timeout: 180000 },
  async () => {
    // A: the code, with the access, through the real buttons; the clipboard is caught.
    const out = await a.extensionPage('options.html#transfer-out');
    await out.evaluate(() => {
      navigator.clipboard.writeText = async (text) => void (window.__code = text);
    });
    await click(
      out,
      'Include the access to the storage locations (address, login or token, key), encrypted with a password',
    );
    await fill(out, '#transfer-out input[autocomplete="new-password"]', PASSWORD);
    await out.evaluate((password) => {
      const fields = document.querySelectorAll('#transfer-out input[autocomplete="new-password"]');
      fields[1].value = password;
      fields[1].dispatchEvent(new Event('input', { bubbles: true }));
    }, PASSWORD);
    await click(out, 'Copy setup code');
    const code = await waitFor(() => out.evaluate(() => window.__code));
    assert.match(code ?? '', /^TBS1-/, 'a setup code');
    await out.close();

    // B: pasted, checked, unlocked.
    const inPage = await b.extensionPage('options.html#transfer-in');
    const errors = [];
    inPage.on('pageerror', (error) => errors.push(error.message));
    await fill(inPage, '#transfer-in textarea', code);
    await click(inPage, 'Check');
    await fill(inPage, '#transfer-in input[autocomplete="current-password"]', PASSWORD);
    await click(inPage, 'Unlock');
    const preview = await waitFor(async () => {
      const text = await inPage.evaluate(
        () => document.querySelector('#transfer-in .preview')?.textContent ?? '',
      );
      return text.includes('unlocked') ? text : undefined;
    });
    assert.ok(preview, 'the access is unlocked');
    assert.ok(preview.includes(dav.url), `the preview names WebDAV: ${preview}`);
    assert.ok(preview.includes(`Tab-Bat server ${server.url}`), `and the server: ${preview}`);
    assert.ok(!preview.includes(server.token), 'never the token');
    assert.ok(!preview.includes('dav-test-password'), 'never the WebDAV password');

    await click(inPage, 'Take over');
    const message = await waitFor(
      async () => {
        const text = await inPage.evaluate(
          () => document.querySelector('#transfer-in .message')?.textContent.trim() ?? '',
        );
        return text || undefined;
      },
      { timeout: 20000 },
    );
    assert.match(message ?? '', /Taken over, storage locations included/);
    assert.deepEqual(errors, []);
    await inPage.close();

    // Both set up on B, the server with its token, the WebDAV with its login.
    const stored = await b.storage(['rooms', 'sync']);
    assert.deepEqual(stored.rooms, {
      server: { url: server.url, token: server.token, enabled: true },
    });
    assert.equal(stored.sync.url, dav.url);
    assert.equal(stored.sync.password, 'dav-test-password');
    assert.deepEqual(stored.sync.connected, ['webdav']);
    assert.notEqual(stored.sync.machineName, 'Device A', 'nothing of A about the device');

    // And B syncs with the server: a window of A arrives through it.
    const url = pages.url('from-a');
    await a.send({
      type: 'import',
      data: backupOf([{ id: 'w', name: 'From A', tabs: [{ id: 't', url }] }]),
    });
    await waitFor(async () => windowNamed(await a.nodes(), 'From A'));
    const lists = await waitFor(
      async () => {
        await rounds([a], 'server');
        const now = (await a.storage('lists')).lists;
        return now && !now.some((l) => l.id === 'main') ? now : undefined;
      },
      { timeout: 30000 },
    );
    assert.ok(lists, 'the first list of A has an id of its own');
    const known = await waitFor(
      async () => {
        await rounds([a, b], 'server');
        return ((await b.storage('lists')).lists ?? []).some((l) => l.id === lists[0].id);
      },
      { timeout: 30000, every: 600 },
    );
    assert.ok(known, 'B knows the list of A through the server');
    const { listStatus = {} } = await b.storage('listStatus');
    await b.setStorage({ listStatus: { ...listStatus, [lists[0].id]: 'active' } });
    const arrived = await waitFor(
      async () => {
        await rounds([a, b], 'server');
        return windowNamed(await b.nodes(), 'From A');
      },
      { timeout: 30000, every: 600 },
    );
    assert.ok(
      arrived,
      `arrived on B (status: ${JSON.stringify((await b.storage('syncStatus')).syncStatus)})`,
    );
  },
);

// Settings with the page text search on: the access to all pages is asked for in the click on
// "Take over". B's copy has no access to all pages, and headless Chrome cannot answer the
// prompt, so the page's request answers "refused" as a user would; whether the browser holds
// the access is asked of the real browser. Refused, the search stays off and is named; the
// other settings are taken over.
test(
  'a setup code with the page text search asks for its access, refused it stays off',
  {
    timeout: 60000,
  },
  async () => {
    await a.setStorage({ searchPageText: true, motion: 'off' });
    const out = await a.extensionPage('options.html#transfer-out');
    await out.evaluate(() => {
      navigator.clipboard.writeText = async (text) => void (window.__code = text);
    });
    await click(out, 'Copy setup code');
    const code = await waitFor(() => out.evaluate(() => window.__code));
    assert.match(code ?? '', /^TBS1-/, 'a setup code');
    await out.close();

    const before = await b.storage(['searchPageText', 'motion']);
    assert.notEqual(before.searchPageText, true, 'off on B before');
    const inPage = await b.extensionPage('options.html#transfer-in');
    const errors = [];
    inPage.on('pageerror', (error) => errors.push(error.message));
    await inPage.evaluate(() => {
      window.__asked = [];
      chrome.permissions.request = (access) => {
        window.__asked.push({ access, inClick: navigator.userActivation.isActive });
        return Promise.resolve(false);
      };
    });
    await fill(inPage, '#transfer-in textarea', code);
    await click(inPage, 'Check');
    const preview = await waitFor(async () => {
      const text = await inPage.evaluate(
        () => document.querySelector('#transfer-in .preview')?.textContent ?? '',
      );
      return text.includes('Take over') ? text : undefined;
    });
    assert.match(
      preview ?? '',
      /the browser asks for the access needed by “Also search the text of pages”/,
    );
    await click(inPage, 'Take over');
    const message = await waitFor(
      async () => {
        const text = await inPage.evaluate(
          () => document.querySelector('#transfer-in .message')?.textContent.trim() ?? '',
        );
        return text || undefined;
      },
      { timeout: 20000 },
    );
    assert.match(message ?? '', /^Taken over\. Left out, .*“Also search the text of pages”/);
    const asked = await inPage.evaluate(() => window.__asked);
    assert.deepEqual(asked, [
      { access: { origins: ['<all_urls>'], permissions: ['scripting'] }, inClick: true },
    ]);
    assert.deepEqual(errors, []);
    await inPage.close();
    const after = await b.storage(['searchPageText', 'motion']);
    assert.equal(after.searchPageText, before.searchPageText, 'the page search as it was');
    assert.equal(after.motion, 'off', 'the rest taken over');
  },
);
