// Builds Tab-Bat for the everyday Chrome and puts it into a fixed folder (by default
// local/chrome in the repository, which git ignores; TAB_BAT_INSTALL_DIR overrides it). Load that
// folder once at chrome://extensions ("Load unpacked"); afterwards, running this script again
// is enough: the installed Tab-Bat notices the new build, makes a backup named "before the
// update to <version>" (from the version in local-build.json) and reloads itself.
import { execSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

const BUILD_FILE = 'local-build.json';
const source = resolve('.output', 'chrome-mv3-everyday');
const target = resolve(process.env.TAB_BAT_INSTALL_DIR ?? join('local', 'chrome'));

// Never write into a folder that holds something else.
const firstInstall = !existsSync(join(target, BUILD_FILE));
if (existsSync(target) && firstInstall && readdirSync(target).length > 0) {
  console.error(`${target} is not empty and holds no Tab-Bat installation. Aborting.`);
  process.exit(1);
}

execSync('npx wxt build --mode everyday', { stdio: 'inherit' });

/** All files below a folder, as paths relative to it. */
function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
// Files of older builds (hashed names) go away; the build file is written last.
const current = new Set(filesIn(source));
for (const file of filesIn(target)) {
  if (!current.has(file) && file !== BUILD_FILE) rmSync(join(target, file));
}
const { version } = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));
writeFileSync(
  join(target, BUILD_FILE),
  JSON.stringify({ version, builtAt: new Date().toISOString() }, null, 2),
);

console.log(`\nTab-Bat ${version} is in ${target}`);
if (firstInstall) {
  console.log(`
Once, in Chrome:
  1. Open chrome://extensions
  2. Turn on Developer mode (top right)
  3. Click "Load unpacked" and choose this folder: ${target}
After that, \`npm run install:chrome\` is enough; Tab-Bat reloads itself within a few seconds.`);
} else {
  console.log('The installed Tab-Bat reloads itself within a few seconds.');
}
