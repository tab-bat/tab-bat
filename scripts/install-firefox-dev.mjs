// Builds Tab-Bat for an everyday Firefox (Developer Edition or Nightly, where unsigned
// extensions are allowed) and puts it into a fixed folder (local/out/firefox/dev in the
// repository, which git ignores; TAB_BAT_FIREFOX_DIR overrides it). The first time, it also puts a small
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
import { delimiter, join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { allowsUnsigned, devEditionProfiles } from '../src/lib/firefox-profiles.ts';

const GECKO_ID = 'tab-bat@tab-bat';
const BUILD_FILE = 'local-build.json';
const source = resolve('.output', 'firefox-mv3-everyday');
const override = process.env.TAB_BAT_FIREFOX_DIR;
const target = resolve(override ?? join('local', 'out', 'firefox', 'dev'));
// Where the build went before; a proxy file that still points there is rewritten below.
const oldTarget = resolve('local', 'firefox-addon');

/**
 * The profiles of the Developer Edition: every profile of its profile group, when Firefox's
 * profile manager is in use (src/lib/firefox-profiles.ts), or the ones named in
 * TAB_BAT_FIREFOX_PROFILE (several separated by the path delimiter, ";" on Windows).
 */
function profileDirs() {
  if (process.env.TAB_BAT_FIREFOX_PROFILE) {
    return process.env.TAB_BAT_FIREFOX_PROFILE.split(delimiter).filter(Boolean);
  }
  const base = process.env.APPDATA
    ? join(process.env.APPDATA, 'Mozilla', 'Firefox')
    : process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support', 'Firefox')
      : join(homedir(), '.mozilla', 'firefox');
  const ini = readFileSync(join(base, 'profiles.ini'), 'utf8');
  const groupPaths = (storeId) => {
    const file = join(base, 'Profile Groups', `${storeId}.sqlite`);
    if (!existsSync(file)) return undefined;
    try {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return db
          .prepare('SELECT path FROM Profiles')
          .all()
          .map((row) => String(row.path));
      } finally {
        db.close();
      }
    } catch {
      // Locked or another layout: the profile profiles.ini names is still found.
      return undefined;
    }
  };
  const paths = devEditionProfiles(ini, groupPaths);
  if (paths.length === 0) {
    throw new Error('No Developer Edition profile found (set TAB_BAT_FIREFOX_PROFILE).');
  }
  return paths.map((path) => resolve(base, path));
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

// The proxy file: each profile's extensions folder points at the build folder.
const profiles = profileDirs();
const missing = profiles
  .map((profile) => join(profile, 'extensions'))
  .filter((extensions) => {
    const proxy = join(extensions, GECKO_ID);
    return !existsSync(proxy) || readFileSync(proxy, 'utf8').trim() !== target;
  });
/** A profile's file as text; '' if it has none (a new profile has no prefs yet). */
const textOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
// Firefox shows the unsigned build as disabled in a profile without this setting.
const signedOnly = profiles.filter(
  (profile) => !allowsUnsigned(['prefs.js', 'user.js'].map((name) => textOf(join(profile, name)))),
);
if (signedOnly.length > 0) {
  console.warn(`
Warning: these profiles take only signed extensions, so Firefox shows Tab-Bat as disabled there:
  ${signedOnly.join('\n  ')}
In each of them, open about:config and set xpinstall.signatures.required to false.`);
}
// Also on the second run, after the first one asked for Firefox to be closed.
const pointsAtOld = (extensions) => {
  const proxy = join(extensions, GECKO_ID);
  return existsSync(proxy) && readFileSync(proxy, 'utf8').trim() === oldTarget;
};
if (
  !override &&
  existsSync(join(oldTarget, BUILD_FILE)) &&
  (firstInstall || missing.some(pointsAtOld))
) {
  console.log(`
The folder has moved, from ${oldTarget}
to ${target}
Firefox loads it from there once the proxy file points at it and Firefox has started again;
do not remove Tab-Bat in Firefox, which would delete its data. After that you can delete the
old folder.`);
}
if (missing.length > 0) {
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
Once: please close Firefox Developer Edition (all its profiles) and run the script again.
(The proxy file goes into ${missing.join(', ')}; then start Firefox and allow Tab-Bat
if Firefox asks.)`);
    process.exit(0);
  }
  for (const extensions of missing) {
    mkdirSync(extensions, { recursive: true });
    // A Tab-Bat installed from a file goes; its data stays (it belongs to the id).
    rmSync(join(extensions, `${GECKO_ID}.xpi`), { force: true });
    writeFileSync(join(extensions, GECKO_ID), target);
    console.log(`Proxy file written: ${join(extensions, GECKO_ID)}`);
  }
  console.log(`
Now start Firefox Developer Edition. If Firefox asks about the new extension, allow it.
After that, \`npm run install:firefox-dev\` is enough; Tab-Bat reloads itself within a few seconds.`);
} else {
  console.log('The installed Tab-Bat reloads itself within a few seconds.');
}
