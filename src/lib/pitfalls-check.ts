/**
 * The rule for docs/PITFALLS.md: a line that names its test ends in `(test: path, "name")`,
 * the file is there and has a test of that name; a line added or changed after the cut-off
 * (see `scripts/check-pitfalls.mjs`) must have one. Pure rules; the script feeds them with
 * the file, `git diff` and the disk.
 */

/** The marker at the end of a line: `(test: ` and then paths in backticks, maybe test names. */
const MARKER = /\(test: (.+)\)\s*$/;

/** A backticked text that is a path: it has a folder or a file extension. */
const PATH = /^[\w./@-]+(\/[\w./@-]+|\.\w+)$/;

/** A file of tests: its tests have names, and a line that names it says which one holds it. */
const TEST_FILE = /\.test\.(ts|js|mjs)$/;

/** The words after a test file's path that say no single test is meant. */
export const WHOLE_FILE = 'whole file';

/** One file named by a marker, with the test names in quotes that follow it. */
export interface TestRef {
  path: string;
  /** The quoted names between this path and the next. */
  names: string[];
  /** Whether the words "whole file" follow the path. */
  wholeFile: boolean;
}

/** The files named by the marker at the end of a line, with their test names; undefined without a marker. */
export function testRefs(line: string): TestRef[] | undefined {
  const marker = MARKER.exec(line);
  if (!marker) return undefined;
  const text = marker[1]!;
  const refs: TestRef[] = [];
  const ticks = [...text.matchAll(/`([^`]+)`/g)].filter((match) => PATH.test(match[1]!));
  ticks.forEach((match, index) => {
    const from = match.index + match[0].length;
    const rest = text.slice(from, ticks[index + 1]?.index ?? text.length);
    refs.push({
      path: match[1]!,
      names: [...rest.matchAll(/"([^"]+)"/g)].map((name) => name[1]!),
      wholeFile: rest.replace(/"[^"]*"/g, '').includes(WHOLE_FILE),
    });
  });
  return refs;
}

/** The files named by the marker at the end of a line; undefined without a marker. */
export function testPaths(line: string): string[] | undefined {
  return testRefs(line)?.map((ref) => ref.path);
}

/**
 * Whether a file's text has the name: as it is written, or written in a string with its
 * quotes escaped (`it('a list\'s name')`).
 */
export function hasName(source: string, name: string): boolean {
  return source.includes(name) || source.replace(/\\(['"`])/g, '$1').includes(name);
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
 * there, a quoted test name that is not in its file (a test renamed or removed), a test file
 * named without a test (unless the words "whole file" follow it), a marker that does not end
 * the line, and new or changed items without a marker.
 * `added`: the numbers (from 1) of the lines added or changed after the cut-off.
 * `read`: the text of a file, or undefined when it is not there.
 */
export function pitfallProblems(
  lines: readonly string[],
  added: ReadonlySet<number>,
  read: (path: string) => string | undefined,
): string[] {
  const problems: string[] = [];
  const texts = new Map<string, string | undefined>();
  const textOf = (path: string) => {
    if (!texts.has(path)) texts.set(path, read(path));
    return texts.get(path);
  };
  lines.forEach((line, index) => {
    if (!line.startsWith('- ')) return;
    const at = index + 1;
    const refs = testRefs(line);
    if (refs === undefined) {
      if (line.includes('(test:')) problems.push(`line ${at}: "(test: …)" must end the line`);
      else if (added.has(at)) problems.push(`line ${at}: new or changed, but no "(test: path)"`);
      return;
    }
    if (refs.length === 0) problems.push(`line ${at}: "(test: …)" names no file`);
    for (const { path, names, wholeFile } of refs) {
      const source = textOf(path);
      if (source === undefined) {
        problems.push(`line ${at}: test file not found: ${path}`);
        continue;
      }
      for (const name of names) {
        if (!hasName(source, name)) problems.push(`line ${at}: no "${name}" in ${path}`);
      }
      if (TEST_FILE.test(path) && names.length === 0 && !wholeFile) {
        problems.push(
          `line ${at}: ${path} without the name of a test ("name" after the path, or "${WHOLE_FILE}")`,
        );
      }
    }
  });
  return problems;
}
