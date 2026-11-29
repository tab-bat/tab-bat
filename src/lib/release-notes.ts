/**
 * The notes of a GitHub release: the section of CHANGELOG.md for that version. Read by
 * scripts/release-notes.mjs in the release workflow (.github/workflows/release.yml).
 */

/** The versions a changelog heading names: "0.48.22 – date" or "0.37.0 to 0.37.15 – date". */
export function headingVersions(heading: string): string[] {
  const match = /^(\d+\.\d+\.\d+)(?:\s+to\s+(\d+\.\d+\.\d+))?(?:\s|$)/.exec(heading.trim());
  if (!match) return [];
  return match[2] ? [match[1] ?? '', match[2]] : [match[1] ?? ''];
}

/**
 * The text under the `## ` heading of `version` (the first or the last version of a grouped
 * heading), up to the next `## ` heading, without blank lines around it; undefined when the
 * changelog has no section for it, or only an empty one.
 */
export function releaseNotes(changelog: string, version: string): string | undefined {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex(
    (line) => line.startsWith('## ') && headingVersions(line.slice(3)).includes(version),
  );
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const notes = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  return notes === '' ? undefined : notes;
}

/** The version a release tag stands for: `v1.2.3` is 1.2.3; anything else is undefined. */
export function tagVersion(tag: string): string | undefined {
  return /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
}
