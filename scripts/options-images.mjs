// Pictures for the settings: `npm run options-images` builds Tab-Bat for Chrome and
// takes small pictures of the real tree view with a sample list, for the settings that are
// hard to describe, light and dark, German and English, into public/options-images/.
//
//   window-label-<mode>   how unnamed windows are labelled (sites, icons, active tab)
//   new-tab-<on|off>      where Ctrl+T puts the new tab
//   drop-preview-<mode>   what shows where dragged entries land (mark, preview, placeholder)
//   drop-block-<mode>     how the window they land in shows (tint, bar, bar and tint; "not"
//                         uses drop-preview-off, the same picture)
//   quick-list            the quick list at the toolbar icon
//
// No network: the sample pages are saved entries with drawn icons. Headless, in Chrome
// for Testing (`npm run browsers:install`). The settings and the setup show them.
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { NO_LOOKUPS, QUIET_CHROME } from './quiet-browser.mjs';

const browsersDir = resolve('.browsers');
const chromeDir = resolve(browsersDir, 'chrome');
const extensionDir = resolve('.output/chrome-mv3');
const outDir = resolve('public/options-images');

if (!existsSync(chromeDir)) {
  console.error('Chrome for Testing is missing. Run `npm run browsers:install` first.');
  process.exit(1);
}
if (!existsSync(extensionDir)) {
  console.error('Build is missing. Run `npm run build:chrome` first.');
  process.exit(1);
}
const buildId = readdirSync(chromeDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  .map((entry) => entry.name.slice(entry.name.indexOf('-') + 1))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .at(-1);
const chrome = computeExecutablePath({ cacheDir: browsersDir, browser: Browser.CHROME, buildId });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** A drawn site icon: a coloured rounded square with a letter. */
const icon = (letter, color) =>
  'data:image/svg+xml;base64,' +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="23" font-family="Arial, sans-serif" font-size="19" font-weight="700" fill="#fff" text-anchor="middle">${letter}</text></svg>`,
  ).toString('base64');

// Sample data per picture language; the German pictures show German pages on purpose.
const SITES = {
  de: [
    [
      ['Fledermäuse – Wikipedia', 'https://de.wikipedia.org/wiki/Fledermäuse', icon('W', '#555')],
      ['Echoortung bei Fledermäusen', 'https://www.nabu.de/fledermaus', icon('N', '#1f7a3a')],
      ['Fledermauskasten bauen', 'https://www.youtube.com/watch?v=kasten', icon('▶', '#d22')],
    ],
    [
      [
        'Kürbissuppe – Rezept',
        'https://www.chefkoch.de/rezepte/kuerbissuppe',
        icon('C', '#c76a00'),
      ],
      ['Wetter Hamburg', 'https://www.wetter.com/hamburg', icon('W', '#1769c2')],
      ['Fahrplan Hamburg – Berlin', 'https://www.bahn.de/fahrplan', icon('DB', '#e30013')],
    ],
  ],
  en: [
    [
      ['Bat – Wikipedia', 'https://en.wikipedia.org/wiki/Bat', icon('W', '#555')],
      ['How bats use echolocation', 'https://www.batcon.org/echolocation', icon('B', '#1f7a3a')],
      ['Build a bat box', 'https://www.youtube.com/watch?v=box', icon('▶', '#d22')],
    ],
    [
      ['Pumpkin soup recipe', 'https://www.bbcgoodfood.com/pumpkin-soup', icon('G', '#c76a00')],
      ['Weather in London', 'https://www.metoffice.gov.uk/london', icon('M', '#1769c2')],
      ['Trains London – York', 'https://www.thetrainline.com/york', icon('T', '#0a8f7a')],
    ],
  ],
};
const WORDS = {
  de: { research: 'Recherche', newTab: 'Neuer Tab' },
  en: { research: 'Research', newTab: 'New Tab' },
};

let counter = 0;
const id = () => `s${++counter}`;

/** A backup with windows of tabs; `nest` puts a tab below another one. */
function backup(windows) {
  const nodes = [{ id: 'root', type: 'root', parentId: null, children: [] }];
  for (const window of windows) {
    const windowId = id();
    nodes[0].children.push(windowId);
    const node = {
      id: windowId,
      type: 'window',
      parentId: 'root',
      children: [],
      chromeWindowId: null,
      createdAt: 0,
      collapsed: window.collapsed ?? true,
      ...(window.name ? { name: window.name } : {}),
      ...(window.favorite ? { favoriteAt: 1 } : {}),
    };
    nodes.push(node);
    const add = (tab, parent) => {
      const tabId = id();
      parent.children.push(tabId);
      const tabNode = {
        id: tabId,
        type: 'tab',
        parentId: parent.id,
        children: [],
        chromeTabId: null,
        title: tab.title,
        url: tab.url,
        favIconUrl: tab.icon,
        pinned: false,
        active: Boolean(tab.active),
      };
      nodes.push(tabNode);
      for (const child of tab.children ?? []) add(child, tabNode);
    };
    for (const tab of window.tabs) add(tab, node);
  }
  return { format: 'tab-bat-backup', version: 1, createdAt: Date.now(), nodes };
}

const tab = ([title, url, favicon], extra = {}) => ({ title, url, icon: favicon, ...extra });

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

for (const lang of ['de', 'en']) {
  const profile = mkdtempSync(join(tmpdir(), 'tb-images-'));
  const browser = await puppeteer.launch({
    executablePath: chrome,
    pipe: true,
    ignoreDefaultArgs: true,
    args: [
      '--headless=new',
      '--remote-debugging-pipe',
      `--lang=${lang}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      ...QUIET_CHROME,
      NO_LOOKUPS,
      '--hide-scrollbars',
      '--enable-unsafe-extension-debugging',
      `--load-extension=${extensionDir}`,
      `--disable-extensions-except=${extensionDir}`,
    ],
  });
  const view = await (
    await browser.waitForTarget((t) => t.url().includes('/tree.html'), { timeout: 20000 })
  ).page();
  await view.waitForSelector('.tree');
  // The setup after installing stays out of the pictures.
  await view.evaluate(() => chrome.storage.local.set({ setupPending: false }));
  const base = `chrome-extension://${new URL(view.url()).host}`;
  const sites = SITES[lang];
  const words = WORDS[lang];

  /** Imports windows and gives the ids the tree gave their entries. */
  async function load(windows) {
    const before = await nodeIds();
    await view.evaluate(
      (data) => chrome.runtime.connect({ name: 'tree-view' }).postMessage({ type: 'import', data }),
      backup(windows),
    );
    await sleep(1200);
    return (await nodeIds()).filter((nodeId) => !before.includes(nodeId));
  }
  async function nodeIds() {
    return view.evaluate(
      () =>
        new Promise((done) => {
          const open = indexedDB.open('tab-bat');
          open.onsuccess = () => {
            const all = open.result.transaction('nodes').objectStore('nodes').getAllKeys();
            all.onsuccess = () => done(all.result);
          };
        }),
    );
  }
  async function deleteAll(ids) {
    for (const nodeId of ids) {
      await view.evaluate(
        (nodeId) =>
          chrome.runtime
            .connect({ name: 'tree-view' })
            .postMessage({ type: 'delete', nodeId, withChildren: true }),
        nodeId,
      );
    }
    await sleep(800);
  }

  /**
   * The rows of the given windows, light and dark; `drag` holds a drag in the middle: the
   * entry dragged and the row and height over which the pointer rests (made in the page, as
   * the browser tests do).
   */
  async function shoot(name, ids, settings = {}, drag = undefined) {
    await view.evaluate((value) => chrome.storage.local.set(value), settings);
    for (const scheme of ['light', 'dark']) {
      const page = await browser.newPage();
      await page.setViewport({ width: 340, height: 600 });
      await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
      await page.goto(`${base}/tree.html`);
      await page.waitForSelector('.tree');
      await sleep(1500);
      if (drag) {
        await page.evaluate(({ from, over, ratio }) => {
          const data = new DataTransfer();
          const fire = (row, type, at) => {
            const rect = row.getBoundingClientRect();
            row.dispatchEvent(
              new DragEvent(type, {
                bubbles: true,
                cancelable: true,
                composed: true,
                clientX: rect.left + 60,
                clientY: rect.top + rect.height * at,
                dataTransfer: data,
              }),
            );
          };
          const row = (nodeId) => document.querySelector(`.row[data-id="${nodeId}"]`);
          fire(row(from), 'dragstart', 0.5);
          fire(row(over), 'dragover', ratio);
        }, drag);
        // The preview makes room, the block shows after a moment: over the same spot again.
        await sleep(400);
        await page.evaluate(({ over, ratio }) => {
          const row = document.querySelector(`.row[data-id="${over}"]`);
          const rect = row.getBoundingClientRect();
          row.dispatchEvent(
            new DragEvent('dragover', {
              bubbles: true,
              cancelable: true,
              composed: true,
              clientX: rect.left + 60,
              clientY: rect.top + rect.height * ratio,
              dataTransfer: new DataTransfer(),
            }),
          );
        }, drag);
        await sleep(600);
        // The label at the pointer would cover rows the picture is about.
        await page.evaluate(() => {
          const label = document.querySelector('[data-drop-label]');
          if (label) label.style.visibility = 'hidden';
        });
      }
      const box = await page.evaluate((ids) => {
        const rects = ids
          .map((nodeId) => document.querySelector(`[data-id="${nodeId}"]`)?.closest('li'))
          .filter(Boolean)
          .map((li) => li.getBoundingClientRect());
        if (rects.length === 0) return undefined;
        const top = Math.min(...rects.map((r) => r.top));
        const bottom = Math.max(...rects.map((r) => r.bottom));
        return { x: 0, y: Math.max(0, top - 4), width: 340, height: bottom - top + 8 };
      }, ids);
      if (!box) throw new Error(`${name}: nothing to see`);
      await page.screenshot({
        path: join(outDir, `${name}-${lang}-${scheme}.webp`),
        type: 'webp',
        quality: 85,
        clip: box,
      });
      await page.close();
    }
  }

  // How unnamed windows are labelled.
  const labelled = await load([
    { tabs: sites[0].map((site, i) => tab(site, { active: i === 0 })) },
    { tabs: sites[1].map((site, i) => tab(site, { active: i === 1 })) },
  ]);
  for (const mode of ['domains', 'favicons', 'active-tab']) {
    await shoot(`window-label-${mode}`, labelled, { windowLabel: mode });
  }
  await view.evaluate(() => chrome.storage.local.set({ windowLabel: 'domains' }));

  // Where Ctrl+T puts the new tab: below the tab it came from, or at the end.
  const newTab = [words.newTab, 'chrome://newtab/', undefined];
  await deleteAll(labelled);
  const below = await load([
    {
      name: words.research,
      collapsed: false,
      tabs: [
        tab(sites[0][0], { active: false, children: [tab(newTab, { active: true })] }),
        tab(sites[0][1]),
        tab(sites[0][2]),
      ],
    },
  ]);
  await shoot('new-tab-on', below);
  await deleteAll(below);
  const atEnd = await load([
    {
      name: words.research,
      collapsed: false,
      tabs: [tab(sites[0][0]), tab(sites[0][1]), tab(sites[0][2]), tab(newTab, { active: true })],
    },
  ]);
  await shoot('new-tab-off', atEnd);
  await deleteAll(atEnd);

  // While dragging: what shows where the entries land, and the window they land in. The
  // third tab of the first window goes below the first tab of the second.
  const dragged = await load([
    { name: words.research, collapsed: false, tabs: sites[0].map((site) => tab(site)) },
    { collapsed: false, tabs: sites[1].map((site) => tab(site)) },
  ]);
  // The tabs of the two windows, in the tree's order.
  const tabIds = await view.evaluate(
    (ids) =>
      new Promise((done) => {
        const open = indexedDB.open('tab-bat');
        open.onsuccess = () => {
          const all = open.result.transaction('nodes').objectStore('nodes').getAll();
          all.onsuccess = () => {
            const byId = new Map(all.result.map((node) => [node.id, node]));
            const windows = byId.get('root').children.filter((id) => ids.includes(id));
            done(windows.map((id) => byId.get(id).children));
          };
        };
      }),
    dragged,
  );
  const drag = { from: tabIds[0][2], over: tabIds[1][0], ratio: 0.95 };
  for (const mode of ['off', 'preview', 'placeholder']) {
    await shoot(`drop-preview-${mode}`, dragged, { dropPreview: mode, dropBlock: 'off' }, drag);
  }
  for (const mode of ['tint', 'bar', 'barTint']) {
    await shoot(`drop-block-${mode}`, dragged, { dropPreview: 'off', dropBlock: mode }, drag);
  }
  await view.evaluate(() => chrome.storage.local.set({ dropPreview: 'off', dropBlock: 'off' }));
  await deleteAll(dragged);

  // The quick list: open windows and favourites.
  const favourites = await load([
    { name: words.research, favorite: true, tabs: sites[0].map((site) => tab(site)) },
    { favorite: true, tabs: sites[1].map((site) => tab(site)) },
  ]);
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage();
    await page.setViewport({ width: 380, height: 300 });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await page.goto(`${base}/quicklist.html`);
    await sleep(1500);
    // Down to the last favourite: the test browser's own windows stay out of the picture.
    const bottom = await page.evaluate((ids) => {
      const rows = ids
        .map((nodeId) => document.querySelector(`[data-id="${nodeId}"]`))
        .filter(Boolean)
        .map((row) => row.getBoundingClientRect().bottom);
      return rows.length > 0 ? Math.max(...rows) : 200;
    }, favourites);
    await page.screenshot({
      path: join(outDir, `quick-list-${lang}-${scheme}.webp`),
      type: 'webp',
      quality: 85,
      clip: { x: 0, y: 0, width: 380, height: Math.ceil(bottom) + 6 },
    });
    await page.close();
  }
  await deleteAll(favourites);
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
  console.log(`${lang}: fertig`);
}
console.log(`Bilder in ${outDir}`);
