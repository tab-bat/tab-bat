/* global chrome -- code run in the extension pages */
// The toolbar icon's badge: "!" while the sync needs attention (on by default), the number of
// open tabs when switched on (private windows count, as Tab-Bat shows them), the "!" before
// the count. The badge is read back from the browser (`action.getBadgeText`).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir, waitFor } from './lib.mjs';

let s;
let pages;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const badge = () => s.run(() => chrome.action.getBadgeText({}));
const badgeIs = async (wanted) => {
  const shown = await waitFor(async () => (await badge()) === wanted, { soft: true });
  assert.equal(shown ? wanted : await badge(), wanted);
};
/** A storage location that cannot be reached: its rounds fail, as the status says. */
const unreachable = {
  target: 'webdav',
  connected: ['webdav'],
  url: 'http://127.0.0.1:9/',
  user: '',
  password: '',
  folder: 'Tab-Bat',
  machineName: '',
  encryption: 'key',
};

test(
  'the badge: "!" for the sync, the open tabs when switched on, "!" first',
  { timeout: 120000 },
  async () => {
    // No storage location, the count off: nothing.
    await badgeIs('');

    await s.setStorage({ badgeTabs: true });
    const start = Number(await waitFor(async () => (/^\d+$/.test(await badge()) ? badge() : '')));
    assert.ok(start > 0, `the open tabs are counted (${start})`);

    // A new tab and a tab in a private window count; closed, they go again.
    const tab = await s.run((url) => chrome.tabs.create({ url }).then((t) => t.id), pages.url('a'));
    await badgeIs(String(start + 1));
    const privateId = await s.run(
      (url) => chrome.windows.create({ url, incognito: true }).then((w) => w.id),
      pages.url('b'),
    );
    await badgeIs(String(start + 2));
    await s.run((id) => chrome.windows.remove(id), privateId);
    await s.run((id) => chrome.tabs.remove(id), tab);
    await badgeIs(String(start));

    // The sync needs attention: "!" before the count; switched off, the count again.
    await s.setStorage({
      sync: unreachable,
      syncStatus: { error: 'no-access', errors: { webdav: 'no-access' }, failedAt: Date.now() },
    });
    await badgeIs('!');
    await s.setStorage({ badgeSync: false });
    await badgeIs(String(start));
    await s.setStorage({ badgeSync: true });
    await badgeIs('!');

    // No storage location any more: no "!"; the count switched off: nothing.
    await s.setStorage({ sync: { ...unreachable, target: 'off', connected: [] } });
    await badgeIs(String(start));
    await s.setStorage({ badgeTabs: false });
    await badgeIs('');
    assert.deepEqual(s.errors, []);
  },
);
