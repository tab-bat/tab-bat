/* global chrome -- code run in the extension's pages */
// The tree page while the background is away or does not answer (as Chrome can leave it after
// an update of the extension, when the new worker does not start): it says so, keeps what is
// changed meanwhile, and the background does it once it is back. The state is made here: the
// page's connection goes to a name the background does not know, so it stays open and silent.
// covers: src/entrypoints/tree/view-requests.ts, src/entrypoints/tree/tree-client.svelte.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';

let s;
after(async () => {
  await s?.close();
  removeTempDirs();
});

// In the browser's language: `--lang` does not set it on Linux (CI).
const NOT_DONE = /wurde nicht ausgeführt|was not done/;
const NO_ANSWER = /Hintergrund von Tab-Bat antwortet nicht|background of Tab-Bat does not answer/;
const text = (page) => page.evaluate(() => document.querySelector('.floating').innerText);
/** From now on the page's connections reach nobody, until `heard`. */
const unheard = (page) =>
  page.evaluate(() => {
    window.__connect ??= chrome.runtime.connect;
    chrome.runtime.connect = () => window.__connect.call(chrome.runtime, { name: 'nobody' });
  });
const heard = (page) =>
  page.evaluate(() => void (chrome.runtime.connect = window.__connect.bind(chrome.runtime)));

test(
  'Chrome: the tree page with a background that does not answer says so and loses no change',
  { timeout: 120000 },
  async (t) => {
    s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
    const page = await s.extensionPage('tree.html');
    await page.waitForSelector('.row[data-id]');
    const editor = '.row .note-input';
    /** Writes `words` into the note being edited, in place of what it says. */
    const write = async (words) => {
      await page.waitForSelector(editor);
      await page.keyboard.down('Control');
      await page.keyboard.press('a');
      await page.keyboard.up('Control');
      await page.keyboard.type(words);
      await page.keyboard.down('Control');
      await page.keyboard.press('Enter');
      await page.keyboard.up('Control');
      await page.waitForSelector(editor, { hidden: true });
    };
    const noteStored = (words) =>
      waitFor(async () => (await s.nodes()).some((n) => n.type === 'note' && n.text === words), {
        timeout: 10000,
        soft: true,
      });
    await page.focus('.row .main');
    await page.keyboard.press('n');
    await write('before');
    assert.ok(await noteStored('before'), 'a note with the background there');

    await t.test('a change while it is away arrives; the page says that it waits', async () => {
      await unheard(page);
      assert.ok(await s.stopWorker({ mayWake: true }), 'the background stopped');
      // The note was confirmed: nothing to check.
      assert.equal(await text(page), '', 'no message for a change that was done');
      const id = (await s.nodes()).find((n) => n.text === 'before').id;
      await page.bringToFront();
      await page.evaluate((row) => {
        document.querySelector(`.row[data-id="${row}"] .main`).focus();
      }, id);
      await page.keyboard.press('F2');
      await write('meanwhile');
      assert.ok(
        await waitFor(async () => NO_ANSWER.test(await text(page)), { timeout: 15000, soft: true }),
        'the page says that the background does not answer',
      );
      assert.ok(await page.$('.row[data-id]'), 'the tree stays in view');
      // Asserting that nothing arrives: nobody hears the page.
      await sleep(500);
      assert.ok(!(await s.nodes()).some((n) => n.text === 'meanwhile'), 'not stored yet');
      // Asked for over and over, as nothing happens: not done once it is back.
      await page.evaluate(() => document.querySelector('.row .main').focus());
      await page.keyboard.press('Delete');
      for (let i = 0; i < 3; i++) {
        await page.keyboard.down('Control');
        await page.keyboard.press('z');
        await page.keyboard.up('Control');
      }
      for (let i = 0; i < 3; i++) await page.keyboard.press('n');
      const before = await s.nodes();
      await heard(page);
      await s.stopWorker({ mayWake: true });
      assert.ok(await noteStored('meanwhile'), 'the change arrived');
      assert.ok(
        await waitFor(async () => !NO_ANSWER.test(await text(page)), { soft: true }),
        'the message went',
      );
      assert.match(await text(page), NOT_DONE, 'what was not done is said');
      const now = await s.nodes();
      for (const { id: kept } of before)
        assert.ok(
          now.some((n) => n.id === kept),
          'nothing deleted, nothing undone',
        );
      assert.ok(now.filter((n) => n.type === 'note').length <= 2, 'at most one new note');
    });

    await t.test('a page that opens then does not stay empty without a word', async () => {
      await page.evaluateOnNewDocument(() => {
        chrome.runtime.connect = () => {
          throw new Error('no connection');
        };
      });
      await page.reload();
      assert.ok(
        await waitFor(async () => NO_ANSWER.test(await text(page)), { timeout: 20000, soft: true }),
        'the page says that the background does not answer',
      );
    });
    await t.test(
      'a background without its database says why, not that it does not answer',
      async () => {
        await page.close();
        const quiet = await s.quiet();
        await s.page?.close();
        s.page = undefined;
        await s.stopWorker({ mayWake: true });
        // As a newer Tab-Bat leaves it.
        await quiet.evaluate(
          () =>
            new Promise((resolve, reject) => {
              const open = indexedDB.open('tab-bat', 99999);
              open.onsuccess = () => resolve(open.result.close());
              open.onerror = () => reject(open.error);
            }),
        );
        await s.stopWorker({ mayWake: true });
        const tree = await s.extensionPage('tree.html');
        assert.ok(
          await waitFor(async () => /neueres Tab-Bat|newer Tab-Bat/.test(await text(tree)), {
            soft: true,
          }),
          'the page says why there is no tree',
        );
        // Asserting that the other message does not come: it would after 10 s.
        await sleep(11000);
        assert.doesNotMatch(await text(tree), NO_ANSWER);
      },
    );
    assert.deepEqual(s.errors, []);
  },
);
