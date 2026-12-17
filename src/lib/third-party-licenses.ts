/**
 * The licence notices of the code from other projects that ends up in the packages. Pure
 * rules; `wxt.config.ts` collects the bundled modules and reads the packages' files.
 */

/** Files that every extension package carries (checked after zipping). */
export const LICENSE_FILES = ['LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES.txt'] as const;

/**
 * What was copied from other projects into Tab-Bat's own files, so that no bundled package
 * brings its licence: `file` holds the licence's text, word for word.
 */
export const COPIED = [
  {
    name: 'Chromium',
    version: '158.0.8127.107',
    license: 'BSD-3-Clause',
    from: 'src/lib/tree/browser-warning-titles.ts',
    file: 'licenses/chromium.txt',
  },
] as const;

/** A package that code was bundled from: its name and its folder. */
export interface BundledFrom {
  name: string;
  root: string;
}

/**
 * The package a bundled module comes from, by the last `node_modules` in its path;
 * undefined for the project's own code and for modules without a path.
 */
export function packageOfModule(id: string): BundledFrom | undefined {
  // Vite marks virtual modules with a leading \0 and may add a query.
  const path = (id.replace(/^\0/, '').split('?')[0] ?? '').replaceAll('\\', '/');
  const marker = '/node_modules/';
  const at = path.lastIndexOf(marker);
  if (at < 0) return undefined;
  const parts = path.slice(at + marker.length).split('/');
  const nameParts = parts[0]?.startsWith('@') ? parts.slice(0, 2) : parts.slice(0, 1);
  // A module file sits below its package folder; a bare folder is not a module.
  if (parts.length <= nameParts.length || nameParts.includes('')) return undefined;
  const name = nameParts.join('/');
  return { name, root: path.slice(0, at + marker.length) + name };
}

/** What the notice says about one package. */
export interface PackageNotice {
  name: string;
  version: string;
  /** The `license` field of its package.json. */
  license: string;
  /** The text of its licence file, if it has one. */
  text: string | undefined;
}

/**
 * The text of THIRD-PARTY-LICENSES.txt: one block per package, sorted by name, each
 * package once (the first version seen wins when two are bundled).
 */
export function thirdPartyLicenses(notices: readonly PackageNotice[]): string {
  const byName = new Map<string, PackageNotice>();
  for (const notice of notices) if (!byName.has(notice.name)) byName.set(notice.name, notice);
  const sorted = [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
  const head =
    'Tab-Bat contains code from the following projects. Their licences require these notices\n' +
    'to travel with every copy. Tab-Bat itself is licensed under the AGPL-3.0-or-later (LICENSE).\n';
  const blocks = sorted.map((notice) => {
    const title = `${notice.name} ${notice.version} (${notice.license || 'no licence stated'})`;
    const text =
      notice.text?.trim() ||
      `The package has no licence file; it states: ${notice.license || 'nothing'}.`;
    return `${title}\n${'-'.repeat(title.length)}\n\n${text}\n`;
  });
  return [head, ...blocks].join('\n');
}
