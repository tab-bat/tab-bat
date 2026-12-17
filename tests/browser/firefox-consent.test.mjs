/* global chrome -- code run in the extension pages */
// Firefox's consent to send "browsing activity" (decision 0015): without it nothing goes to a
// WebDAV or Tab-Bat server location. Both run here on this computer (as in the Chrome sync
// tests), the server behind a line that counts requests. With the consent the rounds run;
// taken back (as in about:addons) both pause with the "no consent" message, nothing is sent
// and nothing is deleted; given again, both resume and what was held back arrives.
// The access to the addresses and the consent are asked for in one click, as the settings do
// when connecting, and granted without the prompt (`GRANT_WITHOUT_PROMPT`, see firefox.mjs).
// Not in the test profile: Tab-Bat gives back at the start what no setting needs yet.
// The access is asked for as Tab-Bat asks for it, without the servers' ports: Firefox lists an
// origin with a port as granted but lets no request through with it (the last test below).
// covers: src/lib/permissions.ts, src/lib/sync/webdav.ts, src/lib/sync/sync-state.ts
// covers: src/entrypoints/options/SyncSettings.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  backupOf,
  davFolder,
  filesBelow,
  pageServer,
  readable,
  removeTempDirs,
  rounds,
  slowProxy,
  tabBatServer,
  waitFor,
} from './lib.mjs';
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
let line;
let s;
const skip = firefoxSkip();
const CONSENT = { data_collection: ['browsingActivity'] };
const before1 = `before${randomBytes(6).toString('hex')}`;
const held = `held${randomBytes(6).toString('hex')}`;

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  dav = await davFolder();
  server = await tabBatServer();
  line = await slowProxy(server.url);
  s = await launchFirefox({
    profile: firefoxProfile(),
    extension: firefoxExtensionCopy(),
    prefs: GRANT_WITHOUT_PROMPT,
  });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await line?.close();
  await server?.stop();
  await dav?.close();
  await pages?.close();
  removeTempDirs();
});

const consentGiven = () => s.run((c) => chrome.permissions.contains(c), CONSENT);
const folderText = () =>
  readable(
    filesBelow(dav.folder)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n'),
  );
/** What the server keeps (its SQLite file and the log beside it), unpacked. */
const serverText = () =>
  readable(
    ['', '-wal']
      .filter((end) => existsSync(server.data + end))
      .map((end) => readFileSync(server.data + end).toString('latin1'))
      .join(' '),
  );
const status = async () => (await s.storage('syncStatus')).syncStatus ?? {};

/** A saved window with one tab at this address, waited for in the tree. */
async function saved(name) {
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([{ id: name, name, tabs: [{ id: `${name}-t`, url: pages.url(name) }] }]),
  });
  assert.ok(await waitFor(async () => (await s.nodes()).some((n) => n.name === name)));
}

test(
  'Firefox: the consent to send browsing activity pauses and resumes WebDAV and the server',
  { timeout: 180000, skip },
  async (t) => {
    await t.test('given in a click, both locations sync', async () => {
      assert.equal(await consentGiven(), false, 'not given at install');
      await s.setStorage({
        sync: {
          webdav: true,
          target: 'webdav',
          connected: ['webdav'],
          url: dav.url,
          user: 'test',
          password: 'test',
          folder: 'Tab-Bat',
          machineName: 'Firefox',
          encryption: 'none',
        },
        rooms: { server: { url: line.url, token: server.token, enabled: true } },
      });
      // As Tab-Bat asks for them: the host without the servers' ports.
      assert.equal(await s.grant({ origins: ['http://127.0.0.1/*'], ...CONSENT }), true);
      assert.equal(await consentGiven(), true);
      await saved(before1);
      const synced = await waitFor(
        async () => {
          await rounds([s], 'webdav');
          await rounds([s], 'server');
          return folderText().includes(before1) && serverText().includes(before1);
        },
        { timeout: 40000, every: 500 },
      );
      assert.ok(synced, `both have the window (status: ${JSON.stringify(await status())})`);
    });

    await t.test('taken back, both pause with the message and nothing is sent', async () => {
      assert.equal(await s.run((c) => chrome.permissions.remove(c), CONSENT), true);
      assert.equal(await consentGiven(), false);
      const paused = await waitFor(
        async () => {
          await s.send({ type: 'sync-now' });
          const errors = (await status()).errors ?? {};
          return errors.webdav === 'no-consent' && errors.server === 'no-consent' ? errors : false;
        },
        { timeout: 20000, every: 500 },
      );
      assert.ok(paused, `both paused (status: ${JSON.stringify(await status())})`);
      // Counted from here: a round of the step before may still have been under way.
      const davRequests = dav.state.requests;
      const serverRequests = line.state.requests;
      const serverUpgrades = line.state.upgrades;
      await saved(held);
      // Rounds that end (a newer failure time) without sending: the positive sign that one ran.
      for (let i = 0; i < 2; i++) {
        const since = (await status()).failedAt ?? 0;
        await s.send({ type: 'sync-now' });
        const ended = await waitFor(async () => ((await status()).failedAt ?? 0) > since, {
          timeout: 15000,
          every: 200,
        });
        assert.ok(ended, `round ${i + 1} ended`);
      }
      const errors = (await status()).errors ?? {};
      assert.equal(errors.webdav, 'no-consent', 'still paused');
      assert.equal(errors.server, 'no-consent');
      assert.equal(dav.state.requests, davRequests, 'no request to WebDAV');
      assert.equal(line.state.requests, serverRequests, 'no request to the server');
      // Nor over the live connection: none opened again, and none left open.
      assert.equal(line.state.upgrades, serverUpgrades, 'no live connection opened');
      // A socket closed on the browser's side may take a moment to be noticed here.
      await waitFor(async () => line.live() === 0);
      assert.ok(!folderText().includes(held), 'the new window is not in the folder');
      assert.ok(!serverText().includes(held), 'nor on the server');
      assert.ok(folderText().includes(before1), 'nothing was deleted in the folder');
      assert.ok(serverText().includes(before1), 'nor on the server');

      // The settings say why, and where to allow it again.
      const settings = await s.extensionPage('options.html#sync');
      const said = await waitFor(() =>
        settings.evaluate(() =>
          document.body.innerText.includes(
            'Firefox does not let Tab-Bat share “browsing activity”',
          ),
        ),
      );
      assert.ok(said, 'the settings show the "no consent" message');
      assert.ok(
        await settings.evaluate(() => document.body.innerText.includes('about:addons')),
        'with the way back in about:addons',
      );
      await settings.close();
    });

    await t.test('given again, both resume and the held window arrives', async () => {
      assert.equal(await s.grant(CONSENT), true);
      const resumed = await waitFor(
        async () => {
          await rounds([s], 'webdav');
          await rounds([s], 'server');
          return folderText().includes(held) && serverText().includes(held);
        },
        { timeout: 40000, every: 500 },
      );
      assert.ok(resumed, `both have the held window (status: ${JSON.stringify(await status())})`);
      const errors = (await status()).errors ?? {};
      assert.equal(errors.webdav, undefined, 'no problem left with WebDAV');
      assert.equal(errors.server, undefined, 'nor with the server');
    });

    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);

// Firefox grants an origin with a port (`http://127.0.0.1:20915/*`) and lists it, but lets no
// request through with it; one without the port matches every port and does. Tab-Bat asks for
// the one without; an earlier version asked for the one with the port, which an existing install
// may still hold alone: the sync names it, and connecting again in the settings (the click asks
// for the address as Tab-Bat does now) lets the window through.
test(
  'Firefox: a WebDAV address with a port syncs with the access Tab-Bat asks for',
  { timeout: 120000, skip },
  async () => {
    const folder = await davFolder();
    const other = await launchFirefox({
      profile: firefoxProfile(),
      extension: firefoxExtensionCopy(),
      prefs: GRANT_WITHOUT_PROMPT,
    });
    try {
      await other.setStorage({
        language: 'en',
        sync: {
          webdav: true,
          target: 'webdav',
          connected: ['webdav'],
          url: folder.url,
          user: 'test',
          password: 'test',
          folder: 'Tab-Bat',
          machineName: 'Firefox',
          encryption: 'none',
        },
      });
      const statusOf = async () => (await other.storage('syncStatus')).syncStatus ?? {};
      const withPort = `${new URL(folder.url).origin}/*`;
      assert.notEqual(withPort, 'http://127.0.0.1/*', 'the address has a port');
      // As an earlier version asked for it: with the port.
      assert.equal(await other.grant({ origins: [withPort], ...CONSENT }), true);
      const propfind = (url) =>
        fetch(url, { method: 'PROPFIND', headers: { Depth: '0' } }).then(
          (response) => response.status,
          (error) => String(error.message),
        );
      assert.notEqual(await other.run(propfind, folder.url), 207, 'Firefox blocks it');
      const named = await waitFor(
        async () => {
          await other.send({ type: 'sync-now' });
          return (await statusOf()).errors?.webdav === 'no-access-port';
        },
        { timeout: 20000, every: 500 },
      );
      assert.ok(named, `named (status: ${JSON.stringify(await statusOf())})`);

      const page = await other.extensionPage('options.html#sync-webdav');
      const said = await waitFor(() =>
        page.evaluate(() =>
          document.body.innerText.includes('Firefox lets no request through to this address'),
        ),
      );
      assert.ok(said, 'the settings say why, and what to do');
      await (await page.waitForSelector('#sync-webdav ::-p-text(Save and connect)')).click();
      const granted = await waitFor(async () =>
        (await other.run(() => chrome.permissions.getAll())).origins.includes('http://127.0.0.1/*'),
      );
      assert.ok(granted, 'connecting asked for the address without its port');
      assert.equal(await other.run(propfind, folder.url), 207, 'which Firefox lets through');
      await page.close();

      const name = `port${randomBytes(6).toString('hex')}`;
      await other.send({
        type: 'import',
        target: 'keep',
        data: backupOf([{ id: name, name, tabs: [{ id: `${name}-t`, url: pages.url(name) }] }]),
      });
      // A round that ended: the window is in the folder before the round that wrote it has
      // written its status, which until then still names the earlier missing access.
      const synced = await waitFor(
        async () => {
          if (!(await rounds([other], 'webdav'))) return false;
          return readable(
            filesBelow(folder.folder)
              .map((f) => readFileSync(f, 'utf8'))
              .join(' '),
          ).includes(name);
        },
        { timeout: 40000, every: 500 },
      );
      assert.ok(synced, `the window arrives (status: ${JSON.stringify(await statusOf())})`);
      assert.equal((await statusOf()).errors?.webdav, undefined, 'no problem left');
      assert.deepEqual(await other.pageErrors(), [], 'no errors in the pages');
    } finally {
      await other.close();
      await folder.close();
    }
  },
);
