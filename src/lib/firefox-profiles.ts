/**
 * Which Firefox profiles `npm run install:firefox-dev` installs into: those of the Developer
 * Edition (scripts/install-firefox-dev.mjs reads the files, this decides).
 *
 * Without Firefox's profile manager, profiles.ini names the Developer Edition's profile by
 * its folder (`…dev-edition-default`). With it, profiles.ini keeps one entry per profile
 * group, named `dev-edition-default`, whose `Path` is the profile used last and whose
 * `StoreID` names the group's database (`Profile Groups/<StoreID>.sqlite`), which lists every
 * profile of the group. Then every profile there gets Tab-Bat, not only the one used last.
 */

export interface ProfilesIniEntry {
  name?: string;
  path?: string;
  storeId?: string;
}

/** The [ProfileN] sections of a profiles.ini. */
export function profileEntries(ini: string): ProfilesIniEntry[] {
  const entries: ProfilesIniEntry[] = [];
  let current: ProfilesIniEntry | undefined;
  for (const raw of ini.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[(.+)\]$/.exec(line)?.[1];
    if (section !== undefined) {
      current = /^Profile\d+$/.test(section) ? {} : undefined;
      if (current) entries.push(current);
      continue;
    }
    if (!current) continue;
    const pair = /^([^=]+)=(.*)$/.exec(line);
    if (!pair) continue;
    const [, key, value] = pair;
    if (key === 'Name') current.name = value;
    else if (key === 'Path') current.path = value;
    else if (key === 'StoreID') current.storeId = value;
  }
  return entries;
}

/**
 * The profile folders (relative to the Firefox folder) of the Developer Edition.
 * `groupPaths(storeId)` gives the paths a profile group's database lists, or undefined
 * when it cannot be read.
 */
export function devEditionProfiles(
  ini: string,
  groupPaths: (storeId: string) => string[] | undefined,
): string[] {
  const found = new Set<string>();
  for (const entry of profileEntries(ini)) {
    const named = entry.name === 'dev-edition-default';
    if (entry.storeId && named) {
      for (const path of groupPaths(entry.storeId) ?? []) found.add(normalized(path));
    }
    if (entry.path && (named || entry.path.includes('dev-edition-default'))) {
      found.add(normalized(entry.path));
    }
  }
  return [...found];
}

function normalized(path: string): string {
  return path.replace(/\\/g, '/');
}

/**
 * Whether a profile runs unsigned extensions such as the local build: only with
 * `xpinstall.signatures.required` set to false in it. `files` are the contents of its
 * `prefs.js` and `user.js`, in this order: the later one counts, as in Firefox.
 */
export function allowsUnsigned(files: readonly string[]): boolean {
  const set = /^\s*user_pref\(\s*["']xpinstall\.signatures\.required["']\s*,\s*(true|false)\s*\)/gm;
  const values = files.flatMap((text) => [...text.matchAll(set)].map((match) => match[1]));
  return values.at(-1) === 'false';
}
