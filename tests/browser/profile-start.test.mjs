/* global chrome -- code run in the extension pages and the service worker */
// Browser starts with this profile's name shown. The toolbar icon with the letter was drawn in
// the service worker at every start, and there `measureText` sometimes never returned at a
// browser start: the start never finished, the Tab-Bat window did not open, and Chrome later
// reported the extension as crashed (about 1 start in 3). Now a page draws the icon and stores
// it; the worker only sets it, after its start, and no page measures text either (the letter
// is an SVG image). Each start here must finish (the Tab-Bat window opens), the worker and the
// Tab-Bat window must answer, and the stored icon must be set.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';

const STARTS = 5;
const WORK = { show: true, name: 'Work', color: 'red' };
let s;

after(async () => {
  await s?.close();
  removeTempDirs();
});

/** Whether the worker answers within a few seconds (a stuck worker never does). */
async function answers(session) {
  return Promise.race([
    session.inWorker(() => 1 + 1).then((value) => value === 2),
    sleep(10000).then(() => false),
  ]);
}

test(
  'browser starts with the profile shown: each start finishes and sets the icon',
  { timeout: 60000 + STARTS * 60000 },
  async (t) => {
    const profile = tempDir('profile');
    const extension = extensionCopy();
    s = await launch({ profile, extension });
    await s.setStorage({ language: 'en', profile: WORK });
    // A page draws the icon for the worker: here the settings, where the name is switched on.
    const settings = await s.browser.newPage();
    await settings.goto(`${s.base}/options.html`);
    await waitFor(async () => (await s.storage(['profileIcon'])).profileIcon !== undefined);
    const stored = (await s.storage(['profileIcon'])).profileIcon;
    assert.equal(stored.mark.letter, 'W');
    assert.deepEqual(Object.keys(stored.pixels), ['16', '32']);
    await waitFor(() =>
      s.run(() => chrome.storage.session.get('profileIconMarked').then((v) => v.profileIconMarked)),
    );
    await s.inWorker(() => chrome.storage.local.set({ autostart: true }));
    await s.close();
    s = undefined;

    for (let start = 1; start <= STARTS; start++) {
      await t.test(`start ${start}`, async () => {
        try {
          s = await launch({ profile, extension, restore: true, asStarted: true });
          assert.ok(await answers(s), 'the worker answers');
          // The start finished: the session is matched and the Tab-Bat window is open.
          await waitFor(
            () =>
              s.inWorker(() =>
                chrome.storage.session
                  .get(['browserSessionSeen', 'treeWindowId'])
                  .then((v) => v.browserSessionSeen === true && v.treeWindowId !== undefined),
              ),
            { timeout: 20000 },
          );
          // The icon with the letter is set: its flag is written right before it, by this
          // worker (the session's storage is empty at a browser start).
          await waitFor(() =>
            s.inWorker(() =>
              chrome.storage.session.get('profileIconMarked').then((v) => v.profileIconMarked),
            ),
          );
          assert.ok(await answers(s), 'the worker still answers');
          // The Tab-Bat window answers too: it draws its page icon with the letter, and the
          // toolbar icon when none fits, so it must not freeze either.
          const tree = `${s.base}/tree.html`;
          const target = s.extensionPages().find((page) => page.url().startsWith(tree));
          assert.ok(target, 'the Tab-Bat window is open');
          const page = await target.page();
          // Its id is known before its page is loaded: the title is empty, then without the name.
          const titled = await Promise.race([
            waitFor(() => page.evaluate(() => /^Tab-Bat · Work · /.test(document.title))),
            sleep(10000).then(() => undefined),
          ]);
          assert.ok(titled, 'the Tab-Bat window answers, with the name in its title');
          await waitFor(async () =>
            (
              await page.evaluate(() =>
                document.querySelector('link[rel="icon"]')?.getAttribute('href'),
              )
            )?.startsWith('data:image/png;base64,'),
          );
          assert.ok(
            !(await s.diagnostics()).some((entry) => entry.kind === 'toolbar-icon-error'),
            'no failed write of the icon',
          );
          assert.deepEqual(s.errors, []);
        } finally {
          // Also after a failure: the next start needs the profile.
          await s?.close();
          s = undefined;
        }
      });
    }
  },
);
