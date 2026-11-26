// Says whether both test browsers are in `.browsers/`, and ends with 1 when one is missing.
// CI runs it after `npm run browsers:install`, before the browser tests: a browser that
// failed to download must fail the job, not turn its tests off.
//
//   node tests/browser/check-browsers.mjs
import { chromePath } from './lib.mjs';
import { firefoxPath } from './firefox.mjs';

const found = { Chrome: undefined, Firefox: firefoxPath() };
try {
  found.Chrome = chromePath();
} catch {
  // Reported below, as for Firefox.
}
let missing = 0;
for (const [name, path] of Object.entries(found)) {
  console.log(`${name}: ${path ?? 'MISSING (npm run browsers:install)'}`);
  if (!path) missing++;
}
process.exit(missing > 0 ? 1 : 0);
