/* global chrome -- code run in the extension pages and the service worker */
// This profile's name and color (Settings → The Tab-Bat window → This profile). Off by default:
// the toolbar icon is never written, the Tab-Bat page keeps its title, icon and top. On: the
// title names the profile (also for screen readers), a strip in the color shows the name at the
// top, and the toolbar icon and the page's icon carry the letter in the color. Off again: as
// before, the name and color kept. The page draws the toolbar icon and stores it, the worker
// only sets it. The toolbar icon has no getter, so the worker's `action.setIcon` is watched;
// what the Tab-Bat window reports for its tab (title, icon) is read with `tabs.get`. Whether
// Windows' taskbar takes that icon needs a look at a real screen.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, removeTempDirs, tempDir, waitFor } from './lib.mjs';

let s;
let tree;
const WORK = { show: true, name: 'Work', color: 'red' };
/** The red's colors, as `src/lib/profile.ts` has them. */
const RED = { icon: [0xe7, 0x60, 0x56], light: 'rgb(187, 37, 27)', dark: 'rgb(240, 157, 151)' };

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  // Every write of the toolbar icon from now on: its sizes and a pixel of the mark at 32 px.
  await s.inWorker(() => {
    globalThis.iconWrites = [];
    const setIcon = chrome.action.setIcon.bind(chrome.action);
    chrome.action.setIcon = (details) => {
      const big = details.imageData?.[32];
      const write = big
        ? {
            sizes: Object.keys(details.imageData),
            mark: [...big.data.slice((3 * 32 + 10) * 4, (3 * 32 + 10) * 4 + 3)],
          }
        : { path: details.path };
      globalThis.iconWrites.push(write);
      const done = setIcon(details);
      done.then(
        () => (write.done = true),
        (error) => (write.done = String(error)),
      );
      return done;
    };
  });
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 600 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.toolbar');
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

const iconWrites = () => s.inWorker(() => globalThis.iconWrites);
/** The session's flag that the toolbar icon may carry the letter. */
const marked = () =>
  s.run(() =>
    chrome.storage.session.get('profileIconMarked').then((stored) => stored.profileIconMarked),
  );
const page = () =>
  tree.evaluate(() => {
    const strip = document.querySelector('.profile');
    return {
      title: document.title,
      icon: document.querySelector('link[rel="icon"]').getAttribute('href'),
      strip: strip?.textContent ?? null,
      stripColor: strip ? getComputedStyle(strip).backgroundColor : null,
      theme: document.documentElement.dataset.theme,
    };
  });

test(
  'this profile: off changes nothing, on marks title, strip and icons, off again as before',
  {
    timeout: 120000,
  },
  async (t) => {
    let before;
    await t.test('off by default: nothing changes', async () => {
      before = await page();
      assert.match(before.title, /^Tab-Bat \S/);
      assert.equal(before.icon, '/icon/32.png');
      assert.equal(before.strip, null);
      assert.equal((await s.storage(['profile'])).profile, undefined);
      // A write that comes later would be the first one below: they go one after another.
      assert.deepEqual(await iconWrites(), []);
    });

    await t.test('on: title, strip, page icon and toolbar icon', async () => {
      await s.setStorage({ profile: WORK });
      const version = before.title.slice('Tab-Bat '.length);
      await waitFor(async () => (await page()).title === `Tab-Bat · Work · ${version}`);
      await waitFor(async () => (await page()).icon.startsWith('data:image/png;base64,'));
      const shown = await page();
      assert.equal(shown.strip, 'Profile: Work');
      assert.equal(shown.stripColor, shown.theme === 'dark' ? RED.dark : RED.light);
      await waitFor(async () => (await iconWrites())[0]?.done !== undefined);
      const [write, ...others] = await iconWrites();
      assert.deepEqual(others, [], 'the only write so far: none came while it was off');
      assert.equal(write.done, true);
      assert.deepEqual(write.sizes, ['16', '32']);
      assert.deepEqual(write.mark, RED.icon, 'the mark in the corner is in the icon color');

      // Screen readers read the page's title with the name.
      const snapshot = await tree.accessibility.snapshot();
      assert.equal(snapshot.name, `Tab-Bat · Work · ${version}`);
    });

    await t.test('what the Tab-Bat window reports for its tab', async () => {
      const reported = await s.run(async (url) => {
        const w = await chrome.windows.create({ type: 'popup', url, focused: false });
        for (let i = 0; i < 50; i++) {
          const [tab] = await chrome.tabs.query({ windowId: w.id });
          if (tab?.status === 'complete' && tab.favIconUrl && tab.title.includes('Work')) {
            await chrome.windows.remove(w.id);
            return { title: tab.title, favIconUrl: tab.favIconUrl.slice(0, 22) };
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        const [tab] = await chrome.tabs.query({ windowId: w.id });
        await chrome.windows.remove(w.id);
        return { title: tab?.title, favIconUrl: tab?.favIconUrl?.slice(0, 22) };
      }, `${s.base}/tree.html`);
      t.diagnostic(`Tab-Bat window reports: ${JSON.stringify(reported)}`);
      assert.match(reported.title, /^Tab-Bat · Work · /);
      assert.equal(reported.favIconUrl, 'data:image/png;base64,');
    });

    await t.test('320 px and a long name: the strip wraps, nothing scrolls sideways', async () => {
      await s.setStorage({ profile: { ...WORK, name: 'Work at the office, second floor, left' } });
      await waitFor(async () => (await page()).strip?.includes('second floor'));
      await tree.setViewport({ width: 320, height: 600 });
      const sideways = await tree.evaluate(
        () => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth,
      );
      assert.ok(sideways <= 0, `the page scrolls ${sideways} px sideways`);
      await tree.setViewport({ width: 500, height: 600 });
    });

    await t.test('forced colors: the strip keeps its name and a line below it', async () => {
      await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }]);
      try {
        const strip = await tree.evaluate(() => {
          const element = document.querySelector('.profile');
          const style = getComputedStyle(element);
          return {
            text: element.innerText,
            line: style.borderBottomStyle,
            height: element.getBoundingClientRect().height,
          };
        });
        assert.match(strip.text, /Work at the office/);
        assert.equal(strip.line, 'solid');
        assert.ok(strip.height > 0);
      } finally {
        await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'none' }]);
      }
    });

    await t.test('off again: as before, the name and color kept', async () => {
      await s.setStorage({ profile: { ...WORK, show: false } });
      await waitFor(async () => (await page()).strip === null);
      await waitFor(async () => (await page()).title === before.title);
      assert.equal((await page()).icon, '/icon/32.png');
      // A longer name with the same letter and color wrote nothing new: the plain icon next.
      await waitFor(async () => (await iconWrites())[1]?.done !== undefined);
      assert.equal((await iconWrites()).length, 2);
      assert.deepEqual((await iconWrites()).at(-1), {
        path: { 16: '/icon/16.png', 32: '/icon/32.png' },
        done: true,
      });
      assert.deepEqual((await s.storage(['profile'])).profile, { ...WORK, show: false });
      assert.equal(await marked(), false);
    });

    // The icon lasts for the browser session, the worker does not: a new worker must still
    // take the letter off. The session's flag is cleared only once the plain icon is set.
    await t.test('off after the worker stopped: the plain icon comes back', async () => {
      await s.setStorage({ profile: WORK });
      await waitFor(async () => (await marked()) === true);
      await waitFor(async () => (await iconWrites())?.at(-1)?.done === true);
      assert.ok(await s.stopWorker(), 'the worker is stopped');
      await s.setStorage({ profile: { ...WORK, show: false } });
      await waitFor(async () => (await marked()) === false);
      await waitFor(async () => (await page()).title === before.title);
      assert.ok(
        !(await s.diagnostics()).some((entry) => entry.kind === 'toolbar-icon-error'),
        'no failed write of the icon',
      );
      assert.deepEqual(s.errors, []);
    });
  },
);
