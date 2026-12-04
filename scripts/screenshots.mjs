// Screenshots of Tab-Bat from the real extension: builds a fresh test profile with a sample
// tree in Chrome for Testing (`npm run browsers:install`, headless) and takes pictures of its
// views. The sample pages are real public sites, loaded over the network, so that titles and
// icons are real. A language that fails on a lost connection or a timeout is tried once more.
//
//   node scripts/screenshots.mjs store [de|en]    (`npm run screenshots`): the captioned
//     pictures for the stores in local/store/ (scripts/screenshots/store.mjs)
//   node scripts/screenshots.mjs website [de|en]  (`npm run screenshots:website`): the plain
//     views for the website in website/src/assets/screenshots/<de|en>/<light|dark>/
//     (website.mjs there)
//
// The sample and how each view is taken: scripts/screenshots/sample.mjs.
import { chromePath, LANGUAGES, withRetry } from './screenshots/sample.mjs';
import { storePictures } from './screenshots/store.mjs';
import { websitePictures } from './screenshots/website.mjs';

const OUTPUTS = { store: storePictures, website: websitePictures };

const [output, ...rest] = process.argv.slice(2);
if (!(output in OUTPUTS)) {
  console.error(`Usage: node scripts/screenshots.mjs <${Object.keys(OUTPUTS).join('|')}> [lang …]`);
  process.exit(1);
}
const chrome = chromePath();
const languages = rest.filter((arg) => LANGUAGES.includes(arg));
for (const lang of languages.length > 0 ? languages : LANGUAGES) {
  await withRetry(lang, () => OUTPUTS[output](chrome, lang));
}
