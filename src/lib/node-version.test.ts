/**
 * The Node version is written in several places; a new major has to go into all of them at
 * once (see .github/dependabot.yml): the server's and the website's image, the workflows, the
 * Volta pin (exactly the same version in all three) and the lowest version in `engines`, of
 * the extension, the server and the website;
 * and the documents that name it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
const major = (version: string) => Number(/^(\d+)/.exec(version)?.[1]);

describe('the Node version', () => {
  it('is the same major in the images, the workflows and the Volta pins', () => {
    const image = /^FROM node:(\d+)/m.exec(read('server/Dockerfile'))?.[1];
    const websiteImage = /^FROM node:(\d+)/m.exec(read('website/Dockerfile'))?.[1];
    const workflows = readdirSync('.github/workflows').filter((name) => name.endsWith('.yml'));
    const ci = workflows.flatMap((name) =>
      [...read(`.github/workflows/${name}`).matchAll(/node-version:\s*(\d+)/g)].map(
        (match) => match[1],
      ),
    );
    expect(workflows).toContain('release.yml');
    const volta = ['package.json', 'server/package.json', 'website/package.json'].map(
      (path) => (JSON.parse(read(path)) as { volta?: { node?: string } }).volta?.node ?? '',
    );
    const majors = new Set(
      [image, websiteImage, ...ci, ...volta].map((version) => major(version ?? '')),
    );
    expect(ci.length).toBeGreaterThan(0);
    expect([...majors]).toEqual([major(image ?? '')]);
    expect(Number.isFinite(major(image ?? ''))).toBe(true);
  });

  it('has exactly the same version in the three Volta pins', () => {
    const pins = ['package.json', 'server/package.json', 'website/package.json'].map((path) => ({
      path,
      node: (JSON.parse(read(path)) as { volta?: { node?: string } }).volta?.node,
    }));
    const text = pins.map((pin) => `${pin.path}: ${pin.node ?? 'none'}`).join(', ');
    expect(new Set(pins.map((pin) => pin.node)).size, text).toBe(1);
    expect(pins[0]?.node, text).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is the lowest version the packages allow, as `>=` of that major', () => {
    const image = major(/^FROM node:(\d+)/m.exec(read('server/Dockerfile'))?.[1] ?? '');
    for (const path of ['package.json', 'server/package.json', 'website/package.json']) {
      const pkg = JSON.parse(read(path)) as { engines?: { node?: string } };
      expect(pkg.engines?.node, path).toBe(`>=${image}`);
    }
    // The documents say the same: "Node 26 or newer".
    for (const path of [
      'README.md',
      'server/README.md',
      'website/README.md',
      'docs/RELEASING.md',
    ]) {
      const said = [...read(path).matchAll(/Node(?:\.js)? (\d+) or newer/g)].map((m) => m[1]);
      expect(said.length, path).toBeGreaterThan(0);
      expect(new Set(said.map(Number)), path).toEqual(new Set([image]));
    }
  });
});
