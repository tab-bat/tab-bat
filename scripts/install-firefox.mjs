// Builds Tab-Bat for an everyday Firefox (Developer Edition or Nightly, where unsigned
// extensions are allowed) and puts it into a fixed folder (local/firefox in the repository,
// which git ignores; TAB_BAT_FIREFOX_DIR overrides it). The first time, it also puts a small
// proxy file into the Firefox profile that points at this folder (Firefox must be closed
// then); afterwards, running this script again is enough: the installed Tab-Bat notices the
// new build, makes a backup before the update and reloads itself, as the Chrome one does
// (install-chrome.mjs).
import { execSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const GECKO_ID = 'tab-bat@tab-bat';
const BUILD_FILE = 'local-build.json';
const source = resolve('.output', 'firefox-mv3-everyday');
const target = resolve(process.env.TAB_BAT_FIREFOX_DIR ?? join('local', 'firefox-addon'));

/** The profile of the Developer Edition (or the one named in TAB_BAT_FIREFOX_PROFILE). */
function profileDir() {
  if (process.env.TAB_BAT_FIREFOX_PROFILE) return process.env.TAB_BAT_FIREFOX_PROFILE;
  const base = process.env.APPDATA
    ? join(process.env.APPDATA, 'Mozilla', 'Firefox')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support', 'Firefox')
      : join(homedir(), '.mozilla', 'firefox');
  const ini = readFileSync(join(base, 'profiles.ini'), 'utf8');
  const path = ini.match(/^Path=(.*dev-edition-default.*)$/m)?.[1]?.trim();
  if (!path) throw new Error('No Developer Edition profile found (set TAB_BAT_FIREFOX_PROFILE).');
  return resolve(base, path);
}

const firstInstall = !existsSync(join(target, BUILD_FILE));
if (existsSync(target) && firstInstall && readdirSync(target).length > 0) {
  console.error(`${target} is not empty and holds no Tab-Bat installation. Aborting.`);
  process.exit(1);
}

execSync('npx wxt build -b firefox --mode everyday', { stdio: 'inherit' });

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

mkdirSync(target, { recursive: true });
cpSync(source, target, { recursive: true });
const current = new Set(filesIn(source));
for (const file of filesIn(target)) {
  if (!current.has(file) && file !== BUILD_FILE) rmSync(join(target, file));
}
const { version } = JSON.parse(readFileSync(join(source, 'manifest.json'), 'utf8'));
writeFileSync(
  join(target, BUILD_FILE),
  JSON.stringify({ version, builtAt: new Date().toISOString() }, null, 2),
);
// Firefox reads the version anew only when the folder looks changed at its start; copying
// over files leaves the folder's own date as it was (about:addons kept showing 0.37.0).
const touched = new Date();
utimesSync(target, touched, touched);
utimesSync(join(target, 'manifest.json'), touched, touched);
console.log(`\nTab-Bat ${version} is in ${target}`);

// The proxy file: the profile's extensions folder points at the build folder.
const extensions = join(profileDir(), 'extensions');
const proxy = join(extensions, GECKO_ID);
if (!existsSync(proxy) || readFileSync(proxy, 'utf8').trim() !== target) {
  // Only the Developer Edition counts; an ordinary Firefox may run alongside.
  const running = (() => {
    try {
      return execSync(
        'powershell -NoProfile -Command "(Get-Process firefox -ErrorAction SilentlyContinue).Path"',
        { encoding: 'utf8' },
      ).includes('Developer Edition');
    } catch {
      return false;
    }
  })();
  if (running && process.env.TAB_BAT_FIREFOX_FORCE !== '1') {
    console.log(`
Once: please close Firefox Developer Edition and run the script again.
(The proxy file goes into ${extensions}; then start Firefox and allow Tab-Bat
if Firefox asks.)`);
    process.exit(0);
  }
  mkdirSync(extensions, { recursive: true });
  // A Tab-Bat installed from a file goes; its data stays (it belongs to the id).
  rmSync(join(extensions, `${GECKO_ID}.xpi`), { force: true });
  writeFileSync(proxy, target);
  console.log(`
Proxy file written: ${proxy}
Now start Firefox Developer Edition. If Firefox asks about the new extension, allow it.
After that, \`npm run install:firefox\` is enough; Tab-Bat reloads itself within a few seconds.`);
} else {
  console.log('The installed Tab-Bat reloads itself within a few seconds.');
}
