/* global chrome -- code run in the extension pages */
// Firefox smoke flow: the test Firefox with the Firefox build as a temporary add-on (see
// firefox.mjs). A window and tab appear in the tree, a private window leaves no trace, and
// after a restart the tree is still there. Skipped without a test Firefox in `.browsers/`.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { pageServer, readable, removeTempDirs, waitFor } from './lib.mjs';
import { firefoxExtensionCopy, firefoxPath, firefoxProfile, launchFirefox } from './firefox.mjs';

let pages;
let s;
const plain = `normal${randomBytes(6).toString('hex')}`;
const secret = `secret${randomBytes(6).toString('hex')}`;

after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Everything the extension stores in IndexedDB and `storage.local`, as text per place. */
async function everything() {
  const places = { ...(await s.allIndexedDb()) };
  places['storage.local'] = JSON.stringify(await s.storage());
  return Object.fromEntries(Object.entries(places).map(([k, v]) => [k, readable(v)]));
}
const placesWith = (places, text) => Object.keys(places).filter((k) => places[k].includes(text));

/** What the background sent to the tree view port so far, as one text. */
let seen = '';
async function viewSaw(text) {
  return waitFor(async () => {
    seen += JSON.stringify(await s.messages());
    return seen.includes(text);
  });
}

test(
  'Firefox: window and tab in the tree, a private window leaves no trace, a restart keeps the tree',
  { timeout: 240000, skip: firefoxPath() ? false : 'no test Firefox: npm run browsers:install' },
  async (t) => {
    pages = await pageServer();
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    assert.equal(
      await s.run(() => chrome.extension.isAllowedIncognitoAccess()),
      true,
      'may run in private windows',
    );
    // A port as the tree view's, from the start: what the view is told.
    await s.send({ type: 'ping' });

    await t.test('a new window and its tab appear in the tree', async () => {
      const windowId = await s.run(
        (url) => chrome.windows.create({ url }).then((w) => w.id),
        pages.url(plain),
      );
      const stored = await waitFor(async () => {
        const nodes = await s.nodes();
        const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
        const tab = nodes.find((n) => n.type === 'tab' && n.url === pages.url(plain));
        return window && tab?.parentId === window.id ? tab : undefined;
      });
      assert.ok(stored, 'stored below its window');
      assert.ok(await viewSaw(plain), 'shown in the tree view');
    });

    await t.test('a private window is shown, but stored nowhere', async () => {
      const privateId = await s.run(
        (url) => chrome.windows.create({ url, incognito: true }).then((w) => w.id),
        pages.url(secret),
      );
      // Seen by Tab-Bat: the tree view shows it.
      assert.ok(await viewSaw(secret), 'the tree view shows the private window');
      await s.run((id) => chrome.windows.remove(id), privateId);
      // Stored after it closed: a backup, the work of the close before it in the queue.
      await s.send({ type: 'backup-now' });
      const places = await waitFor(async () => {
        const now = await everything();
        return placesWith(now, plain).includes('tab-bat/backups') ? now : undefined;
      });
      assert.ok(places, 'the backup holds the normal window (the check sees a leak)');
      assert.ok(placesWith(places, plain).includes('tab-bat/nodes'));
      assert.deepEqual(placesWith(places, secret), [], 'the private address is nowhere');
    });

    // The prompt itself cannot be answered headless; here: Firefox knows the consent, it is
    // not given at install, and the request the settings make (address and consent in one)
    // gets past the check of its shape and stops only for want of a click.
    await t.test(
      'the consent to send browsing activity: not given, asked with the address',
      async () => {
        const consent = { data_collection: ['browsingActivity'] };
        assert.equal(await s.run((c) => chrome.permissions.contains(c), consent), false);
        const all = await s.run(() => chrome.permissions.getAll());
        assert.deepEqual(all.data_collection, [], 'Firefox has the built-in data consent');
        const refused = await s.run(
          (c) =>
            chrome.permissions.request({ origins: ['https://dav.example.com/*'], ...c }).then(
              () => 'granted',
              (error) => String(error?.message ?? error),
            ),
          consent,
        );
        assert.match(refused, /user input/i, 'only the missing click stops it');
      },
    );

    // scripting is optional (Firefox accepts it there): not given at install, and the request
    // of the page search (all pages and scripting in one) stops only for want of a click.
    await t.test(
      'the page search: scripting optional, asked with the access to all pages',
      async () => {
        const access = { origins: ['<all_urls>'], permissions: ['scripting'] };
        assert.equal(
          await s.run(() => chrome.permissions.contains({ permissions: ['scripting'] })),
          false,
        );
        const refused = await s.run(
          (a) =>
            chrome.permissions.request(a).then(
              () => 'granted',
              (error) => String(error?.message ?? error),
            ),
          access,
        );
        assert.match(refused, /user input/i, 'only the missing click stops it');
      },
    );

    await t.test('after a restart the tree is still there, the private window not', async () => {
      await s.close();
      s = await launchFirefox({ profile, extension });
      const kept = await waitFor(async () =>
        (await s.nodes()).find((n) => n.type === 'tab' && n.url === pages.url(plain)),
      );
      assert.ok(kept, 'the tab is still in the tree');
      seen = '';
      await s.send({ type: 'ping' });
      assert.ok(await viewSaw(plain), 'and in the tree view');
      assert.deepEqual(placesWith(await everything(), secret), []);
    });
  },
);
