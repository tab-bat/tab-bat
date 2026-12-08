/* global chrome -- code run in the extension pages */
// The toolbar icon's badge: "!" while the sync needs attention (on by default), the number of
// open tabs when switched on (private windows count, as Tab-Bat shows them), the "!" before
// the count. While "!" shows, the icon's tooltip names the place with the problem. Both are
// read back from the browser (`action.getBadgeText`, `action.getTitle`).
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
const title = () => s.run(() => chrome.action.getTitle({}));
const titleIs = async (wanted) => {
  const shown = await waitFor(async () => (await title()) === wanted, { soft: true });
  assert.equal(shown ? wanted : await title(), wanted);
};
const titleMatches = async (wanted) => {
  const shown = await waitFor(async () => wanted.test(await title()), { soft: true });
  assert.match(shown ? await title() : String(await title()), wanted);
};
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
    // No storage location, the count off: nothing, the usual tooltip.
    await badgeIs('');
    const usual = await s.run(() => chrome.i18n.getMessage('actionTitle'));
    await titleIs(usual);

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
    // The round the new setup starts writes its own problem (no key yet, no place named);
    // after it, the status as the test has it.
    await waitFor(
      async () => {
        const { syncStatus } = await s.storage(['syncStatus']);
        return syncStatus?.error === 'no-key' && !syncStatus.syncing;
      },
      { soft: true },
    );
    await s.setStorage({
      syncStatus: { error: 'no-access', errors: { webdav: 'no-access' }, failedAt: Date.now() },
    });
    // The tooltip says what the sync icon in the Tab-Bat window says: the place by its kind
    // (never its address), what failed and since when. In German, set in Tab-Bat: Chrome on
    // Linux (CI) ignores the test browser's `--lang=de` and speaks English.
    await s.setStorage({ language: 'de' });
    await titleMatches(
      /^Problem beim Abgleich\.\nWebDAV: Letzter Versuch um \S.* fehlgeschlagen: Tab-Bat darf auf diese Adresse nicht zugreifen\.[^\n]*$/,
    );
    await s.setStorage({ badgeSync: false });
    await badgeIs(String(start));
    await titleIs(usual);
    await s.setStorage({ badgeSync: true });
    await badgeIs('!');
    await s.setStorage({
      syncStatus: {
        error: 'no-access',
        errors: { webdav: 'no-access', lists: 'list-packs' },
        failedAt: Date.now(),
      },
    });
    // A second problem joins the first, each on its own line.
    await titleMatches(/^Problem beim Abgleich\.\nWebDAV: Letzter Versuch .+\nListen: [^\n]+$/);
    assert.ok(!(await title()).includes('127.0.0.1'));
    // In the language set in Tab-Bat; no hint about the click.
    await s.setStorage({ language: 'en' });
    await titleMatches(/^Sync problem\.\nWebDAV: Last attempt failed at .+\nLists: [^\n]+$/);
    assert.doesNotMatch(await title(), /click/i);
    await s.setStorage({ language: 'browser' });

    // No storage location any more: no "!"; the count switched off: nothing.
    await s.setStorage({ sync: { ...unreachable, target: 'off', connected: [] } });
    await badgeIs(String(start));
    await titleIs(usual);
    await s.setStorage({ badgeTabs: false });
    await badgeIs('');
    assert.deepEqual(s.errors, []);
  },
);
