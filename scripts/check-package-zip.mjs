/**
 * Checks an extension package for the stores: it carries LICENSE, NOTICE and
 * THIRD-PARTY-LICENSES.txt (written by the build, see wxt.config.ts). The rule is in
 * `src/lib/publish-check.ts` (`packageZipProblems`), with its tests.
 *
 *   node scripts/check-package-zip.mjs chrome|firefox
 *
 * It checks the newest `…-<browser>.zip` in `.output/`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { packageZipProblems, zipEntries } from '../src/lib/publish-check.ts';

const browser = process.argv[2];
if (browser !== 'chrome' && browser !== 'firefox') {
  console.error('Usage: node scripts/check-package-zip.mjs chrome|firefox');
  process.exit(2);
}
const zips = readdirSync('.output')
  .filter((name) => name.endsWith(`-${browser}.zip`))
  .map((name) => join('.output', name))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
const zip = zips[0];
if (zip === undefined) {
  console.error(`No ${browser} package in .output/`);
  process.exit(1);
}
const problems = packageZipProblems(zipEntries(readFileSync(zip)));
if (problems.length > 0) {
  console.error(`Package ${zip} lacks licence files:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Package ${zip}: licence files present.`);
