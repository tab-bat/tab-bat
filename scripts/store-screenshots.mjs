// Store screenshots: `npm run screenshots` builds Tab-Bat for Chrome, fills a fresh
// test profile with a sample list and takes the pictures for the Chrome Web Store and
// Firefox Add-ons, in German and English, into local/store/<language>/.
//
//   01–05: 1280×800 screenshots (both stores take this size)
//   promo-440x280: the small promo tile of the Chrome Web Store
//
// The sample pages are real public sites, loaded over the network, so that titles and icons
// are real. Everything runs headless in Chrome for Testing (`npm run browsers:install`).
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const browsersDir = resolve('.browsers');
const chromeDir = resolve(browsersDir, 'chrome');
const extensionDir = resolve('.output/chrome-mv3');
const outRoot = resolve('local/store');
const icon = readFileSync(resolve('assets/icon.svg'), 'utf8');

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

/** The words on the pictures (German for the German screenshots, on purpose). */
const TEXT = {
  de: {
    scenes: [
      [
        'Alle Fenster und Tabs als Baum',
        'Offene und gespeicherte Fenster auf einen Blick, benannt, sortiert und verschachtelt.',
      ],
      [
        'Schließen, ohne zu verlieren',
        'Fenster speichern und schließen, später genau so weitermachen. Mit Notizen, Abschnitten und Favoriten.',
      ],
      ['Schnell gefunden', 'Suche über alle Fenster und Tabs, auch in gespeicherten.'],
      [
        'Auf allen Geräten',
        'Die Listen deiner anderen Geräte sehen, Tabs öffnen und übernehmen. Ende-zu-Ende verschlüsselt über deinen eigenen Speicherort: Ordner, WebDAV oder Tab-Bat-Server.',
      ],
      ['Hell, dunkel oder bunt', 'Sieben Farbschemata, eigene Farben, Deutsch und Englisch.'],
    ],
    tagline: 'Fenster und Tabs als Baum',
    search: 'bat',
  },
  en: {
    scenes: [
      [
        'All your windows and tabs as a tree',
        'Open and saved windows at a glance: named, sorted and nested.',
      ],
      [
        'Close without losing anything',
        'Save and close windows, and pick up later where you left off. With notes, sections and favourites.',
      ],
      ['Found in no time', 'Search across all windows and tabs, saved ones included.'],
      [
        'On all your devices',
        'See the lists of your other devices, open and copy their tabs. End-to-end encrypted through your own storage location: a folder, WebDAV or a Tab-Bat server.',
      ],
      ['Light, dark or colourful', 'Seven colour schemes, your own colours, English and German.'],
    ],
    tagline: 'Windows and tabs as a tree',
    search: 'bat',
  },
};

/** A site's own icon address, for saved tabs (the browser has not seen those pages). */
const ICONS = {
  'www.booking.com': 'https://www.booking.com/favicon.ico',
  'www.raileurope.com': 'https://www.raileurope.com/favicon.ico',
  'www.windy.com': 'https://www.windy.com/favicon.ico',
  'www.bbcgoodfood.com': 'https://www.bbcgoodfood.com/favicon.ico',
  'www.kingarthurbaking.com': 'https://www.kingarthurbaking.com/favicon.ico',
  'doc.rust-lang.org': 'https://doc.rust-lang.org/favicon.ico',
  'rustlings.rust-lang.org': 'https://www.rust-lang.org/static/images/favicon-32x32.png',
  'www.notion.so': 'https://www.notion.so/images/favicon.ico',
  'trello.com': 'https://trello.com/favicon.ico',
  'stackoverflow.com': 'https://stackoverflow.com/favicon.ico',
  'github.com': 'https://github.com/favicon.ico',
};
const iconOf = (url) => ICONS[new URL(url).host];

/** The sample list: open windows (real pages) and saved ones. */
const OPEN = [
  {
    name: { de: 'Tab-Bat Entwicklung', en: 'Tab-Bat development' },
    active: 1,
    urls: [
      'https://github.com/wxt-dev/wxt',
      'https://svelte.dev/docs/svelte/overview',
      'https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix',
    ],
  },
  {
    favorite: true,
    active: 0,
    urls: [
      'https://en.wikipedia.org/wiki/Bat',
      'https://en.wikipedia.org/wiki/Microbat',
      'https://en.wikipedia.org/wiki/Megabat',
      'https://en.wikipedia.org/wiki/Animal_echolocation',
    ],
  },
  {
    active: 0,
    urls: [
      'https://news.ycombinator.com/',
      'https://github.com/trending',
      'https://www.theverge.com/',
    ],
  },
];

function savedNodes(lang) {
  const de = lang === 'de';
  const tab = (id, parentId, title, url, extra = {}) => ({
    id,
    type: 'tab',
    parentId,
    title,
    url,
    favIconUrl: iconOf(url),
    children: [],
    ...extra,
  });
  return [
    { id: 'root', type: 'root', children: ['sec', 's1', 's2', 's3'] },
    {
      id: 'sec',
      type: 'separator',
      parentId: 'root',
      text: de ? 'Später' : 'Later',
      color: 'blue',
      children: [],
    },
    {
      id: 's1',
      type: 'window',
      parentId: 'root',
      name: de ? 'Urlaub 2027' : 'Holiday 2027',
      favoriteAt: 1,
      chromeWindowId: null,
      createdAt: 0,
      children: ['a1', 'a2', 'a3'],
    },
    tab(
      'a1',
      's1',
      de ? 'Ferienhäuser an der Ostsee' : 'Cottages by the sea',
      'https://www.booking.com/',
      { note: de ? 'mit Hund' : 'dogs welcome' },
    ),
    tab('a2', 's1', 'Rail Europe – Trains', 'https://www.raileurope.com/'),
    tab('a3', 's1', 'Weather – 14 days', 'https://www.windy.com/'),
    {
      id: 's2',
      type: 'window',
      parentId: 'root',
      name: de ? 'Rezepte' : 'Recipes',
      chromeWindowId: null,
      createdAt: 0,
      children: ['b1', 'b2'],
    },
    tab(
      'b1',
      's2',
      de ? 'Linsencurry mit Kokosmilch' : 'Lentil curry with coconut milk',
      'https://www.bbcgoodfood.com/',
    ),
    tab('b2', 's2', 'Sourdough bread for beginners', 'https://www.kingarthurbaking.com/'),
    {
      id: 's3',
      type: 'window',
      parentId: 'root',
      chromeWindowId: null,
      createdAt: 0,
      collapsed: true,
      children: ['c1', 'c2', 'c3'],
    },
    tab('c1', 's3', 'The Rust Programming Language', 'https://doc.rust-lang.org/book/'),
    tab('c2', 's3', 'Rustlings', 'https://rustlings.rust-lang.org/'),
    tab('c3', 's3', 'Rust by Example', 'https://doc.rust-lang.org/rust-by-example/'),
  ];
}

/** Another device's list, for the sync scene. */
function remoteNodes(lang) {
  const de = lang === 'de';
  const tab = (id, parentId, title, url, extra = {}) => ({
    id,
    type: 'tab',
    parentId,
    title,
    url,
    favIconUrl: iconOf(url),
    children: [],
    ...extra,
  });
  return [
    { id: 'root', type: 'root', children: ['rw1', 'rw2'] },
    {
      id: 'rw1',
      type: 'window',
      parentId: 'root',
      name: de ? 'Projekt Büro' : 'Office project',
      chromeWindowId: null,
      children: ['r1', 'r2'],
    },
    tab('r1', 'rw1', 'Team wiki – Home', 'https://www.notion.so/'),
    tab('r2', 'rw1', 'Board – Sprint 12', 'https://trello.com/', { note: de ? 'heute' : 'today' }),
    { id: 'rw2', type: 'window', parentId: 'root', chromeWindowId: null, children: ['r3', 'r4'] },
    tab('r3', 'rw2', 'Stack Overflow', 'https://stackoverflow.com/'),
    tab('r4', 'rw2', 'GitHub', 'https://github.com/'),
  ];
}

async function takeList(lang, outDir) {
  const profile = mkdtempSync(join(tmpdir(), 'tab-bat-store-'));
  const browser = await puppeteer.launch({
    executablePath: chrome,
    pipe: true,
    ignoreDefaultArgs: true,
    args: [
      '--headless=new',
      '--remote-debugging-pipe',
      `--lang=${lang}`,
      `--user-data-dir=${profile}`,
      '--hide-scrollbars',
      '--screen-info={0,0 1600x1000}',
      '--no-first-run',
      '--enable-unsafe-extension-debugging',
      `--load-extension=${extensionDir}`,
      `--disable-extensions-except=${extensionDir}`,
    ],
  });
  try {
    const view = await (
      await browser.waitForTarget((t) => t.url().includes('/tree.html'), { timeout: 20000 })
    ).page();
    const base = 'chrome-extension://' + new URL(view.url()).host;
    const worker = await (
      await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(base))
    ).worker();
    await worker.evaluate(() => {
      const area = { left: 0, top: 0, width: 1600, height: 1000 };
      chrome.system.display.getInfo = async () => [
        { id: '1', isPrimary: true, dpiX: 96, bounds: area, workArea: area },
      ];
    });
    // Lets the script hand the list messages as if they came from the background (the
    // other device and the private window are not real here).
    await view.evaluateOnNewDocument(() => {
      const connect = chrome.runtime.connect.bind(chrome.runtime);
      window.__tabBatListeners = [];
      chrome.runtime.connect = (...args) => {
        const port = connect(...args);
        const add = port.onMessage.addListener.bind(port.onMessage);
        port.onMessage.addListener = (listener) => {
          window.__tabBatListeners.push(listener);
          add(listener);
        };
        return port;
      };
    });
    await view.setViewport({ width: 420, height: 720, deviceScaleFactor: 2 });
    await view.reload();
    await view.waitForSelector('.tree');
    // The setup after installing stays out of the pictures.
    await view.evaluate(() => chrome.storage.local.set({ setupPending: false }));
    await view.evaluate(
      (lang) => chrome.storage.local.set({ language: lang, theme: 'dark' }),
      lang,
    );

    const send = (message) =>
      view.evaluate((m) => chrome.runtime.connect({ name: 'tree-view' }).postMessage(m), message);
    const nodes = () =>
      view.evaluate(
        () =>
          new Promise((done) => {
            const request = indexedDB.open('tab-bat');
            request.onsuccess = () => {
              const all = request.result.transaction('nodes').objectStore('nodes').getAll();
              all.onsuccess = () => done(all.result);
            };
          }),
      );

    // Open windows with real pages, then the saved part of the list.
    const start = await worker.evaluate(async () =>
      (await chrome.windows.getAll({ windowTypes: ['normal'] })).map((w) => w.id),
    );
    const opened = [];
    for (const window of OPEN) {
      const id = await worker.evaluate(
        async (urls, active) => {
          const w = await chrome.windows.create({
            url: urls,
            focused: false,
            left: 500,
            top: 50,
            width: 900,
            height: 700,
          });
          const tabs = await chrome.tabs.query({ windowId: w.id });
          await chrome.tabs.update(tabs[active].id, { active: true });
          return w.id;
        },
        window.urls,
        window.active,
      );
      opened.push({ ...window, id });
    }
    for (const id of start)
      await worker.evaluate((id) => chrome.windows.remove(id).catch(() => {}), id);
    await sleep(8000);
    await send({
      type: 'import',
      data: {
        format: 'tab-bat-backup',
        version: 1,
        createdAt: Date.now(),
        nodes: savedNodes(lang),
      },
    });
    await sleep(2000);
    let all = await nodes();
    for (const window of opened) {
      const node = all.find((n) => n.type === 'window' && n.chromeWindowId === window.id);
      if (!node) continue;
      if (window.name) await send({ type: 'rename', nodeId: node.id, name: window.name[lang] });
      if (window.favorite) await send({ type: 'set-favorite', nodeIds: [node.id], favorite: true });
    }
    // The start window, closed above, stays as a saved window; it does not belong here.
    await sleep(1500);
    all = await nodes();
    const byParent = (id) => all.filter((n) => n.parentId === id);
    for (const node of all) {
      const tabs = byParent(node.id);
      if (
        node.type === 'window' &&
        !node.chromeWindowId &&
        !node.name &&
        tabs.length > 0 &&
        tabs.every((t) => !/^https?:/.test(t.url ?? ''))
      ) {
        await send({ type: 'delete', nodeId: node.id, withChildren: true });
      }
    }
    await sleep(1500);

    const shot = async (name, prepare) => {
      await view.reload();
      await view.waitForSelector('.tree li.window-item');
      await sleep(3500);
      if (prepare) await prepare();
      await view.mouse.move(419, 719);
      await sleep(500);
      const file = join(outDir, `list-${name}.png`);
      await view.screenshot({ path: file });
      return file;
    };
    const setTheme = (theme) =>
      view.evaluate((theme) => chrome.storage.local.set({ theme }), theme);
    const fake = () =>
      view.evaluate(
        (remote, lang) => {
          const post = (m) => window.__tabBatListeners.forEach((listener) => listener(m));
          post({
            type: 'remotes',
            remotes: [
              {
                machine: {
                  id: 'm1',
                  name: lang === 'de' ? 'Arbeitslaptop' : 'Work laptop',
                  browser: 'Chrome',
                  app: '',
                },
                writtenAt: Date.now() - 4 * 60000,
                nodes: remote,
              },
            ],
          });
        },
        remoteNodes(lang),
        lang,
      );
    const clickText = (selector, text) =>
      view.evaluate(
        (s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t))?.click(),
        selector,
        text,
      );

    const files = {};
    await setTheme('dark');
    files.tree = await shot('tree');
    await setTheme('light');
    files.saved = await shot('saved', async () => {
      // The open windows folded, so that the saved part shows.
      for (const label of ['Tab-Bat', 'wikipedia']) {
        await view.evaluate((label) => {
          const row = [...document.querySelectorAll('li.window-item > .row')].find((r) =>
            r.textContent.includes(label),
          );
          const toggle = row?.querySelector('.toggle:not(.collapsed)');
          toggle?.click();
        }, label);
      }
      await sleep(400);
    });
    await setTheme('dark');
    // The search shows its hits within the whole list, not only the windows with hits.
    await view.evaluate(() => chrome.storage.local.set({ searchMode: 'context' }));
    files.search = await shot('search', async () => {
      await view.click('input[type="search"], .search input');
      await view.keyboard.type(TEXT[lang].search, { delay: 40 });
      await sleep(800);
    });
    await view.evaluate(() => chrome.storage.local.remove('searchMode'));
    files.sync = await shot('sync', async () => {
      await send({ type: 'collapse-all', scope: 'all', collapsed: true });
      await sleep(600);
      await fake();
      await sleep(400);
      const machine = lang === 'de' ? 'Arbeitslaptop' : 'Work laptop';
      if (
        !(await view.evaluate(
          (m) =>
            [...document.querySelectorAll('.remotes .toggle')].some((e) =>
              e.textContent.includes(m),
            ),
          machine,
        ))
      ) {
        await clickText('.remotes .toggle', '');
        await sleep(300);
      }
      await clickText('.remotes .toggle', machine);
      await sleep(300);
      await view.evaluate(() =>
        document.querySelectorAll('.remotes .chevron.collapsed').forEach((c) => c.click()),
      );
      await sleep(400);
      await view.evaluate(() =>
        document.querySelector('.remotes')?.scrollIntoView({ block: 'start' }),
      );
      await sleep(300);
    });
    await send({ type: 'collapse-all', scope: 'all', collapsed: false });
    await sleep(600);
    for (const theme of ['light', 'dark', 'sepia', 'slate']) {
      await setTheme(theme);
      files[`theme-${theme}`] = await shot(`theme-${theme}`);
    }
    return files;
  } finally {
    await browser.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

/**
 * A picture: the words on the left and a list window on the right, on Tab-Bat blue; with
 * several windows (`row`), the words on top and the windows side by side below.
 */
function scene([title, text], images, row = false) {
  const windows = images
    .map((src) => `<div class="window"><img src="${pathToFileURL(src)}"></div>`)
    .join('');
  return `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; width: 1280px; height: 800px; overflow: hidden; display: flex; align-items: center; gap: 56px;
      padding: 0 64px; box-sizing: border-box; font-family: 'Segoe UI', system-ui, sans-serif; color: #fff;
      background: radial-gradient(circle at 15% 20%, #5b77f5 0%, #3448c4 45%, #1e2a7a 100%); }
    .words { flex: 1; min-width: 0; }
    .brand { display: flex; align-items: center; gap: 12px; font-size: 22px; font-weight: 600; opacity: .9; margin-bottom: 28px; }
    .brand svg { width: 44px; height: 44px; }
    h1 { font-size: 46px; line-height: 1.12; margin: 0 0 20px; font-weight: 700; }
    p { font-size: 22px; line-height: 1.45; margin: 0; opacity: .88; }
    .windows { display: flex; gap: 18px; flex: none; }
    .window { width: 420px; height: 720px; border-radius: 12px; overflow: hidden; background: #000;
      box-shadow: 0 24px 60px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.12); }
    .window img { width: 420px; height: 720px; display: block; }
    body.row { flex-direction: column; justify-content: center; gap: 36px; text-align: center; }
    body.row .words { flex: none; }
    body.row .brand { justify-content: center; margin-bottom: 16px; }
    body.row h1 { font-size: 40px; margin-bottom: 10px; }
    body.row .window { width: 262px; height: 450px; }
    body.row .window img { width: 262px; height: 450px; }
  </style><body class="${row ? 'row' : ''}"><div class="words"><div class="brand">${icon}Tab-Bat</div><h1>${title}</h1><p>${text}</p></div>
  <div class="windows">${windows}</div></body>`;
}

function promo(tagline) {
  return `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; width: 440px; height: 280px; overflow: hidden; display: flex; flex-direction: column; align-items: center;
      justify-content: center; gap: 10px; font-family: 'Segoe UI', system-ui, sans-serif; color: #fff;
      background: radial-gradient(circle at 20% 15%, #5b77f5 0%, #3448c4 50%, #1e2a7a 100%); }
    svg { width: 110px; height: 110px; filter: drop-shadow(0 8px 18px rgba(0,0,0,.35)); }
    h1 { margin: 4px 0 0; font-size: 40px; font-weight: 700; }
    p { margin: 0; font-size: 19px; opacity: .9; }
  </style><body>${icon}<h1>Tab-Bat</h1><p>${tagline}</p></body>`;
}

async function render(browser, html, file, width, height) {
  const page = await browser.newPage();
  const htmlFile = file.replace(/\.png$/, '.html');
  writeFileSync(htmlFile, html);
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlFile).href);
  await sleep(400);
  await page.screenshot({ path: file });
  await page.close();
  rmSync(htmlFile);
}

const languages = process.argv.slice(2).filter((arg) => arg in TEXT);
for (const lang of languages.length > 0 ? languages : Object.keys(TEXT)) {
  const outDir = join(outRoot, lang);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  console.log(`${lang}: building the list and taking pictures …`);
  const files = await takeList(lang, outDir);
  const composer = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--allow-file-access-from-files'],
  });
  try {
    const scenes = TEXT[lang].scenes;
    const pictures = [
      ['01-baum', scene(scenes[0], [files.tree])],
      ['02-gespeichert', scene(scenes[1], [files.saved])],
      ['03-suche', scene(scenes[2], [files.search])],
      ['04-geraete', scene(scenes[3], [files.sync])],
      [
        '05-farben',
        scene(
          scenes[4],
          ['light', 'dark', 'sepia', 'slate'].map((t) => files[`theme-${t}`]),
          true,
        ),
      ],
    ];
    for (const [name, html] of pictures)
      await render(composer, html, join(outDir, `${name}-1280x800.png`), 1280, 800);
    await render(composer, promo(TEXT[lang].tagline), join(outDir, 'promo-440x280.png'), 440, 280);
  } finally {
    await composer.close();
  }
  for (const file of readdirSync(outDir)) if (file.startsWith('list-')) rmSync(join(outDir, file));
  console.log(`${lang}: fertig in ${outDir}`);
}
