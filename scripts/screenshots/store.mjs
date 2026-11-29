// The store output of the screenshots (scripts/screenshots.mjs): the pictures for the Chrome
// Web Store and Firefox Add-ons, with a caption, composed on Tab-Bat blue. Each store gets
// folders of its own under local/store/, so that the sets cannot be mixed up (which picture
// goes where: docs/store/README.md):
//
//   chrome/de/, chrome/en/: 01–05 (1280×800, the Chrome Web Store takes five) and
//     promo-440x280 (its small promo tile); extra/06-colors only if it takes a sixth
//   firefox/: 01–06 in English (AMO keeps one set of pictures for all languages), with
//     captions true for Firefox (no local folder as storage location) and the quick list's
//     words as Firefox shows them (its sidebar)
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { LANGUAGES, sleep, takePictures } from './sample.mjs';

const outRoot = resolve('local/store');
const icon = readFileSync(resolve('assets/icon.svg'), 'utf8');

/**
 * The words on the pictures (German for the German screenshots, on purpose). `firefox`
 * replaces scenes for the Firefox set, which is English only.
 */
const TEXT = {
  de: {
    scenes: [
      [
        'Alle Fenster und Tabs als Baum',
        'Offene und gespeicherte Fenster auf einen Blick, benannt, sortiert und verschachtelt.',
      ],
      [
        'Fenster schließen, später weitermachen',
        'Benannte Fenster bleiben gespeichert, die anderen eine Zeit lang im Archiv. Mit Notizen, Abschnitten und Favoriten. Strg+Z macht rückgängig, automatische Backups sichern den Rest.',
      ],
      [
        'Schnell gefunden',
        'Suche über alle Fenster und Tabs. Die Schnellwahl am Symbol zeigt offene und benannte Fenster und Favoriten mit einem Klick.',
      ],
      [
        'Deine Listen, auf allen Geräten',
        'Standardmäßig Ende-zu-Ende-verschlüsselt, über deinen eigenen Speicherort: Ordner, WebDAV oder Tab-Bat-Server. Private Listen haben einen eigenen Schlüssel.',
      ],
      [
        'Auch für sehr viele Tabs',
        'Hunderte Fenster und Tausende Tabs bleiben flüssig. Eine vorhandene Sammlung lässt sich als Datei importieren.',
      ],
      ['Hell, dunkel oder bunt', 'Sieben Farbschemata, eigene Farben, Deutsch und Englisch.'],
    ],
    tagline: 'Fenster und Tabs als Baum',
  },
  en: {
    scenes: [
      [
        'All your windows and tabs as a tree',
        'Open and saved windows at a glance: named, sorted and nested.',
      ],
      [
        'Close windows, pick up later',
        'Named windows stay saved, the others go to the archive for a while. With notes, sections and favorites. Ctrl+Z undoes, automatic backups keep the rest safe.',
      ],
      [
        'Found in no time',
        'Search across all windows and tabs. The quick list at the toolbar icon shows open and named windows and favorites in one click.',
      ],
      [
        'Your lists, on all your devices',
        'End-to-end encrypted by default, through your own storage location: a folder, WebDAV or a Tab-Bat server. Private lists have a key of their own.',
      ],
      [
        'Built for lots of tabs',
        'Hundreds of windows and thousands of tabs stay smooth. An existing collection can be imported from a file.',
      ],
      ['Light, dark or colorful', 'Seven color schemes, your own colors, English and German.'],
    ],
    // Firefox has no local folder as storage location.
    firefox: {
      3: [
        'Your lists, on all your devices',
        'End-to-end encrypted by default, through your own storage location: WebDAV or a Tab-Bat server. Private lists have a key of their own.',
      ],
    },
    tagline: 'Windows and tabs as a tree',
  },
};

const THEMES = ['light', 'dark', 'sepia', 'slate'];

/** The views of Tab-Bat the store pictures are made of, in the order they are taken. */
const plan = (work) =>
  [
    ['tree', 'tree', 'dark'],
    ['saved', 'saved', 'light'],
    ['search', 'search', 'dark'],
    ['quick', 'quick-list', 'dark'],
    ['quick-firefox', 'quick-list-firefox', 'dark'],
    ...THEMES.map((theme) => [`theme-${theme}`, 'tree', theme]),
    ['lists', 'lists', 'dark'],
    ['large', 'many-tabs', 'dark'],
  ].map(([name, view, theme]) => ({ name, view, theme, file: join(work, `list-${name}.png`) }));

/** What every picture has: the size, Tab-Bat blue, and the words with the name on top. */
const BASE = `
    body { margin: 0; width: 1280px; height: 800px; overflow: hidden; box-sizing: border-box;
      font-family: 'Segoe UI', system-ui, sans-serif; color: #fff;
      background: radial-gradient(circle at 15% 20%, #5b77f5 0%, #3448c4 45%, #1e2a7a 100%); }
    .brand { display: flex; align-items: center; gap: 12px; font-size: 22px; font-weight: 600; opacity: .9; margin-bottom: 28px; }
    .brand svg { width: 44px; height: 44px; }
    h1 { font-size: 46px; line-height: 1.12; margin: 0 0 20px; font-weight: 700; }
    p { font-size: 22px; line-height: 1.45; margin: 0; opacity: .88; }
    .window { width: 420px; height: 720px; border-radius: 12px; overflow: hidden; background: #000;
      box-shadow: 0 24px 60px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.12); }
    .window img { width: 420px; height: 720px; display: block; }`;

const words = ([title, text]) =>
  `<div class="words"><div class="brand">${icon}Tab-Bat</div><h1>${title}</h1><p>${text}</p></div>`;

/**
 * A picture: the words on the left and a tree window on the right, on Tab-Bat blue; with
 * several windows (`row`), the words on top and the windows side by side below.
 */
function scene(caption, images, row = false) {
  const windows = images
    .map((src) => `<div class="window"><img src="${pathToFileURL(src)}"></div>`)
    .join('');
  return `<!doctype html><meta charset="utf-8"><style>${BASE}
    body { display: flex; align-items: center; gap: 56px; padding: 0 64px; }
    .words { flex: 1; min-width: 0; }
    .windows { display: flex; gap: 18px; flex: none; }
    body.row { flex-direction: column; justify-content: center; gap: 36px; text-align: center; }
    body.row .words { flex: none; }
    body.row .brand { justify-content: center; margin-bottom: 16px; }
    body.row h1 { font-size: 40px; margin-bottom: 10px; }
    body.row .window { width: 262px; height: 450px; }
    body.row .window img { width: 262px; height: 450px; }
  </style><body class="${row ? 'row' : ''}">${words(caption)}
  <div class="windows">${windows}</div></body>`;
}

/**
 * The search picture: the tree window with its search at the upper right, and in front of
 * it, lower left, the quick list hanging from a plain toolbar strip with Tab-Bat's icon.
 */
function layeredScene(caption, tree, quick) {
  return `<!doctype html><meta charset="utf-8"><style>${BASE}
    body { position: relative; }
    .words { position: absolute; left: 64px; top: 50%; transform: translateY(-50%); width: 440px; }
    .window { position: absolute; right: 44px; top: 24px; }
    .quick { position: absolute; left: 560px; bottom: 30px; width: 380px; }
    .strip { display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 8px 0 14px; border-radius: 10px;
      background: #2b2d3a; box-shadow: 0 14px 34px rgba(0,0,0,.4), 0 0 0 1px rgba(255,255,255,.12); }
    .strip .address { flex: 1; height: 22px; border-radius: 11px; background: rgba(255,255,255,.1); }
    .strip .button { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px;
      border-radius: 50%; background: rgba(255,255,255,.16); }
    .strip .button svg { width: 22px; height: 22px; }
    .card { margin: 6px 0 0 auto; width: 360px; border-radius: 10px; overflow: hidden; background: #000;
      box-shadow: 0 28px 64px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.14); }
    .card img { width: 360px; display: block; }
  </style><body>${words(caption)}
  <div class="window"><img src="${pathToFileURL(tree)}"></div>
  <div class="quick"><div class="strip"><div class="address"></div><div class="button">${icon}</div></div>
  <div class="card"><img src="${pathToFileURL(quick)}"></div></div></body>`;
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

/** The folders a language's pictures go to; each is cleared before its pictures are written. */
const outputs = (lang) => [
  { store: 'chrome', dir: join(outRoot, 'chrome', lang) },
  ...(lang === 'en' ? [{ store: 'firefox', dir: join(outRoot, 'firefox') }] : []),
];

/** Takes the store pictures of one language and writes them into its folders. */
export async function storePictures(chrome, lang) {
  // The flat folder per language that earlier versions wrote.
  rmSync(join(outRoot, lang), { recursive: true, force: true });
  const work = mkdtempSync(join(tmpdir(), 'tab-bat-shots-'));
  try {
    console.log(`${lang}: building the tree and taking pictures …`);
    const shots = plan(work);
    await takePictures(chrome, lang, shots);
    const files = Object.fromEntries(shots.map((shot) => [shot.name, shot.file]));
    const composer = await puppeteer.launch({
      executablePath: chrome,
      headless: true,
      args: ['--allow-file-access-from-files'],
    });
    try {
      for (const { store, dir } of outputs(lang)) {
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir, { recursive: true });
        const scenes = TEXT[lang].scenes.map(
          (caption, i) => (store === 'firefox' && TEXT[lang].firefox?.[i]) || caption,
        );
        const colors = scene(
          scenes[5],
          THEMES.map((t) => files[`theme-${t}`]),
          true,
        );
        const pictures = [
          ['01-tree', scene(scenes[0], [files.tree])],
          ['02-saved', scene(scenes[1], [files.saved])],
          [
            '03-search',
            layeredScene(
              scenes[2],
              files.search,
              store === 'firefox' ? files['quick-firefox'] : files.quick,
            ),
          ],
          ['04-lists', scene(scenes[3], [files.lists])],
          ['05-many-tabs', scene(scenes[4], [files.large])],
          // The Chrome Web Store takes five: the sixth apart, in case it takes more one day.
          [store === 'chrome' ? 'extra/06-colors' : '06-colors', colors],
        ];
        for (const [name, html] of pictures) {
          const file = join(dir, `${name}-1280x800.png`);
          mkdirSync(dirname(file), { recursive: true });
          await render(composer, html, file, 1280, 800);
        }
        if (store === 'chrome')
          await render(
            composer,
            promo(TEXT[lang].tagline),
            join(dir, 'promo-440x280.png'),
            440,
            280,
          );
        console.log(`${lang}: done in ${dir}`);
      }
    } finally {
      await composer.close();
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Every language has its captions.
for (const lang of LANGUAGES) if (!TEXT[lang]) throw new Error(`No store captions for ${lang}`);
