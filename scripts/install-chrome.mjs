// Builds Tab-Bat for the everyday Chrome and puts it into a fixed folder, which git ignores:
// local/out/chrome/dev in the repository, or local/out/chrome/stable with --stable, for another
// set of browsers that runs the released state. The script checks out nothing: it builds what is
// in the working tree, so run it with --stable on the released state (branch main).
// TAB_BAT_INSTALL_DIR overrides the folder. Load the folder once at chrome://extensions ("Load
// unpacked"); afterwards, running this script again is enough: the installed Tab-Bat notices the
// new build, makes a backup named "before the update to <version>" (from the version in
// local-build.json) and reloads itself. Both folders build the same extension id, so a browser
// profile holds one of them at a time.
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
const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--stable')) {
  console.error('The only argument is --stable. Aborting.');
  process.exit(1);
}
const stable = args.includes('--stable');
const command = stable ? 'npm run install:chrome-stable' : 'npm run install:chrome';
const override = process.env.TAB_BAT_INSTALL_DIR;
const target = resolve(override ?? join('local', 'out', 'chrome', stable ? 'stable' : 'dev'));
// Where the build went before; a browser that loads it from there gets no new builds.
const oldTarget = resolve('local', 'chrome');

// Never write into a folder that holds something else.
const firstInstall = !existsSync(join(target, BUILD_FILE));
const moved = !override && !stable && firstInstall && existsSync(join(oldTarget, BUILD_FILE));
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
if (moved) {
  console.log(`
The folder has moved, from ${oldTarget}
to ${target}
The installed Tab-Bat gets no new builds from the old folder. Once, in each browser profile
that has it:
  1. Open chrome://extensions
  2. Click "Load unpacked" and choose the new folder
     Do not click "Remove" on the old entry: that deletes its data. The new folder takes its
     place, and the data stays.
After that, \`${command}\` is enough. You can then delete the old folder.`);
} else if (firstInstall) {
  console.log(`
Once, in Chrome:
  1. Open chrome://extensions
  2. Turn on Developer mode (top right)
  3. Click "Load unpacked" and choose this folder: ${target}
After that, \`${command}\` is enough; Tab-Bat reloads itself within a few seconds.`);
} else {
  console.log('The installed Tab-Bat reloads itself within a few seconds.');
}
