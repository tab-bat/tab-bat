// Forgetting storage locations in the settings, as a user does (#172): WebDAV with the
// button in its section, then the Tab-Bat server with "Forget all storage locations …" and
// the key along. After a reload nothing of them is left in the settings or the storage of
// this device, the lists here are as they were, nothing in the storage locations is gone, and
// connecting the server again works as on a new device: it asks for the key.
//
// The access to the addresses is in the manifest of the test copy (headless Chrome cannot
// answer the browser's question), so giving it back is not seen here: unit-tested.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  backupOf,
  davFolder,
  extensionCopy,
  launch,
  removeTempDirs,
  rounds,
  tabBatServer,
  tempDir,
  waitFor,
} from './lib.mjs';

let server;
let dav;
let a;
/** The key as the settings showed it before it went. */
let shownKey;
/** The ids of this device's entries before anything was forgotten. */
let entriesBefore;

before(async () => {
  server = await tabBatServer();
  dav = await davFolder();
  a = await launch({
    profile: tempDir('profile-forget'),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  await a.setStorage({
    language: 'en',
    sync: {
      target: 'off',
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: 'Device A',
      encryption: 'key',
    },
  });
  await a.closeViews();
});
after(async () => {
  await a?.close();
  await server?.stop();
  await dav?.close();
  removeTempDirs();
});

const textOf = (page, selector) =>
  page.$eval(selector, (element) => element.textContent?.trim() ?? '').catch(() => '');

async function settingsAt(section) {
  const page = await a.browser.newPage();
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(error.message));
  await page.goto(`${a.base}/options.html#${section}`);
  return page;
}

/** The question asked now: its title, whether its action is red with the focus on cancel. */
async function question(page) {
  const title = await page.waitForSelector('dialog[open] #ask-title');
  const action = await page.waitForSelector('dialog[open] button[type="submit"]');
  return {
    title: await title.evaluate((h) => h.textContent?.trim()),
    text: await textOf(page, 'dialog[open] #ask-text'),
    red: await action.evaluate((b) => b.classList.contains('btn-danger')),
    cancelFocused: await page.evaluate(
      () => document.activeElement?.textContent?.trim() === 'Cancel',
    ),
    confirm: () => action.click(),
  };
}

/**
 * The saved entries of this device (the settings pages this test opens are open tabs and come
 * and go), as id, name or address: what forgetting must leave as it is.
 */
async function savedEntries() {
  return (await a.nodes())
    .filter((node) => node.type !== 'root' && !node.chromeTabId && !node.chromeWindowId)
    .map((node) => `${node.id} ${node.name ?? node.url ?? node.title ?? ''}`)
    .sort();
}

/** The buttons of the page whose text is `text`. */
const buttons = (page, text) =>
  page.$$eval(
    'button',
    (all, wanted) => all.filter((b) => b.textContent?.trim() === wanted).length,
    text,
  );

/** Everything of this device that could keep something of a storage location, as text. */
async function everythingKept() {
  return JSON.stringify(await a.storage()) + JSON.stringify(await a.allIndexedDb());
}

test('storage locations forgotten on this device', { timeout: 240000 }, async (t) => {
  await t.test('connected: the Tab-Bat server makes the key, WebDAV takes it', async () => {
    const page = await settingsAt('server');
    await page.type('#server input[type="url"]', server.url);
    await page.type('#server input[autocomplete="off"]', server.token);
    await (await page.waitForSelector('#server ::-p-text(Save and connect)')).click();
    await page.waitForSelector('#server .code code', { timeout: 15000 });
    await a.send({
      type: 'import',
      data: backupOf([{ id: 'w', name: 'From A', tabs: [{ id: 't', url: 'https://a.test/' }] }]),
    });
    assert.ok(await rounds([a], 'server', 20000), 'A syncs with the server');
    await page.close();

    const davPage = await settingsAt('sync-webdav');
    await davPage.type('#sync-webdav input[type="url"]', dav.url);
    await davPage.type('#sync-webdav input[autocomplete="username"]', 'anna');
    await davPage.type('#sync-webdav input[autocomplete="current-password"]', 'dav-secret-pw');
    await (await davPage.waitForSelector('#sync-webdav ::-p-text(Save and connect)')).click();
    assert.ok(
      await waitFor(async () => (await textOf(davPage, '#webdav-message')).startsWith('Connected')),
      'WebDAV is connected',
    );
    assert.ok(await rounds([a], 'webdav', 20000), 'A syncs with WebDAV');
    assert.ok(existsSync(join(dav.folder, 'Tab-Bat', 'keycheck.json')));
    entriesBefore = await savedEntries();
    assert.ok(
      entriesBefore.some((entry) => entry.endsWith('From A')),
      entriesBefore.join(', '),
    );
    assert.deepEqual(davPage.errors, []);
    await davPage.close();
  });

  await t.test('WebDAV forgotten with the button in its section', async () => {
    const page = await settingsAt('sync-webdav');
    const button = await page.waitForSelector(
      '#sync-webdav ::-p-text(Forget this storage location …)',
    );
    assert.ok(await button.evaluate((b) => b.classList.contains('btn-danger')), 'red');
    await button.click();
    const asked = await question(page);
    assert.equal(
      asked.title,
      'Forget WebDAV (127.0.0.1:' + new URL(dav.url).port + ') on this device?',
    );
    assert.ok(asked.text.includes('Nothing is deleted in the storage location itself'), asked.text);
    assert.ok(asked.red, 'the action is red');
    assert.ok(asked.cancelFocused, 'the focus is on cancel');
    await asked.confirm();
    assert.ok(
      await waitFor(async () =>
        (await textOf(page, '#webdav-message')).includes('is forgotten on this device'),
      ),
      'says it is forgotten',
    );
    // At once, without a reload: the fields are empty, the button gone.
    assert.equal(await page.$eval('#sync-webdav input[type="url"]', (i) => i.value), '');
    assert.equal(await buttons(page, 'Forget this storage location …'), 0);
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await t.test(
    'the server forgotten with "Forget all", the key shown first and taken along',
    async () => {
      const page = await settingsAt('forget-places');
      const box = await page.waitForSelector(
        '#forget-places ::-p-text(Also remove the key from this device)',
      );
      await box.click();
      const code = await page.waitForSelector('#forget-places .key code');
      shownKey = await code.evaluate((c) => c.textContent?.trim());
      assert.match(shownKey, /^TBK-/);
      assert.ok((await textOf(page, '#forget-places .warning')).startsWith('Without the key'));
      await (
        await page.waitForSelector('#forget-places ::-p-text(Forget all storage locations …)')
      ).click();
      const asked = await question(page);
      assert.equal(asked.title, 'Forget all storage locations on this device?');
      assert.ok(asked.text.includes('Tab-Bat server (127.0.0.1:'), asked.text);
      assert.ok(!asked.text.includes('WebDAV'), 'WebDAV is forgotten already');
      assert.ok(asked.text.includes('The key is removed from this device too'), asked.text);
      assert.ok(asked.red);
      await asked.confirm();
      assert.ok(
        await waitFor(async () =>
          (await textOf(page, '#forget-places .message')).startsWith(
            'All storage locations and the key are forgotten',
          ),
        ),
        'says it is done',
      );
      assert.deepEqual(page.errors, []);
      await page.close();
    },
  );

  await t.test(
    'after a reload nothing of them is left; the lists here and there stay',
    async () => {
      const page = await settingsAt('sync');
      await page.reload();
      await page.waitForSelector('#sync');
      // The sections, and the lines of "Where your backups are".
      const overview = await textOf(page, '.overview');
      assert.ok(!overview.includes('WebDAV') && !overview.includes('Tab-Bat server'), overview);
      assert.equal(await buttons(page, 'Forget this storage location …'), 0);
      // The settings and storage of this device.
      const { sync, rooms, syncStatus } = await a.storage(['sync', 'rooms', 'syncStatus']);
      assert.equal(sync.url, '');
      assert.equal(sync.user, '');
      assert.equal(sync.password, '');
      assert.deepEqual(sync.connected, []);
      assert.equal(sync.target, 'off');
      assert.equal(sync.machineName, 'Device A');
      assert.deepEqual(rooms, {});
      // A round may have run since: it says nothing about the forgotten ones.
      for (const place of ['webdav', 'server']) {
        assert.equal(syncStatus?.places?.[place], undefined, JSON.stringify(syncStatus));
        assert.equal(syncStatus?.errors?.[place], undefined, JSON.stringify(syncStatus));
      }
      const kept = await everythingKept();
      for (const secret of [dav.url, server.url, server.token, 'dav-secret-pw', 'anna']) {
        assert.ok(!kept.includes(secret), `nothing of ${secret.slice(0, 12)}… is kept`);
      }
      const databases = await a.allIndexedDb();
      // The lists' records no longer know how far they read or sent there.
      const records = databases['tab-bat-lists/records'] ?? '';
      assert.ok(records.length > 2, 'the lists have records');
      assert.doesNotMatch(records, /"(webdav|server)":/);
      const keys = databases['tab-bat-sync/keys'];
      assert.equal(keys, '[]', 'the key and its key check are gone');
      // The lists on this device are as they were.
      assert.deepEqual(await savedEntries(), entriesBefore);
      // Nothing deleted in the storage locations.
      assert.ok(existsSync(join(dav.folder, 'Tab-Bat', 'keycheck.json')));
      assert.deepEqual(page.errors, []);
      await page.close();
    },
  );

  await t.test('connecting the server again asks for the key, as on a new device', async () => {
    const page = await settingsAt('server');
    await page.type('#server input[type="url"]', server.url);
    await page.type('#server input[autocomplete="off"]', server.token);
    await (await page.waitForSelector('#server ::-p-text(Save and connect)')).click();
    assert.ok(
      await waitFor(
        async () =>
          (await textOf(page, '#server-message')).includes('already used by other devices'),
        { timeout: 15000 },
      ),
      'the key is asked for',
    );
    await (await page.waitForSelector('#server input[placeholder="TBK-…"]')).type(shownKey);
    await (await page.waitForSelector('#server ::-p-text(Use this key)')).click();
    assert.ok(
      await waitFor(async () => (await textOf(page, '#server-message')).startsWith('Key saved')),
      'the key is taken',
    );
    assert.ok(await rounds([a], 'server', 20000), 'A syncs with the server again');
    assert.deepEqual(await savedEntries(), entriesBefore);
    assert.deepEqual(page.errors, []);
    await page.close();
  });
});
