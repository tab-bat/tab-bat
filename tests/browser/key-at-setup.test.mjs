// Connecting a storage location in the settings, as a user does (#158): the first device
// connects an empty Tab-Bat server and is told that it made the key, and where it is shown
// again; a second device connecting the same server is asked for the key right there, with
// where to find it, refuses a wrong one and syncs with the right one. The same for WebDAV,
// where joining with a comparison code is offered beside the key field.
//
// A server used with a passphrase asks for that passphrase in its own section, on a device
// with no other storage location too; a device that takes the server's key there brings its
// other storage locations along: one with other devices' files keeps its key and says so.
//
// The access to the addresses is in the manifest of the test copy: headless Chrome cannot
// answer the browser's question. Not with a local folder: its picker cannot be answered
// headless either.
// covers: src/lib/sync/connect.ts, src/lib/sync/place-key.ts, src/lib/sync/join.ts
// covers: src/entrypoints/options/SyncSettings.svelte
// covers: src/entrypoints/options/ServerSettings.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
let b;
let c;
/** A second server and folder, used with a passphrase. */
let server2;
let dav2;
let d;
let e;
const PASSPHRASE = 'the passphrase of D';
/** The key the first device made, as it showed it. */
let made;

async function device(name) {
  const s = await launch({
    profile: tempDir(`profile-${name}`),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  await s.setStorage({
    language: 'en',
    sync: {
      target: 'off',
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: name,
      encryption: 'key',
    },
  });
  await s.closeViews();
  s.name = name;
  return s;
}

before(async () => {
  server = await tabBatServer();
  dav = await davFolder();
  a = await device('Device A');
  b = await device('Device B');
  c = await device('Device C');
  server2 = await tabBatServer();
  dav2 = await davFolder();
  d = await device('Device D');
  e = await device('Device E');
});
after(async () => {
  await a?.close();
  await b?.close();
  await c?.close();
  await d?.close();
  await e?.close();
  await server?.stop();
  await dav?.close();
  await server2?.stop();
  await dav2?.close();
  removeTempDirs();
});

const textOf = (page, selector) =>
  page.$eval(selector, (element) => element.textContent?.trim() ?? '').catch(() => '');

/** The settings at a section, with the browser's errors collected. */
async function settingsAt(s, section) {
  const page = await s.browser.newPage();
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(error.message));
  await page.goto(`${s.base}/options.html#${section}`);
  return page;
}

/** Fills in the Tab-Bat server and connects (on this computer: no question about http://). */
async function connectServer(page, to = server) {
  await page.type('#server input[type="url"]', to.url);
  await page.type('#server input[autocomplete="off"]', to.token);
  await (await page.waitForSelector('#server ::-p-text(Save and connect)')).click();
}

const SHOW_KEY_PATH =
  'Settings → Data and devices → Storage location → Key that encrypts the storage location → “Show key”';

test(
  'a storage location in use asks for its key while connecting',
  { timeout: 180000 },
  async (t) => {
    await t.test('an empty server: the first device makes the key and says so', async () => {
      const page = await settingsAt(a, 'server');
      await connectServer(page);
      const box = await page.waitForSelector('#server .code code', { timeout: 15000 });
      made = await box.evaluate((code) => code.textContent?.trim());
      assert.match(made, /^TBK-/);
      const said = await textOf(page, '#server .code p');
      assert.match(said, /was empty, so this device made its key/);
      assert.ok(said.includes(SHOW_KEY_PATH), said);
      // Its round puts the key check there and syncs.
      await a.send({
        type: 'import',
        data: backupOf([{ id: 'w', name: 'From A', tabs: [{ id: 't', url: 'https://a.test/' }] }]),
      });
      assert.ok(await rounds([a], 'server', 20000), 'A syncs with the server');
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    await t.test('"Show key" on the first device shows the same key', async () => {
      const page = await settingsAt(a, 'sync-key');
      await (await page.waitForSelector('#sync-key ::-p-text(Show key)')).click();
      await page.waitForSelector('#sync-key .code code');
      assert.equal(await textOf(page, '#sync-key .code code'), made);
      await page.close();
    });

    await t.test(
      'a second device: asked for the key right there, a wrong one refused',
      async () => {
        const page = await settingsAt(b, 'server');
        await connectServer(page);
        const asked = await serverSays(page, 'already used by other devices');
        assert.ok(asked.includes(SHOW_KEY_PATH), asked);
        // No new key for a server in use, and the field for its key has the focus.
        assert.equal(await page.$('#server ::-p-text(Make a new key)'), null);
        assert.equal(
          await page.evaluate(() => document.activeElement?.getAttribute('placeholder')),
          'TBK-…',
        );
        // One letter off: another key, which does not fit.
        const at = made.length - 3;
        const wrong = made.slice(0, at) + (made[at] === 'A' ? 'B' : 'A') + made.slice(at + 1);
        await page.type('#server input[placeholder="TBK-…"]', wrong);
        await (await page.waitForSelector('#server ::-p-text(Use this key)')).click();
        assert.ok(
          await waitFor(async () =>
            (await textOf(page, '#server-message')).startsWith('That key does not fit'),
          ),
          'a wrong key is refused',
        );
        assert.ok((await textOf(page, '#server-message')).includes(SHOW_KEY_PATH));
        assert.deepEqual(page.errors, []);
        await page.close();
      },
    );

    await t.test('with the right key the second device syncs', async () => {
      const page = await settingsAt(b, 'server');
      const field = await page.waitForSelector('#server input[placeholder="TBK-…"]');
      await field.type(made);
      await (await page.waitForSelector('#server ::-p-text(Use this key)')).click();
      assert.ok(
        await waitFor(async () => (await textOf(page, '#server-message')).startsWith('Key saved')),
        'the key is taken',
      );
      const listOfA = (await a.storage('lists')).lists?.[0]?.id;
      assert.ok(listOfA, 'A has a list');
      assert.ok(
        await waitFor(
          async () => {
            await rounds([a, b], 'server');
            return ((await b.storage('lists')).lists ?? []).some((l) => l.id === listOfA);
          },
          { timeout: 30000, every: 600 },
        ),
        'B knows the list of A',
      );
      const { syncStatus } = await b.storage('syncStatus');
      assert.equal(syncStatus?.errors?.server, undefined, JSON.stringify(syncStatus));
      await page.close();
    });

    await t.test(
      'WebDAV in use: the key asked for at WebDAV, joining offered beside it',
      async () => {
        // A connects WebDAV with its key: the folder gets A's key check.
        const first = await settingsAt(a, 'sync-webdav');
        await first.type('#sync-webdav input[type="url"]', dav.url);
        await (await first.waitForSelector('#sync-webdav ::-p-text(Save and connect)')).click();
        assert.ok(
          await waitFor(async () =>
            (await textOf(first, '#webdav-message')).startsWith('Connected'),
          ),
          'A is connected',
        );
        await first.close();

        const page = await settingsAt(c, 'sync-webdav');
        await page.type('#sync-webdav input[type="url"]', dav.url);
        await (await page.waitForSelector('#sync-webdav ::-p-text(Save and connect)')).click();
        const asked = await waitFor(
          async () => {
            const text = await textOf(page, '#webdav-message');
            return text.includes('already used by other devices') ? text : undefined;
          },
          { timeout: 15000 },
        );
        assert.ok(asked, 'says that the folder is in use');
        assert.ok(asked.includes('let one of those devices confirm this one'), asked);
        assert.ok(asked.includes(SHOW_KEY_PATH), asked);
        assert.ok(
          await page.$('#sync-webdav ::-p-text(Let another device confirm this one instead)'),
          'joining is offered there',
        );
        await page.type('#sync-webdav .place-key input', made);
        await (await page.waitForSelector('#sync-webdav ::-p-text(Save key)')).click();
        assert.ok(
          await waitFor(async () =>
            (await textOf(page, '#webdav-message')).startsWith('Key saved'),
          ),
          'the key is taken',
        );
        assert.ok(await rounds([c], 'webdav', 20000), 'C syncs with the folder');
        assert.deepEqual(page.errors, []);
        await page.close();
      },
    );
  },
);

/** The server's key box when it asks for a passphrase (the token field is a password too). */
const SERVER_PASSPHRASE = '#server input[autocomplete="current-password"]';

/**
 * Waits for the server section's message to contain `part`; returns the message. Long enough
 * for a machine running other test files too (15 s once were not); the error says what stood
 * there instead.
 */
async function serverSays(page, part, timeout = 45000) {
  let text;
  try {
    return await waitFor(
      async () => {
        text = await textOf(page, '#server-message');
        return text.includes(part) ? text : undefined;
      },
      { timeout },
    );
  } catch (error) {
    throw new Error(`the server section says "${text}", not "${part}"`, { cause: error });
  }
}

test(
  'a server used with a passphrase, and the other locations follow its key',
  { timeout: 180000 },
  async (t) => {
    await t.test('D sets up a folder with a passphrase, then the server with it', async () => {
      const key = await settingsAt(d, 'sync-key');
      await (await key.waitForSelector('#sync-key ::-p-text(With a passphrase)')).click();
      await key.waitForSelector('#sync-key input[autocomplete="new-password"]');
      const fields = await key.$$('#sync-key input[autocomplete="new-password"]');
      assert.equal(fields.length, 2);
      for (const field of fields) await field.type(PASSPHRASE);
      await key.type('#sync-webdav input[type="url"]', dav2.url);
      await (await key.waitForSelector('#sync-webdav ::-p-text(Save and connect)')).click();
      assert.ok(
        await waitFor(async () =>
          (await textOf(key, '#webdav-message')).includes('encrypted with your passphrase'),
        ),
        'the empty folder takes the passphrase',
      );
      assert.deepEqual(key.errors, []);
      await key.close();

      const page = await settingsAt(d, 'server');
      await connectServer(page, server2);
      assert.ok(await serverSays(page, 'Connected to the server'), 'D is connected');
      await d.send({
        type: 'import',
        data: backupOf([{ id: 'w', name: 'From D', tabs: [{ id: 't', url: 'https://d.test/' }] }]),
      });
      // Its round puts its key check on the server and syncs.
      assert.ok(await rounds([d], 'server', 20000), 'D syncs with the server');
      const { syncStatus } = await d.storage('syncStatus');
      assert.equal(syncStatus?.errors?.server, undefined, JSON.stringify(syncStatus));
      // The next device asks for the passphrase by it.
      const check = await fetch(`${server2.url}/v1/files/keycheck.json`, {
        headers: { Authorization: `Bearer ${server2.token}` },
      });
      assert.equal(check.status, 200, 'the server has a key check');
      assert.equal((await check.json()).kind, 'passphrase');
      await page.close();
    });

    await t.test('E, with no other storage location, is asked for the passphrase', async () => {
      const page = await settingsAt(e, 'server');
      await connectServer(page, server2);
      const asked = await serverSays(page, 'encrypted with their passphrase');
      assert.ok(asked, 'says that the server uses a passphrase');
      assert.equal(await page.$('#server ::-p-text(Make a new key)'), null);
      assert.equal(await page.$('#server input[placeholder="TBK-…"]'), null);
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute('autocomplete')),
        'current-password',
      );
      const field = await page.waitForSelector(SERVER_PASSPHRASE);
      await field.type('not the passphrase');
      await (await page.waitForSelector('#server ::-p-text(Use this key)')).click();
      assert.ok(await serverSays(page, 'That key does not fit'), 'a wrong one is refused');
      await field.click({ count: 3 });
      await field.type(PASSPHRASE);
      await (await page.waitForSelector('#server ::-p-text(Use this key)')).click();
      assert.ok(await serverSays(page, 'Key saved'), 'the passphrase is taken');
      assert.equal((await e.storage('sync')).sync?.encryption, 'passphrase');
      const listOfD = (await d.storage('lists')).lists?.[0]?.id;
      assert.ok(listOfD, 'D has a list');
      assert.ok(
        await waitFor(
          async () => {
            await rounds([d, e], 'server');
            return ((await e.storage('lists')).lists ?? []).some((l) => l.id === listOfD);
          },
          { timeout: 30000, every: 600 },
        ),
        'E knows the list of D',
      );
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    await t.test(
      "C takes the server's passphrase; its WebDAV with A's files keeps A's key and says so",
      async () => {
        const davCheck = () => readFileSync(join(dav.folder, 'Tab-Bat', 'keycheck.json'), 'utf8');
        const before = davCheck();
        const page = await settingsAt(c, 'server');
        await connectServer(page, server2);
        assert.ok(
          await serverSays(page, 'not with this device’s key'),
          'says that the server uses another key than this device',
        );
        await (await page.waitForSelector(SERVER_PASSPHRASE)).type(PASSPHRASE);
        await (await page.waitForSelector('#server ::-p-text(Use this key)')).click();
        // Its WebDAV uses the key it has: asked before that one is replaced.
        const replace = await page.waitForSelector('dialog[open] button.btn-danger');
        assert.match(await textOf(page, 'dialog[open]'), /Replace this device’s key\?/);
        await replace.click();
        const said = await serverSays(page, 'Other devices’ files with another key are here');
        assert.ok(said, 'says that WebDAV keeps its key');
        assert.ok(said.includes('WebDAV'), said);
        // WebDAV is left as it is: nothing of A's becomes unreadable.
        assert.equal(davCheck(), before);
        assert.equal((await c.storage('sync')).sync?.encryption, 'passphrase');
        assert.ok(await rounds([c], 'server', 20000), 'C syncs with the server');
        const { syncStatus } = await c.storage('syncStatus');
        assert.equal(syncStatus?.errors?.server, undefined, JSON.stringify(syncStatus));
        assert.deepEqual(page.errors, []);
        await page.close();
      },
    );
  },
);
