/* global chrome -- code run in the service worker */
// Chrome with Incognito forced (every window is a private one), set in the test profile's own
// preferences: a saved window of a normal list opens as one of the private windows, its entry
// stays saved, and nothing opened there is stored. Opened again, the same window comes to the
// front. Chrome shows no page of an extension in such a window, Tab-Bat's tree neither, so the
// window opens with the browser start and then from the address bar, and all is read in the
// worker. Firefox has no counterpart: in its permanent private browsing Tab-Bat has no database.
// covers: src/lib/background/browser-actions/opening.ts, src/lib/background/private-windows-controller.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const profile = tempDir('profile');
const extension = extensionCopy();

before(async () => {
  pages = await pageServer();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The browser's windows with pages of the test: number, kind and addresses. */
const windows = () =>
  s.inWorker(
    (origin) =>
      chrome.windows.getAll({ populate: true }).then((all) =>
        all
          .map((w) => ({
            id: w.id,
            incognito: w.incognito,
            urls: w.tabs.map((x) => x.url || x.pendingUrl || ''),
          }))
          .filter((w) => w.urls.some((url) => url.startsWith(origin))),
      ),
    new URL(pages.url('x')).origin,
  );

/** The entries in the database, read in the worker. */
const stored = () =>
  s.inWorker(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('tab-bat');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction('nodes').objectStore('nodes').getAll();
          request.onsuccess = () => {
            open.result.close();
            resolve(request.result);
          };
          request.onerror = () => reject(request.error);
        };
      }),
  );

/** The private windows' entries, which only the session's memory holds. */
const inSession = () => s.inWorker(() => chrome.storage.session.get().then(JSON.stringify));

test(
  'Chrome with Incognito forced: a saved window opens privately and stays saved',
  { timeout: 180000 },
  async () => {
    const urls = ['one', 'two'].map((name) => pages.url(name));
    s = await launch({ profile, extension });
    await s.send({
      type: 'import',
      target: 'keep',
      data: backupOf([
        { id: 'w', name: 'Forced', tabs: urls.map((url, i) => ({ id: `t${i}`, url })) },
      ]),
    });
    const saved = await waitFor(async () => (await s.nodes()).find((n) => n.name === 'Forced'));
    await s.send({ type: 'set-open-at-start', nodeIds: [saved.id], on: true });
    const entry = async () => (await stored()).find((n) => n.id === saved.id);
    assert.ok(await waitFor(async () => (await entry()).openAtStart === true));
    await s.setStorage({ autostart: true });
    await s.close();
    const file = join(profile, 'Default', 'Preferences');
    const prefs = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...prefs, incognito: { mode_availability: 2 } }));

    s = await launch({ profile, extension, asStarted: true });
    const opened = await waitFor(
      async () => {
        const [window] = await windows();
        return window?.urls.length === 2 ? window : undefined;
      },
      { timeout: 30000 },
    );
    assert.equal(opened.incognito, true, 'the browser made a private window');
    assert.deepEqual(opened.urls, urls, 'with both tabs');

    const secret = pages.url('afterwards');
    await s.inWorker(
      (windowId, url) => chrome.tabs.create({ windowId, url }).then(() => undefined),
      opened.id,
      secret,
    );
    assert.ok(
      await waitFor(async () => (await inSession()).includes('afterwards')),
      'a page opened there is with the private windows',
    );
    assert.ok(!JSON.stringify(await stored()).includes('afterwards'), 'and not stored');
    assert.equal((await entry()).chromeWindowId, null, 'the entry stays saved');

    // Picked in the address bar: opened again. The tab closed meanwhile comes back in the same
    // window, which shows that it was done (a headless Chrome tells no window in front).
    await s.inWorker(
      (windowId, url) =>
        chrome.tabs
          .query({ windowId })
          .then((tabs) => chrome.tabs.remove(tabs.find((x) => x.url === url).id)),
      opened.id,
      urls[1],
    );
    await s.inWorker((text) => {
      chrome.omnibox.onInputEntered.dispatch(text, 'currentTab');
    }, `Forced #tb:${saved.id}`);
    const now = await waitFor(async () => {
      const all = await windows();
      return all.some((w) => w.urls.includes(urls[1])) ? all : undefined;
    });
    assert.deepEqual(
      now.map((w) => w.id),
      [opened.id],
      'no second window',
    );
    assert.equal(now[0].urls.length, 3, 'and no tab twice');
  },
);
