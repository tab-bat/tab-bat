// Renders the pictures the site needs besides the screenshots, into public/:
//
// - og-en.png, og-de.png (1200×630): the preview when a page is shared (Open Graph),
//   the real tree screenshot (src/assets/screenshots/<lang>/light/tree.png) beside name and claim
// - apple-touch-icon.png (180×180) and favicon-96.png from public/icon.svg, unchanged
//   (Google shows a site's PNG icon only at a multiple of 48 px; browsers scale it down)
//
// It uses the test Chrome and puppeteer-core of the extension in the repository root (after
// `npm ci` and `npm run browsers:install` there), so the website needs no browser of its own.
// Run it by hand after the screenshots or the claim changed: npm run render:images
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '..');
const require = createRequire(path.join(repo, 'package.json'));
const puppeteer = require('puppeteer-core');
const { getInstalledBrowsers } = require('@puppeteer/browsers');

const chrome = (await getInstalledBrowsers({ cacheDir: path.join(repo, '.browsers') })).find(
  (b) => b.browser === 'chrome',
);
if (!chrome) {
  console.error(`render: no test Chrome in ${repo}/.browsers (npm run browsers:install there).`);
  process.exit(2);
}

const dataUrl = (file, type) =>
  `data:${type};base64,${readFileSync(path.join(root, file)).toString('base64')}`;
const icon = dataUrl('public/icon.svg', 'image/svg+xml');

// The claim is the home page's heading (src/content/home.ts).
const claims = {
  en: {
    heading: 'All your windows and tabs as one tree.',
    sub: 'For Chrome and Firefox · open source',
  },
  de: {
    heading: 'Alle Fenster und Tabs als ein Baum.',
    sub: 'Für Chrome und Firefox · Open Source',
  },
};

const ogPage = (lang) => `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; display: flex; align-items: center;
    gap: 56px; padding: 0 0 0 72px; color: #fff;
    font-family: system-ui, 'Segoe UI', sans-serif;
    background: radial-gradient(circle at 20% 15%, #5a75f5 0, #3d55d9 45%, #2f43b8 100%); }
  .text { flex: 1; }
  .name { display: flex; align-items: center; gap: 16px; font-size: 34px; font-weight: 700; }
  .name img { width: 64px; height: 64px; }
  h1 { margin-top: 40px; font-size: 64px; line-height: 1.08; font-weight: 800; letter-spacing: -0.02em; }
  p { margin-top: 28px; font-size: 28px; color: #dfe4ff; }
  .shot { align-self: flex-start; margin-top: 64px; width: 440px; height: 640px; overflow: hidden;
    border-radius: 18px 0 0 0; box-shadow: 0 30px 80px rgb(0 0 0 / 0.45); }
  .shot img { display: block; width: 440px; }
</style></head><body>
  <div class="text">
    <div class="name"><img src="${icon}" alt="">Tab-Bat</div>
    <h1>${claims[lang].heading}</h1>
    <p>${claims[lang].sub}</p>
  </div>
  <div class="shot"><img src="${dataUrl(`src/assets/screenshots/${lang}/light/tree.png`, 'image/png')}" alt=""></div>
</body></html>`;

const iconPage = `<!doctype html><html><head><style>
  * { margin: 0; } html, body { width: 100%; height: 100%; background: transparent; }
  img { display: block; width: 100%; height: 100%; }
</style></head><body><img src="${icon}" alt=""></body></html>`;

// iOS lays its own rounded mask over a touch icon and fills transparency with black. So the
// icon's 4-unit margin is cut off and its corners are filled with its own gradient; after
// the mask it looks as the icon does.
const touchPage = `<!doctype html><html><head><style>
  * { margin: 0; } html, body { width: 180px; height: 180px; overflow: hidden;
    background: linear-gradient(#4f6bf2, #2f43b8); }
  img { display: block; width: 192px; height: 192px; margin: -6px; }
</style></head><body><img src="${icon}" alt=""></body></html>`;

const browser = await puppeteer.launch({ executablePath: chrome.executablePath, headless: true });
const render = async (html, width, height, file, transparent = false) => {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(root, 'public', file), omitBackground: transparent });
  await page.close();
  console.log(`render: public/${file}`);
};
for (const lang of ['en', 'de']) await render(ogPage(lang), 1200, 630, `og-${lang}.png`);
await render(touchPage, 180, 180, 'apple-touch-icon.png');
await render(iconPage, 96, 96, 'favicon-96.png', true);
await browser.close();
