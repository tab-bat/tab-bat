// After a crash of the computer one database may be older than the others: Firefox keeps each
// in a file of its own. Between two starts, with a Tab-Bat server, the file of the tree's
// database is put back to before a window that had gone out. The window is there again with
// its tab, stays there over the next rounds, and a new device gets it from the server.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  backupOf,
  descendants,
  filesBelow,
  removeTempDirs,
  rounds,
  roundsEnded,
  tabBatServer,
  tempDir,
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

const skip = firefoxSkip();
let server;
let s;
let b;
let profile;
let extension;

before(async () => {
  if (skip) return;
  requireFirefox();
  server = await tabBatServer();
  profile = firefoxProfile();
  extension = firefoxExtensionCopy();
});
after(async () => {
  await s?.close();
  await b?.close();
  await server?.stop();
  removeTempDirs();
});

const start = (at) => launchFirefox({ profile: at, extension, prefs: GRANT_WITHOUT_PROMPT });

async function connect(session, name) {
  await session.grant({
    origins: ['http://127.0.0.1/*'],
    data_collection: ['browsingActivity'],
  });
  await session.setStorage({
    sync: {
      target: 'off',
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: name,
      encryption: 'none',
    },
    rooms: { server: { url: server.url, token: server.token, enabled: true } },
  });
}
const importWindow = (session, name) =>
  session.send({
    type: 'import',
    data: backupOf([
      { id: `w-${name}`, name, tabs: [{ id: `t-${name}`, url: `https://${name}.example.com/` }] },
    ]),
  });
const windowOf = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
const tabsOf = (nodes, name) =>
  descendants(nodes, windowOf(nodes, name).id).filter((n) => n.type === 'tab').length;
const listsOf = async (session) => (await session.storage('lists')).lists ?? [];

/** The file of the tree's database in the profile; Firefox has ended. */
function treeFile() {
  const files = filesBelow(profile).filter(
    (file) => file.includes('moz-extension') && file.endsWith('.sqlite'),
  );
  const found = files.filter((file) => {
    const db = new DatabaseSync(file);
    try {
      return db.prepare('SELECT name FROM database').get()?.name === 'tab-bat';
    } finally {
      db.close();
    }
  });
  assert.equal(found.length, 1, 'one file holds the tree');
  return found[0];
}

test('Firefox: the tree’s database older than the rest', { timeout: 240000, skip }, async (t) => {
  const kept = join(tempDir('before'), 'tree.sqlite');
  let list;

  await t.test('two windows go out, the second after the copy of the file', async () => {
    s = await start(profile);
    await connect(s, 'A');
    await importWindow(s, 'one');
    assert.ok(await waitFor(async () => windowOf(await s.nodes(), 'one')));
    assert.ok(await rounds([s], 'server', 30000));
    list = await waitFor(async () => (await listsOf(s)).find((l) => l.id !== 'main'), {
      timeout: 30000,
    });
    await roundsEnded([s], 'server', 1);
    await s.quit();
    copyFileSync(treeFile(), kept);

    s = await start(profile);
    await importWindow(s, 'two');
    assert.ok(await waitFor(async () => windowOf(await s.nodes(), 'two')));
    await roundsEnded([s], 'server', 2);
    await s.quit();
  });

  await t.test('the older file in its place: the window is there with its tab', async () => {
    const file = treeFile();
    for (const part of ['-wal', '-shm']) rmSync(file + part, { force: true });
    copyFileSync(kept, file);
    s = await start(profile);
    assert.ok(await waitFor(async () => windowOf(await s.nodes(), 'two')), 'brought back');
    await roundsEnded([s], 'server', 2);
    for (const name of ['one', 'two']) {
      assert.equal(tabsOf(await s.nodes(), name), 1, `${name} with its tab`);
    }
    const log = JSON.stringify(await s.diagnostics());
    assert.match(log, /crash-brought-back/, 'from the sync record, at the start');
  });

  await t.test('a new device gets both from the server', async () => {
    b = await start(firefoxProfile());
    await connect(b, 'B');
    await waitFor(async () => (await listsOf(b)).some((l) => l.id === list.id), {
      timeout: 30000,
    });
    await b.ask({ type: 'lists-status', listId: list.id, status: 'active' });
    await waitFor(
      async () => {
        const nodes = await b.nodes();
        return windowOf(nodes, 'one') && windowOf(nodes, 'two');
      },
      { timeout: 30000 },
    );
    assert.equal(tabsOf(await b.nodes(), 'two'), 1);
  });
});
