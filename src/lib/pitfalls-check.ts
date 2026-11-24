/**
 * The rule for docs/PITFALLS.md: a line that names its test ends in `(test: path)` and the
 * file is there; a line added or changed after the cut-off (see `scripts/check-pitfalls.mjs`)
 * must have one. Pure rules; the script feeds them with the file, `git diff` and the disk.
 */

/** The marker at the end of a line: `(test: ` and then paths in backticks, maybe test names. */
const MARKER = /\(test: (.+)\)\s*$/;

/** A backticked text that is a path: it has a folder or a file extension. */
const PATH = /^[\w./@-]+(\/[\w./@-]+|\.\w+)$/;

/** The files named by the marker at the end of a line; undefined without a marker. */
export function testPaths(line: string): string[] | undefined {
  const marker = MARKER.exec(line);
  if (!marker) return undefined;
  const paths: string[] = [];
  for (const [, text] of marker[1]!.matchAll(/`([^`]+)`/g)) {
    if (PATH.test(text!)) paths.push(text!);
  }
  return paths;
}

/** The numbers of the lines a `git diff -U0` adds or changes, in the new file. */
export function addedLines(diff: string): Set<number> {
  const added = new Set<number>();
  for (const [, start, count] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    const first = Number(start);
    const length = count === undefined ? 1 : Number(count);
    for (let line = first; line < first + length; line++) added.add(line);
  }
  return added;
}

/**
 * What is wrong with the pitfalls: list items whose marker names no file or one that is not
 * there, a marker that does not end the line, and new or changed items without a marker.
 * `added`: the numbers (from 1) of the lines added or changed after the cut-off.
 */
export function pitfallProblems(
  lines: readonly string[],
  added: ReadonlySet<number>,
  exists: (path: string) => boolean,
): string[] {
  const problems: string[] = [];
  lines.forEach((line, index) => {
    if (!line.startsWith('- ')) return;
    const at = index + 1;
    const paths = testPaths(line);
    if (paths === undefined) {
      if (line.includes('(test:')) problems.push(`line ${at}: "(test: …)" must end the line`);
      else if (added.has(at)) problems.push(`line ${at}: new or changed, but no "(test: path)"`);
      return;
    }
    if (paths.length === 0) problems.push(`line ${at}: "(test: …)" names no file`);
    for (const path of paths) {
      if (!exists(path)) problems.push(`line ${at}: test file not found: ${path}`);
    }
  });
  return problems;
}
