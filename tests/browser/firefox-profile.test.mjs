/* global chrome -- code run in the extension pages */
// This profile's name and color in Firefox (see profile.test.mjs for Chrome): off by default
// nothing changes; on, the Tab-Bat page's title names the profile, the strip shows it at the top,
// the page's icon and the toolbar icon carry the letter; off again, as before with the name and
// color kept. The toolbar icon has no getter: the background page's `action.setIcon` is watched.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { removeTempDirs, sleep, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let s;
let tree;
const skip = firefoxSkip();
const WORK = { show: true, name: 'Work', color: 'teal' };

before(async () => {
  if (skip) return;
  requireFirefox();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
  await s.setStorage({ language: 'en' });
  // Every write of the toolbar icon from now on, as the background page makes it.
  await s.run(() => {
    const background = chrome.extension.getBackgroundPage();
    background.iconWrites = [];
    const action = background.browser.action;
    const setIcon = action.setIcon.bind(action);
    action.setIcon = (details) => {
      const write = details.imageData
        ? { sizes: Object.keys(details.imageData) }
        : { path: details.path };
      background.iconWrites.push(write);
      const done = setIcon(details);
      done.then(
        () => (write.done = true),
        (error) => (write.done = String(error)),
      );
      return done;
    };
  });
  tree = await s.extensionPage('tree.html');
  await tree.waitForSelector('.toolbar');
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

const iconWrites = () =>
  s.run(() => JSON.parse(JSON.stringify(chrome.extension.getBackgroundPage().iconWrites)));
const page = () =>
  tree.evaluate(() => ({
    title: document.title,
    icon: document.querySelector('link[rel="icon"]').getAttribute('href'),
    strip: document.querySelector('.profile')?.textContent ?? null,
  }));

test('Firefox: this profile, off, on and off again', { timeout: 120000, skip }, async (t) => {
  let plain;
  await t.test('off by default: nothing changes', async () => {
    plain = await page();
    assert.match(plain.title, /^Tab-Bat \S/);
    assert.equal(plain.icon, '/icon/32.png');
    assert.equal(plain.strip, null);
    // Asserting that nothing happens: a moment for a write that should not come.
    await sleep(500);
    assert.deepEqual(await iconWrites(), []);
  });

  await t.test('on: title, strip, page icon and toolbar icon', async () => {
    await s.setStorage({ profile: WORK });
    const version = plain.title.slice('Tab-Bat '.length);
    await waitFor(async () => (await page()).title === `Tab-Bat · Work · ${version}`);
    await waitFor(async () => (await page()).icon.startsWith('data:image/png;base64,'));
    assert.equal((await page()).strip, 'Profile: Work');
    await waitFor(async () => (await iconWrites())[0]?.done !== undefined);
    assert.deepEqual(await iconWrites(), [{ sizes: ['16', '32'], done: true }]);
  });

  await t.test('off again: as before, the name and color kept', async () => {
    await s.setStorage({ profile: { ...WORK, show: false } });
    await waitFor(async () => (await page()).strip === null);
    await waitFor(async () => (await page()).title === plain.title);
    await waitFor(async () => (await page()).icon === plain.icon);
    assert.deepEqual(await page(), plain);
    await waitFor(async () => (await iconWrites())[1]?.done !== undefined);
    assert.deepEqual((await iconWrites())[1], {
      path: { 16: '/icon/16.png', 32: '/icon/32.png' },
      done: true,
    });
    assert.deepEqual((await s.storage(['profile'])).profile, { ...WORK, show: false });
    assert.deepEqual(await s.pageErrors(), []);
  });
});
