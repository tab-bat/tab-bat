/**
 * The `overrides` of package.json (RELEASING.md, step 1): each one holds a package's
 * dependency at a version outside what that package asks for. Dependabot does not maintain
 * them, so this fails once the package's own range reaches the override's version: then the
 * override has done its work and goes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** The lowest version a range names (`^11.0.10` -> [11, 0, 10]). */
function lowest(range: string): number[] {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(range);
  if (!match) throw new Error(`No version in the range "${range}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function atLeast(a: number[], b: number[]): boolean {
  for (let at = 0; at < 3; at++) if (a[at] !== b[at]) return a[at]! > b[at]!;
  return true;
}

interface Manifest {
  overrides?: Record<string, Record<string, string>>;
}
interface Lock {
  packages: Record<string, { dependencies?: Record<string, string> }>;
}

describe.each(['.', 'website'])('package.json overrides in %s', (dir) => {
  const manifest = read(`${dir}/package.json`) as Manifest;
  const lock = read(`${dir}/package-lock.json`) as Lock;

  it('compares versions by their lowest number', () => {
    expect(atLeast(lowest('^10.2.2'), lowest('^11.0.10'))).toBe(false);
    expect(atLeast(lowest('^11.0.10'), lowest('^11.0.10'))).toBe(true);
    expect(atLeast(lowest('^11.1.0'), lowest('^11.0.10'))).toBe(true);
    expect(atLeast(lowest('~11.0.9'), lowest('^11.0.10'))).toBe(false);
  });

  it('are still needed: the package does not ask for the version already', () => {
    for (const [name, dependencies] of Object.entries(manifest.overrides ?? {})) {
      for (const [dependency, range] of Object.entries(dependencies)) {
        const asked = lock.packages[`node_modules/${name}`]?.dependencies?.[dependency];
        // Gone from the tree, or no longer asking for it: the override has no job either.
        expect(
          asked,
          `${name} does not depend on ${dependency}: remove the override`,
        ).toBeDefined();
        expect(
          atLeast(lowest(asked!), lowest(range)),
          `${name} asks for ${dependency} ${asked} itself: remove the override from package.json`,
        ).toBe(false);
      }
    }
  });
});
