// The shared part of the screenshots (scripts/screenshots.mjs): Chrome for Testing with the
// built extension, a fresh profile filled with the sample tree, and the views of Tab-Bat
// that the pictures are taken of. What the pictures are made into is up to the outputs
// (store.mjs, website.mjs).
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import { QUIET_CHROME } from '../quiet-browser.mjs';

const browsersDir = resolve('.browsers');
const chromeDir = resolve(browsersDir, 'chrome');
const extensionDir = resolve('.output/chrome-mv3');

/** Chrome for Testing's program, after checking that it and the build are there. */
export function chromePath() {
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
  return computeExecutablePath({ cacheDir: browsersDir, browser: Browser.CHROME, buildId });
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The words of the sample in the tree, per language. */
export const SAMPLE_WORDS = {
  de: {
    search: 'bat',
    lists: { main: 'Zuhause', work: 'Arbeit', private: 'Gesundheit' },
    machine: 'Arbeitslaptop',
  },
  en: {
    search: 'bat',
    lists: { main: 'Home', work: 'Work', private: 'Health' },
    machine: 'Work laptop',
  },
};
export const LANGUAGES = Object.keys(SAMPLE_WORDS);

/** Labels of the ⋯ menu's entries the pictures open (src/lib/i18n/messages/dialogs.ts). */
const MENU_LABELS = {
  autoBackupsMenu: { en: 'Automatic backups …', de: 'Automatische Backups …' },
  cleanupMenu: { en: 'Clean up …', de: 'Aufräumen …' },
  backupNow: { en: 'Back up now', de: 'Jetzt sichern' },
};

/** The size of the large tree: the windows and tabs the overview at the top counts. */
const LARGE = { windows: 450, tabs: 6000 };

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
  'en.wikipedia.org': 'https://en.wikipedia.org/static/favicon/wikipedia.ico',
  'developer.mozilla.org': 'https://developer.mozilla.org/favicon.ico',
  'www.youtube.com': 'https://www.youtube.com/favicon.ico',
  'news.ycombinator.com': 'https://news.ycombinator.com/favicon.ico',
  'www.theguardian.com': 'https://www.theguardian.com/favicon.ico',
  'www.allrecipes.com': 'https://www.allrecipes.com/favicon.ico',
  'www.nationalgeographic.com': 'https://www.nationalgeographic.com/favicon.ico',
};
const iconOf = (url) => ICONS[new URL(url).host];

/** The sample tree: open windows (real pages) and saved ones. */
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
    // The window the side panel is in.
    panel: true,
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

/** A saved tab, as in a backup. */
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

/** A saved window, as in a backup. */
const savedWindow = (id, name, children, extra = {}) => ({
  id,
  type: 'window',
  parentId: 'root',
  ...(name ? { name } : {}),
  chromeWindowId: null,
  createdAt: 0,
  children,
  ...extra,
});

/**
 * The time the demo data is dated from, so that the pictures do not change with the day they
 * are taken on: the dates of last use, and the times of the backups in their dialog. Shown in
 * TIME_ZONE.
 */
const REFERENCE = Date.UTC(2026, 11, 1, 9, 30);
const TIME_ZONE = 'Europe/Berlin';

/** A backup of these nodes, as the import takes it. */
const backup = (nodes) => ({
  format: 'tab-bat-backup',
  version: 1,
  createdAt: REFERENCE,
  nodes,
});

/**
 * Days before REFERENCE, as a time: when a saved tab was used last (the clean-up of old tabs
 * reads it; it measures from the real day, so "old" holds for 500 days and more).
 */
const daysAgo = (days) => REFERENCE - days * 86400000;

function savedNodes(lang) {
  const de = lang === 'de';
  const recent = { lastAccessed: daysAgo(3) };
  const old = { lastAccessed: daysAgo(500) };
  const older = { lastAccessed: daysAgo(800) };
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
    savedWindow('s1', de ? 'Urlaub 2027' : 'Holiday 2027', ['a1', 'a2', 'a3'], { favoriteAt: 1 }),
    tab(
      'a1',
      's1',
      de ? 'Ferienhäuser an der Ostsee' : 'Cottages by the sea',
      'https://www.booking.com/',
      { note: de ? 'mit Hund' : 'dogs welcome', ...recent },
    ),
    tab('a2', 's1', 'Rail Europe – Trains', 'https://www.raileurope.com/', recent),
    tab('a3', 's1', 'Weather – 14 days', 'https://www.windy.com/', recent),
    savedWindow('s2', de ? 'Rezepte' : 'Recipes', ['b1', 'b2']),
    tab(
      'b1',
      's2',
      de ? 'Linsencurry mit Kokosmilch' : 'Lentil curry with coconut milk',
      'https://www.bbcgoodfood.com/',
      old,
    ),
    tab('b2', 's2', 'Sourdough bread for beginners', 'https://www.kingarthurbaking.com/', recent),
    savedWindow('s3', undefined, ['c1', 'c2', 'c3'], { collapsed: true }),
    tab('c1', 's3', 'The Rust Programming Language', 'https://doc.rust-lang.org/book/', older),
    tab('c2', 's3', 'Rustlings', 'https://rustlings.rust-lang.org/', older),
    tab('c3', 's3', 'Rust by Example', 'https://doc.rust-lang.org/rust-by-example/', old),
  ];
}

/** The saved windows of the list "Work". */
function workNodes(lang) {
  const de = lang === 'de';
  return [
    // The import puts each window first in the list: the last one here shows on top.
    { id: 'root', type: 'root', children: ['ww3', 'ww2', 'ww1'] },
    savedWindow('ww1', de ? 'Quartalsbericht' : 'Quarterly report', ['w1', 'w2']),
    tab('w1', 'ww1', 'Team wiki – Reports', 'https://www.notion.so/'),
    tab('w2', 'ww1', 'Board – Q3', 'https://trello.com/'),
    savedWindow('ww2', de ? 'Kundentermin Freitag' : 'Client meeting Friday', ['w3', 'w4']),
    tab('w3', 'ww2', 'Rail Europe – Trains', 'https://www.raileurope.com/'),
    tab('w4', 'ww2', 'Weather – 14 days', 'https://www.windy.com/'),
    savedWindow('ww3', undefined, ['w5', 'w6', 'w7']),
    tab('w5', 'ww3', 'Stack Overflow', 'https://stackoverflow.com/'),
    tab('w6', 'ww3', 'GitHub', 'https://github.com/'),
    tab('w7', 'ww3', 'MDN Web Docs', 'https://developer.mozilla.org/'),
  ];
}

/** The saved windows of the private list. */
function privateNodes(lang) {
  const de = lang === 'de';
  return [
    { id: 'root', type: 'root', children: ['pw2', 'pw1'] },
    savedWindow('pw1', de ? 'Arzttermine' : 'Doctor appointments', ['p1', 'p2']),
    tab('p1', 'pw1', 'Booking – Appointments', 'https://www.booking.com/'),
    tab('p2', 'pw1', 'Wikipedia – Physiotherapy', 'https://en.wikipedia.org/wiki/Physical_therapy'),
    savedWindow('pw2', de ? 'Laufplan' : 'Running plan', ['p3']),
    tab('p3', 'pw2', 'Couch to 5K', 'https://en.wikipedia.org/wiki/Couch_to_5K'),
  ];
}

/** Another device's tree, for the view of the lists. */
function remoteNodes(lang) {
  const de = lang === 'de';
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

/** Topics and sites the generated windows of the large tree are made of. */
const TOPICS = [
  'Echolocation',
  'Sourdough',
  'Northern lights',
  'Bauhaus',
  'Coral reef',
  'Espresso',
  'Typography',
  'Glacier',
  'Lighthouse',
  'Jazz',
  'Origami',
  'Volcano',
  'Chess opening',
  'Green tea',
  'Comet',
  'Violin',
  'Bicycle touring',
  'Photosynthesis',
  'Alpine lakes',
  'Night sky',
];
const SITES = [
  (topic, n) => [`${topic} – Wikipedia`, `https://en.wikipedia.org/wiki/${encodeURI(topic)}_${n}`],
  (topic, n) => [`${topic} – YouTube`, `https://www.youtube.com/watch?v=${n}`],
  (topic, n) => [`${topic} | National Geographic`, `https://www.nationalgeographic.com/${n}`],
  (topic, n) => [`${topic} – questions – Stack Overflow`, `https://stackoverflow.com/q/${n}`],
  (topic, n) => [`${topic} | The Guardian`, `https://www.theguardian.com/${n}`],
  (topic, n) => [`${topic} recipes | Allrecipes`, `https://www.allrecipes.com/${n}`],
  (topic, n) => [`${topic.toLowerCase()} · GitHub`, `https://github.com/topics/${n}`],
];
const NAMES = {
  de: [
    'Recherche',
    'Umzug',
    'Garten',
    'Lesen',
    'Fotos',
    'Konzerte',
    'Spanischkurs',
    'Steuer 2026',
    'Fahrrad',
    'Geschenke',
    'Wohnung',
    'Bewerbung',
  ],
  en: [
    'Research',
    'Moving house',
    'Garden',
    'Reading',
    'Photos',
    'Concerts',
    'Spanish course',
    'Taxes 2026',
    'Bike',
    'Gifts',
    'Flat',
    'Job hunt',
  ],
};

/**
 * The generated windows of the large tree: `windows` saved windows with `tabs` tabs in all,
 * about every fourth one named (as large.test.mjs builds its tree, with more believable
 * titles). The same every time: the chance comes from a fixed seed.
 */
function largeNodes(lang, windows, tabs) {
  let seed = 7;
  const random = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const nodes = [{ id: 'root', type: 'root', children: [] }];
  // Pairs of windows with `base` tabs on average each; the rest one more each.
  const base = Math.floor(tabs / windows);
  const counts = [];
  for (let w = 0; w + 1 < windows; w += 2) {
    const count = 1 + random(2 * base - 1);
    counts.push(count, 2 * base - count);
  }
  if (counts.length < windows) counts.push(base);
  for (let w = 0; w < tabs - base * windows; w++) counts[w]++;
  let named = 0;
  for (let w = 0; w < windows; w++) {
    const count = counts[w];
    const id = `g${w}`;
    const children = Array.from({ length: count }, (_, i) => `${id}t${i}`);
    nodes[0].children.push(id);
    const name = random(4) === 0 ? NAMES[lang][named++ % NAMES[lang].length] : undefined;
    nodes.push(savedWindow(id, name, children, { collapsed: true }));
    for (let i = 0; i < count; i++) {
      const n = random(100000);
      const [title, url] = SITES[random(SITES.length)](TOPICS[random(TOPICS.length)], n);
      nodes.push(tab(children[i], id, title, url));
    }
  }
  return nodes;
}

/** The tree window's size, the same in every picture of the tree. */
export const TREE_SIZE = { width: 420, height: 720 };

/**
 * The views a picture can be taken of. Each picture is taken in a stage of the sample:
 * `sample` (the tree as built), `lists` (with a second and a private list) and `large`
 * (thousands of tabs added); the stages only go forward. `size` is the page's size in
 * CSS pixels; the pictures have twice as many.
 */
export const VIEWS = {
  /** The sample tree. */
  tree: { stage: 'sample', size: TREE_SIZE },
  /** The open windows folded, so that the saved part shows. The folding stays. */
  saved: { stage: 'sample', size: TREE_SIZE },
  /** The search for "bat", with its hits within the whole tree. */
  search: { stage: 'sample', size: TREE_SIZE },
  /** The quick list, as the toolbar popup shows it, cut to its height. */
  'quick-list': { stage: 'sample', size: { width: 360, height: 560 } },
  /** The same with Firefox's words at its bottom: the sidebar instead of the side panel. */
  'quick-list-firefox': { stage: 'sample', size: { width: 360, height: 560 } },
  /** The tree in the side panel, in the window with the Wikipedia pages. */
  'side-panel': { stage: 'sample', size: { width: 360, height: 720 } },
  /** The setup's first step over the tree. */
  setup: { stage: 'sample', size: TREE_SIZE },
  /** The settings page "Settings" with the navigation and "Appearance" open, cut below. */
  settings: { stage: 'sample', size: { width: 1100, height: 900 } },
  /** The context menu of an open tab (a Wikipedia page), taller for the whole menu. */
  'context-menu': { stage: 'sample', size: { width: 420, height: 860 } },
  /** The context menu of the saved window "Recipes". */
  'window-menu': { stage: 'sample', size: { width: 420, height: 860 } },
  /** The dialog of the automatic backups (⋯ → "Automatic backups …"). */
  backups: { stage: 'sample', size: TREE_SIZE },
  /** The clean-up of old tabs (⋯ → "Clean up …"). */
  'clean-up': { stage: 'sample', size: TREE_SIZE },
  /** The setup's last step, with its hints (the Tabs Outliner import first). */
  'setup-finish': { stage: 'sample', size: TREE_SIZE },
  /** The settings page "Data and devices" at the section "Storage location", nothing connected. */
  'storage-location': { stage: 'sample', size: { width: 1100, height: 900 } },
  /** The lists folded, the first one closed, the other device unfolded. */
  lists: { stage: 'lists', size: TREE_SIZE },
  /** Hundreds of saved windows, all folded, with the counter at the top. */
  'many-tabs': { stage: 'large', size: TREE_SIZE },
};
const STAGES = ['sample', 'lists', 'large'];

/**
 * Builds the sample tree in a fresh profile in one language and takes the pictures `plan`
 * asks for, in its order: `{ view, theme, file, webp }`, `view` one of VIEWS, `theme` a
 * preset id. `webp` writes a WebP picture next to the PNG.
 */
export async function takePictures(chrome, lang, plan) {
  const words = SAMPLE_WORDS[lang];
  for (let i = 1; i < plan.length; i++) {
    if (STAGES.indexOf(VIEWS[plan[i].view].stage) < STAGES.indexOf(VIEWS[plan[i - 1].view].stage))
      throw new Error(`${plan[i].view} comes before ${plan[i - 1].view}`);
  }
  const profile = mkdtempSync(join(tmpdir(), 'tab-bat-shots-profile-'));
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
      ...QUIET_CHROME,
      '--enable-unsafe-extension-debugging',
      `--load-extension=${extensionDir}`,
      `--disable-extensions-except=${extensionDir}`,
    ],
  });
  try {
    const target = await browser.waitForTarget((t) => t.url().includes('/tree.html'), {
      timeout: 20000,
    });
    const view = await target.page();
    // The page can report no address for a moment after it was found; the target has it.
    const treeUrl = view.url() || target.url();
    const base = 'chrome-extension://' + new URL(treeUrl).host;
    const worker = await (
      await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(base))
    ).worker();
    await worker.evaluate(() => {
      const area = { left: 0, top: 0, width: 1600, height: 1000 };
      chrome.system.display.getInfo = async () => [
        { id: '1', isPrimary: true, dpiX: 96, bounds: area, workArea: area },
      ];
    });
    await view.evaluateOnNewDocument(() => {
      // Lets the script hand the tree messages as if they came from the background (the
      // other device is not real here).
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
      // The side panel (`panel=1`) believes it is in the window that `window=` names.
      const panelWindow = Number(new URLSearchParams(location.search).get('window'));
      if (panelWindow) {
        chrome.windows.getCurrent = () => chrome.windows.get(panelWindow);
      }
    });
    await view.setViewport({ ...TREE_SIZE, deviceScaleFactor: 2 });
    await view.emulateTimezone(TIME_ZONE);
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
    /** Asks the background as the settings page does. */
    const ask = async (message) => {
      const answer = await view.evaluate((m) => chrome.runtime.sendMessage(m), message);
      if (answer && answer.ok === false) throw new Error(answer.error);
    };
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

    // Open windows with real pages, then the saved part of the tree.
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
    await send({ type: 'import', data: backup(savedNodes(lang)) });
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

    const setTheme = (theme) =>
      view.evaluate((theme) => chrome.storage.local.set({ theme }), theme);
    const fake = () =>
      view.evaluate(
        (remote, machine) => {
          const post = (m) => window.__tabBatListeners.forEach((listener) => listener(m));
          post({
            type: 'remotes',
            remotes: [
              {
                machine: { id: 'm1', name: machine, browser: 'Chrome', app: '' },
                writtenAt: Date.now() - 4 * 60000,
                nodes: remote,
              },
            ],
          });
        },
        remoteNodes(lang),
        words.machine,
      );
    const clickText = (selector, text) =>
      view.evaluate(
        (s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t))?.click(),
        selector,
        text,
      );
    /** Right-clicks the row whose text holds `text`, and waits for its context menu. */
    const rightClickRow = async (text) => {
      const row = await view.evaluateHandle(
        (t) => [...document.querySelectorAll('.tree .row')].find((r) => r.textContent.includes(t)),
        text,
      );
      await row.asElement().click({ button: 'right' });
      await view.waitForSelector('.context-menu');
      await sleep(600);
    };
    /** Chooses an entry of the ⋯ menu by its label (MENU_LABELS, in this language). */
    const fromMenu = async (key) => {
      await view.click('.menu-button');
      await view.waitForSelector('.menu-items');
      const label = MENU_LABELS[key][lang];
      const found = await view.evaluate((l) => {
        const item = [...document.querySelectorAll('.menu-items [role="menuitem"]')].find(
          (b) => b.textContent.trim() === l,
        );
        item?.click();
        return Boolean(item);
      }, label);
      if (!found) throw new Error(`No entry “${label}” in the ⋯ menu`);
      await sleep(1200);
    };
    /** Folds or unfolds a list at its head. */
    const toggleList = (name) => clickText('.list-head .list-toggle', name);

    /** Opens a page in the view at a size, after `url` its settling. */
    const open = async (url, size, selector) => {
      await view.setViewport({ ...size, deviceScaleFactor: 2 });
      if (view.url() === url) await view.reload();
      else await view.goto(url);
      await view.waitForSelector(selector);
      await sleep(3500);
    };
    /** The tree window, as it is at the start of each picture of the tree. */
    const openTree = (size = TREE_SIZE) => open(treeUrl, size, '.tree li.window-item');

    /** Takes the picture (the mouse out of the way), PNG and if asked WebP, cut to `clip`. */
    const capture = async ({ file, webp }, size, clip) => {
      await view.mouse.move(clip ? 0 : size.width - 1, size.height - 1);
      await sleep(clip ? 300 : 500);
      const options = clip ? { clip } : {};
      await view.screenshot({ path: file, ...options });
      if (webp) {
        const path = file.replace(/\.png$/, '.webp');
        await view.screenshot({ path, type: 'webp', quality: 90, ...options });
      }
    };

    let backedUp = false;
    /** How each view is brought on screen and taken; `size` from VIEWS. */
    const take = {
      async tree(shot, size) {
        await openTree(size);
        await capture(shot, size);
      },
      async saved(shot, size) {
        await openTree(size);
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
        await capture(shot, size);
      },
      async search(shot, size) {
        await view.evaluate(() => chrome.storage.local.set({ searchMode: 'context' }));
        await openTree(size);
        // The tree's own field: the help has a search field of its own.
        await view.click('.search input[type="search"]');
        await view.keyboard.type(words.search, { delay: 40 });
        await sleep(800);
        await capture(shot, size);
        await view.evaluate(() => chrome.storage.local.remove('searchMode'));
      },
      // The quick list, as the toolbar popup shows it: its page in the tree's own tab, whose
      // window is not in the tree (no window of the sample grows a tab for it).
      async 'quick-list'(shot, size) {
        await open(`${base}/quicklist.html`, size, '.popup .quick');
        const height = await view.$eval('.popup', (e) => e.getBoundingClientRect().height);
        await capture(shot, size, { x: 0, y: 0, width: size.width, height: Math.ceil(height) });
      },
      // The pictures are taken in Chrome: without its side panel and with a sidebar, the
      // quick list words its buttons as Firefox shows them.
      async 'quick-list-firefox'(shot, size) {
        const { identifier } = await view.evaluateOnNewDocument(() => {
          // Newer Chrome has `browser` beside `chrome`; the extension takes whichever is there.
          for (const api of [globalThis.chrome, globalThis.browser].filter(Boolean)) {
            Object.defineProperty(api, 'sidePanel', { value: undefined, configurable: true });
            api.sidebarAction = { open: async () => {}, toggle: async () => {} };
          }
        });
        try {
          await take['quick-list'](shot, size);
        } finally {
          await view.removeScriptToEvaluateOnNewDocument(identifier);
        }
      },
      async 'side-panel'(shot, size) {
        const panel = opened.find((window) => window.panel);
        await open(`${treeUrl}?panel=1&window=${panel.id}`, size, '.tree li.window-item');
        await capture(shot, size);
      },
      async setup(shot, size) {
        await view.evaluate(() => chrome.storage.local.set({ setupPending: true }));
        await open(treeUrl, size, '.setup');
        await capture(shot, size);
        await view.evaluate(() => chrome.storage.local.set({ setupPending: false }));
      },
      // The first page of the settings with its section "Appearance" open, from the top down
      // to the end of the page or the last setting that fits whole in `size.height`.
      async settings(shot, size) {
        await open(`${base}/options.html#appearance`, size, 'main.settings nav');
        await view.evaluate(() => window.scrollTo(0, 0));
        await sleep(300);
        // Down to the end of the page, or to the lowest line within the limit that cuts
        // through nothing (no text, control or picture).
        const bottom = await view.evaluate((limit) => {
          const end = document.querySelector('main.settings').getBoundingClientRect().bottom;
          if (end <= limit) return Math.min(end + 32, limit + 32);
          const leaves = [...document.querySelectorAll('main.settings .body *')]
            .filter((e) => e.childElementCount === 0 || e.matches('select, svg'))
            .map((e) => e.getBoundingClientRect())
            .filter((r) => r.height > 0);
          const cuts = leaves.map((r) => r.bottom).filter((b) => b <= limit);
          cuts.sort((a, b) => b - a);
          const cut = cuts.find((c) => !leaves.some((r) => r.top < c && r.bottom > c + 0.5));
          if (cut === undefined) return limit;
          // A margin below, short of the next thing.
          const next = Math.min(...leaves.map((r) => r.top).filter((t) => t > cut));
          return Math.min(cut + 32, next - 2);
        }, size.height - 32);
        const height = Math.ceil(bottom);
        await capture(shot, size, { x: 0, y: 0, width: size.width, height });
      },
      async 'context-menu'(shot, size) {
        await openTree(size);
        await rightClickRow('Microbat');
        await capture(shot, size);
        await view.keyboard.press('Escape');
      },
      async 'window-menu'(shot, size) {
        await openTree(size);
        await rightClickRow(lang === 'de' ? 'Rezepte' : 'Recipes');
        await capture(shot, size);
        await view.keyboard.press('Escape');
      },
      async backups(shot, size) {
        await openTree(size);
        // A backup of the whole sample beside the one from the browser start, once: the
        // light and the dark picture show the same list.
        if (!backedUp) {
          await fromMenu('backupNow');
          await sleep(1500);
          // The extension dates its backups with the real clock: newest at REFERENCE, each
          // older one an hour before (the dialog reads these times).
          await view.evaluate(
            (reference) =>
              new Promise((done, fail) => {
                const request = indexedDB.open('tab-bat');
                request.onsuccess = () => {
                  const tx = request.result.transaction('backupInfo', 'readwrite');
                  const infos = tx.objectStore('backupInfo');
                  const all = infos.getAll();
                  all.onsuccess = () =>
                    all.result
                      .sort((a, b) => b.createdAt - a.createdAt)
                      .forEach((info, i) =>
                        infos.put({ ...info, createdAt: reference - i * 3600000 }),
                      );
                  tx.oncomplete = done;
                  tx.onerror = () => fail(tx.error);
                };
              }),
            REFERENCE,
          );
          backedUp = true;
        }
        await fromMenu('autoBackupsMenu');
        await capture(shot, size);
        await view.keyboard.press('Escape');
      },
      async 'clean-up'(shot, size) {
        await openTree(size);
        await fromMenu('cleanupMenu');
        await capture(shot, size);
        await view.keyboard.press('Escape');
      },
      async 'setup-finish'(shot, size) {
        await view.evaluate(() => chrome.storage.local.set({ setupPending: true }));
        await open(treeUrl, size, '.setup');
        for (let step = 1; step < 5; step++) {
          await view.click('.setup .btn-primary');
          await sleep(300);
        }
        await sleep(500);
        await capture(shot, size);
        await view.evaluate(() => chrome.storage.local.set({ setupPending: false }));
      },
      // The section "Storage location" of "Data and devices", cut to that section (without
      // the navigation), as on a device that has none yet.
      async 'storage-location'(shot, size) {
        await open(`${base}/options.html#sync`, size, 'main.settings nav');
        await sleep(500);
        const box = await view.evaluate(() => {
          const r = document.getElementById('sync').getBoundingClientRect();
          return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height };
        });
        const margin = 32;
        await capture(shot, size, {
          x: Math.max(0, Math.floor(box.x - margin)),
          y: Math.floor(box.y),
          width: Math.ceil(box.w + 2 * margin),
          height: Math.ceil(box.h),
        });
      },
      async lists(shot, size) {
        await openTree(size);
        await send({ type: 'collapse-all', scope: 'all', collapsed: true });
        await sleep(600);
        // The first list folded: the heads of the others and the other device show.
        await toggleList(words.lists.main);
        await sleep(300);
        await fake();
        await sleep(400);
        if (
          !(await view.evaluate(
            (m) =>
              [...document.querySelectorAll('.remotes .toggle')].some((e) =>
                e.textContent.includes(m),
              ),
            words.machine,
          ))
        ) {
          await clickText('.remotes .toggle', '');
          await sleep(300);
        }
        await clickText('.remotes .toggle', words.machine);
        await sleep(300);
        // One at a time: each click draws the rows again.
        for (let i = 0; i < 5; i++) {
          await view.evaluate(() => document.querySelector('.remotes .chevron.collapsed')?.click());
          await sleep(300);
        }
        await capture(shot, size);
        await toggleList(words.lists.main);
        await sleep(300);
      },
      async 'many-tabs'(shot, size) {
        await openTree(size);
        await send({ type: 'collapse-all', scope: 'all', collapsed: true });
        await sleep(1500);
        const shown = await view.evaluate(() => {
          const head = document.querySelector('.toolbar .overview');
          return head ? `${head.querySelector('.sr-only')?.textContent} (${head.title})` : '';
        });
        console.log(`${lang}: large tree: ${shown}`);
        await capture(shot, size);
      },
    };

    /** Lists: the first one renamed, a second one and a private one with saved windows. */
    const addLists = async () => {
      await openTree();
      await ask({
        type: 'lists-edit',
        edit: { kind: 'rename', listId: 'main', name: words.lists.main },
      });
      await ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: 'work', name: words.lists.work, archiveSize: 20 },
      });
      await ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: 'health', name: words.lists.private, archiveSize: 20 },
      });
      await ask({ type: 'lists-private', listId: 'health', private: true });
      await send({ type: 'import', target: 'work', data: backup(workNodes(lang)) });
      await send({ type: 'import', target: 'health', data: backup(privateNodes(lang)) });
      await sleep(2500);
    };
    /** The large tree: generated saved windows after the sample, up to the counts in LARGE. */
    const addLarge = async () => {
      await openTree();
      // The head's numbers as data, whatever its text or the language's grouping.
      const { windowsNow, tabsNow } = await view.evaluate(() => {
        const head = document.querySelector('.toolbar .overview');
        return { windowsNow: Number(head.dataset.windows), tabsNow: Number(head.dataset.tabs) };
      });
      await send({
        type: 'import',
        target: 'main',
        data: backup(largeNodes(lang, LARGE.windows - windowsNow, LARGE.tabs - tabsNow)),
      });
      const startedAt = Date.now();
      while (Date.now() - startedAt < 180000) {
        await sleep(2000);
        if ((await nodes()).length > LARGE.tabs + LARGE.windows) break;
      }
    };

    let stage = 'sample';
    for (const shot of plan) {
      const wanted = VIEWS[shot.view].stage;
      if (stage === 'sample' && wanted !== 'sample') {
        await addLists();
        stage = 'lists';
      }
      if (stage === 'lists' && wanted === 'large') {
        await addLarge();
        stage = 'large';
      }
      await setTheme(shot.theme);
      await take[shot.view](shot, VIEWS[shot.view].size);
    }
  } finally {
    await browser.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

/** A failure of the network or the browser connection, which a second try often gets past. */
const transient = (error) =>
  /connection closed|target closed|session closed|navigation timeout|timeout exceeded|net::ERR_/i.test(
    String(error?.message ?? error),
  );

/** Runs `run`, and once more if it failed on a lost connection or a timeout. */
export async function withRetry(label, run) {
  try {
    await run();
  } catch (error) {
    if (!transient(error)) throw error;
    console.warn(`${label}: ${error.message} – trying once more …`);
    await run();
  }
}
