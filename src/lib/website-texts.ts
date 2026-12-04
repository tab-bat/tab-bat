/**
 * The texts the website (`website/`, decision 0022) takes from the extension's side of the
 * repository, and from which commit. `website/scripts/texts.mjs` writes them into the
 * website's sources before a build (`npm run texts` there); the rules are here, with their
 * tests, and the CI scope and the deploy workflow use the same list.
 *
 * Which commit: a production build takes the newest release tag (`v*`), because the website
 * describes the version users can get, not what `main` already holds; a QA build takes its own
 * commit (the next version's texts); a local build takes the working tree as it is.
 */

/** A text of the extension that the website shows. */
export interface WebsiteText {
  /** The file in the repository. */
  source: string;
  /** Where the website reads it, relative to `website/`; ignored by git there. */
  target: string;
  /** The website's page that shows it, for links between the texts. */
  page: string;
}

/**
 * The extension's texts the website shows. A page that shows another one (FEATURES.md, the
 * help, the changelog) adds it here, and with it to the CI scope and the deploy's paths.
 */
export const WEBSITE_TEXTS: readonly WebsiteText[] = [
  { source: 'docs/PRIVACY.md', target: 'src/content/privacy/en.md', page: '/en/privacy/' },
  { source: 'docs/PRIVACY.de.md', target: 'src/content/privacy/de.md', page: '/de/datenschutz/' },
];

/**
 * Files of the extension the website's checks read from the working tree: its glossary check
 * holds the pages to the extension's glossary and exceptions. A newer glossary only makes
 * words stricter, so it is never taken from a tag.
 */
const WEBSITE_CHECK_INPUTS = ['src/lib/i18n/GLOSSARY.md', 'src/lib/i18n/glossary-exceptions.json'];

/** This file: its rules decide what the website shows. */
const RULES = 'src/lib/website-texts.ts';

/**
 * What a push must touch for the website to be deployed again (the `paths` of
 * `.github/workflows/website.yml`): the website, the texts it shows and the rules that make
 * them, and the workflow itself.
 */
export const WEBSITE_DEPLOY_PATHS: readonly string[] = [
  'website/**',
  ...WEBSITE_TEXTS.map((text) => text.source),
  RULES,
  '.github/workflows/website.yml',
];

/**
 * Whether a changed file calls for the website's checks in CI: anything under `website/`, a
 * text it shows, what its glossary check reads, these rules, and the workflows.
 */
export function isWebsiteInput(path: string): boolean {
  return (
    path.startsWith('website/') ||
    path.startsWith('.github/workflows/') ||
    path === RULES ||
    WEBSITE_TEXTS.some((text) => text.source === path) ||
    WEBSITE_CHECK_INPUTS.includes(path)
  );
}

const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/** The newest release tag (`v1.10.0` after `v1.9.2`), or undefined when there is none. */
export function newestReleaseTag(tags: readonly string[]): string | undefined {
  let newest: { tag: string; parts: number[] } | undefined;
  for (const tag of tags.map((name) => name.trim())) {
    const match = RELEASE_TAG.exec(tag);
    if (match === null) continue;
    const parts = match.slice(1).map(Number);
    if (newest === undefined || compareParts(parts, newest.parts) > 0) newest = { tag, parts };
  }
  return newest?.tag;
}

/** Compares two versions as numbers, part by part. */
function compareParts(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * The git ref to read the texts from, as `TEXTS_FROM` names it: empty for the working tree
 * (undefined), `release` for the newest release tag, anything else as a ref (`HEAD`).
 */
export function textsRef(from: string | undefined, tags: readonly string[]): string | undefined {
  const wanted = (from ?? '').trim();
  if (wanted === '') return undefined;
  if (wanted !== 'release') return wanted;
  const tag = newestReleaseTag(tags);
  if (tag === undefined) {
    throw new Error('No release tag (v1.2.3) to read the texts from: fetch the tags first.');
  }
  return tag;
}

const REPOSITORY = 'https://github.com/tab-bat/tab-bat/blob/';

/**
 * A text as the website shows it: its first heading dropped (the page writes its own), its
 * links to the other texts pointing to their pages on the website, and its other relative
 * links to the file on GitHub at `linkRef` (the tag or commit it was read from, `main` for
 * the working tree).
 */
export function websiteMarkdown(
  text: WebsiteText,
  markdown: string,
  from: { label: string; linkRef: string },
): string {
  const dir = text.source.slice(0, text.source.lastIndexOf('/') + 1);
  const body = markdown
    .replace(/\r\n/g, '\n')
    .replace(/^# .*\n+/, '')
    .replace(
      /\]\((?!https?:|#|mailto:|\/)([^)#]+)(#[^)]*)?\)/g,
      (_all, target: string, anchor: string | undefined) => {
        const resolved = normalize(dir + target);
        const page = WEBSITE_TEXTS.find((other) => other.source === resolved)?.page;
        if (page !== undefined) return `](${page}${anchor ?? ''})`;
        return `](${REPOSITORY}${from.linkRef}/${resolved}${anchor ?? ''})`;
      },
    );
  return (
    `<!-- ${text.source} from ${from.label}, written by "npm run texts" (website/scripts/texts.mjs). ` +
    'Not edited here and not in git. -->\n\n' +
    body
  );
}

/** A relative path with `.` and `..` resolved (`docs/../SECURITY.md` → `SECURITY.md`). */
function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}
