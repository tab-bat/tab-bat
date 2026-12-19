// Renders assets/icon.svg into the PNG sizes the extension needs (public/icon/<size>.png),
// with the headless Chrome for Testing from `npm run browsers:install`.
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const SIZES = [16, 32, 48, 128, 256, 512];

const chromeDir = resolve('.browsers', 'chrome');
const buildId = readdirSync(chromeDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  .map((entry) => entry.name.slice(entry.name.indexOf('-') + 1))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .at(-1);
if (!buildId) throw new Error('Chrome for Testing fehlt: erst `npm run browsers:install`.');

const svg = readFileSync(resolve('assets', 'icon.svg'), 'utf8');
mkdirSync(resolve('public', 'icon'), { recursive: true });

const browser = await puppeteer.launch({
  executablePath: computeExecutablePath({
    cacheDir: resolve('.browsers'),
    browser: Browser.CHROME,
    buildId,
  }),
  headless: true,
});
const page = await browser.newPage();
for (const size of SIZES) {
  await page.setViewport({ width: size, height: size });
  await page.setContent(
    `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({
    path: resolve('public', 'icon', `${size}.png`),
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  console.log(`public/icon/${size}.png`);
}
await browser.close();
