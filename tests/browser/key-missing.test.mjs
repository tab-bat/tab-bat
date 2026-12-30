// A storage location with encrypted files whose key check is missing, in the settings as a
// user sees it: connecting WebDAV says so and writes nothing; with the files gone, "Try again"
// connects and shows the key made; a new key for all devices is refused while the location
// cannot be written, and nothing changes; then it goes there and is shown. "Start over" with
// that location names the list that goes on the other devices too.
//
// The access to the address is in the manifest of the test copy: headless Chrome cannot
// answer the browser's question.
// covers: src/lib/sync/place-sealed.ts, src/lib/sync/new-key.ts, src/lib/sync/keystore.ts
// covers: src/entrypoints/options/SyncSettings.svelte
// covers: src/entrypoints/options/parts/StartOver.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  backupOf,
  davFolder,
  extensionCopy,
  launch,
  removeTempDirs,
  rounds,
  tempDir,
  waitFor,
} from './lib.mjs';

let dav;
let s;

before(async () => {
  dav = await davFolder();
  s = await launch({
    profile: tempDir('profile-key-missing'),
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
      machineName: 'Device',
      encryption: 'key',
    },
  });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  await dav?.close();
  removeTempDirs();
});

const textOf = (page, selector) =>
  page.$eval(selector, (element) => element.textContent?.trim() ?? '').catch(() => '');

async function settingsAt(section) {
  const page = await s.browser.newPage();
  page.errors = [];
  page.on('pageerror', (error) => page.errors.push(error.message));
  await page.goto(`${s.base}/options.html#${section}`);
  return page;
}
const says = (page, selector, part) =>
  waitFor(async () => (await textOf(page, selector)).includes(part), { timeout: 30000 });

test('encrypted files without their key check', { timeout: 180000 }, async (t) => {
  const place = join(dav.folder, 'Tab-Bat');
  const check = join(place, 'keycheck.json');
  // Sealed with a key this device does not have.
  const sealed = JSON.stringify({ v: 2, iv: 'AAAAAAAAAAAAAAAA', d: 'AAAA' });
  let first;

  await t.test('connecting says so and writes nothing; "Try again" goes on', async () => {
    mkdirSync(join(place, 'devices'), { recursive: true });
    writeFileSync(join(place, 'devices', 'other.json'), sealed);
    const page = await settingsAt('sync-webdav');
    await page.type('#sync-webdav input[type="url"]', dav.url);
    await (await page.waitForSelector('#sync-webdav ::-p-text(Save and connect)')).click();
    assert.ok(await says(page, '#webdav-message', 'keycheck.json'), 'says what is missing');
    assert.deepEqual(readdirSync(place), ['devices']);
    assert.deepEqual((await s.storage('sync')).sync.connected ?? [], []);
    rmSync(join(place, 'devices'), { recursive: true });
    // Another page of the test may have come to the front: a click needs a page that shows.
    await page.bringToFront();
    await (await page.waitForSelector('#sync-webdav ::-p-text(Try again)')).click();
    const box = await page.waitForSelector('#sync-webdav .code code', { timeout: 15000 });
    first = await box.evaluate((code) => code.textContent?.trim());
    assert.match(first, /^TBK-/);
    assert.ok(existsSync(check), 'the key check is there');
    assert.ok(await rounds([s], 'webdav', 20000), 'syncs');
    assert.deepEqual(page.errors, []);
    await page.close();
  });

  await t.test(
    'a new key: nothing changes while the location is away, then it goes there',
    async () => {
      const before = readFileSync(check, 'utf8');
      const page = await settingsAt('sync-key');
      const change = async () => {
        const button = await page.waitForSelector(
          '#sync-key ::-p-text(Create a new key for all devices …)',
        );
        await waitFor(async () => button.evaluate((b) => !b.closest('button').disabled));
        await page.bringToFront();
        await button.click();
        await (await page.waitForSelector('dialog[open] button.btn-danger')).click();
      };
      dav.state.down = true;
      await change();
      assert.ok(
        await waitFor(async () =>
          page.evaluate(() => document.body.innerText.includes('No new key was made')),
        ),
        'says that nothing changed',
      );
      dav.state.down = false;
      assert.equal(readFileSync(check, 'utf8'), before);
      await change();
      const code = await waitFor(async () => {
        const text = await textOf(page, '#sync-key .code code');
        return text.startsWith('TBK-') ? text : undefined;
      });
      assert.notEqual(code, first);
      assert.ok(await waitFor(async () => readFileSync(check, 'utf8') !== before), 'the new check');
      assert.ok(await rounds([s], 'webdav', 20000), 'syncs with the new key');
      const { syncStatus } = await s.storage('syncStatus');
      assert.deepEqual(syncStatus?.errors ?? {}, {}, JSON.stringify(syncStatus));
      assert.deepEqual(page.errors, []);
      await page.close();
    },
  );

  await t.test('"Start over" names the list, and says when it is done', async () => {
    await s.send({
      type: 'import',
      data: backupOf([{ id: 'w', name: 'Mine', tabs: [{ id: 't', url: 'https://a.test/' }] }]),
    });
    const page = await settingsAt('start-over');
    await (await page.waitForSelector('#start-over .btn-danger')).click();
    const confirm = await page.waitForSelector('dialog[open] button.btn-danger');
    // The first list takes the device's name in the first round it goes out with, which can be
    // over by now or not.
    assert.match(
      await textOf(page, 'dialog[open]'),
      /other devices, in the list: “(Device|My list|Meine Liste)”/,
    );
    await confirm.click();
    assert.ok(await says(page, '#start-over [role="status"]', 'Deleted.'), 'says it is done');
    assert.deepEqual(page.errors, []);
    await page.close();
  });
});
