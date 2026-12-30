// ⋯ → "Backup from a storage location …" (#127): one device syncs with a Tab-Bat server and
// a WebDAV folder (without a key: making one is the settings' part, and opening with a key is
// tested in the component test); each holds its daily backup. After deleting
// everything, the dialog lists both storage locations with this device's backup, and "Add"
// brings the window back from the server, and again from WebDAV after another delete. With
// the keyboard only, as a user without a mouse would.
//
// The access to the addresses is in the manifest of the test copy: headless Chrome cannot
// answer the browser's question. Not with a local folder: its picker cannot be answered
// headless.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  davFolder,
  extensionCopy,
  filesBelow,
  launch,
  removeTempDirs,
  rounds,
  sleep,
  tabBatServer,
  tempDir,
  waitFor,
} from './lib.mjs';

let server;
let dav;
let s;

const kept = (nodes) => nodes.some((n) => n.type === 'window' && n.name === 'Kept');

before(async () => {
  server = await tabBatServer();
  dav = await davFolder();
  s = await launch({
    profile: tempDir('profile'),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  // The window first: the first round with a storage location writes the daily backup.
  await s.send({
    type: 'import',
    data: backupOf([
      { id: 'w', name: 'Kept', tabs: [{ id: 't', url: 'https://kept.example.com/' }] },
    ]),
  });
  assert.ok(await waitFor(async () => kept(await s.nodes())), 'the window is there');
  await s.setStorage({
    language: 'en',
    sync: {
      target: 'webdav',
      connected: ['webdav'],
      url: dav.url,
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: 'Laptop',
      encryption: 'none',
    },
    rooms: { server: { url: server.url, token: server.token, enabled: true } },
  });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  await server?.stop();
  await dav?.close();
  removeTempDirs();
});

test(
  'a daily backup of a storage location comes back with "Add"',
  { timeout: 180000 },
  async () => {
    // A round with each storage location: the first one wrote the daily backup.
    assert.ok(await rounds([s], 'server', 30000), 'a round with the server');
    assert.ok(await rounds([s], 'webdav', 30000), 'a round with WebDAV');
    assert.ok(
      filesBelow(dav.folder).some((file) =>
        /backups[\\/][^\\/]+[\\/][\d-]+T[\d-]+Z\.json$/.test(file),
      ),
      'WebDAV holds the daily backup',
    );

    await s.control();
    const tree = await s.browser.newPage();
    tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
    await tree.setViewport({ width: 500, height: 700 });
    await tree.goto(`${s.base}/tree.html`);
    await tree.waitForSelector('.tree .row');
    const open = 'dialog[aria-labelledby="location-backups-title"][open]';

    /** The backup of one storage location added with the keyboard; first everything gone. */
    async function addFrom(region, clear = true) {
      if (clear) {
        await s.send({ type: 'clear-all' });
        assert.ok(await waitFor(async () => !kept(await s.nodes())), 'everything deleted');
      }

      await tree.focus('.menu-button');
      await tree.keyboard.press('Enter');
      const entry = await tree.waitForSelector(
        '.menu-items ::-p-text(Backup from a storage location …)',
      );
      await entry.focus();
      await tree.keyboard.press('Enter');
      await tree.waitForSelector(open);
      // The storage location's part of the list, by its heading, and this device's backup in it.
      const add = await tree.waitForFunction(
        (sel, name) =>
          [...document.querySelectorAll(`${sel} section`)]
            .find((part) => part.querySelector('h3')?.textContent.startsWith(name))
            ?.querySelector('button[aria-label^="Add the backup of Laptop (this device) from"]'),
        { timeout: 30000 },
        open,
        region,
      );
      await add.focus();
      await tree.keyboard.press('Enter');
      assert.ok(
        await waitFor(() => tree.evaluate((sel) => !document.querySelector(sel), open)),
        'the dialog closes',
      );
      assert.ok(await waitFor(async () => kept(await s.nodes()), { timeout: 20000 }), region);
    }

    await addFrom('Tab-Bat server');
    await addFrom('WebDAV');
    // Once more, with the window there: not added twice.
    await addFrom('Tab-Bat server', false);
    // A fixed wait: what is asserted below is that no second window comes.
    await sleep(1500);

    // Both storage locations listed, each with this device; nothing else said wrong.
    await tree.focus('.menu-button');
    await tree.keyboard.press('Enter');
    await (
      await tree.waitForSelector('.menu-items ::-p-text(Backup from a storage location …)')
    ).click();
    await tree.waitForSelector(`${open} button[aria-label^="Add the backup"]`, { timeout: 30000 });
    const regions = await tree.$$eval(`${open} section h3`, (heads) =>
      heads.map((head) => head.textContent.trim()),
    );
    assert.deepEqual(regions, [
      'WebDAV (127.0.0.1:' + new URL(dav.url).port + ')',
      `Tab-Bat server (127.0.0.1:${new URL(server.url).port})`,
    ]);
    assert.equal(await tree.$(`${open} .problem`), null, 'no storage location failed');
    // One window, not two: adding again only fills in what the window lacks.
    const nodes = await s.nodes();
    const windows = nodes.filter((n) => n.type === 'window' && n.name === 'Kept');
    assert.equal(windows.length, 1);
    assert.equal(nodes.filter((n) => n.url === 'https://kept.example.com/').length, 1);

    // This device uses encryption now; the backup there is still the plain one of before:
    // asked above the list, "Cancel" adds nothing and leaves the list open, "Add backup" adds.
    await s.send({ type: 'clear-all' });
    assert.ok(await waitFor(async () => !kept(await s.nodes())), 'everything deleted');
    const { sync } = await s.storage('sync');
    await s.setStorage({ sync: { ...sync, encryption: 'key' } });
    await tree.bringToFront();
    const ask = 'dialog[aria-labelledby="ask-title"][open]';
    const askFrom = async () => {
      await tree.click(`${open} button[aria-label^="Add the backup of Laptop (this device) from"]`);
      const title = await tree.waitForSelector(`${ask} #ask-title`);
      assert.match(await title.evaluate((el) => el.textContent), /not encrypted/);
    };
    const press = async (label) =>
      (await tree.waitForSelector(`${ask} ::-p-text(${label})`)).click();
    await askFrom();
    await press('Cancel');
    assert.ok(await waitFor(() => tree.evaluate((sel) => !document.querySelector(sel), ask)));
    assert.ok(await tree.$(open), 'the list stays open');
    assert.equal(kept(await s.nodes()), false, 'nothing added');
    await askFrom();
    await press('Add backup');
    assert.ok(await waitFor(async () => kept(await s.nodes()), { timeout: 20000 }), 'added');
    assert.deepEqual(s.errors, []);
  },
);
