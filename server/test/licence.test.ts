/**
 * The image carries Tab-Bat's licence, the terms for name and icon, and the licence of
 * every package it bundles. The Docker build sees only this folder, so LICENSE and NOTICE
 * are copies of the files at the repository root and must stay the same.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = join(import.meta.dirname, '..');
const ROOT = join(SERVER, '..');
const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');

describe('licence files of the server image', () => {
  it('LICENSE and NOTICE are the same as at the repository root', () => {
    for (const file of ['LICENSE', 'NOTICE']) {
      assert.equal(read(join(SERVER, file)), read(join(ROOT, file)), `${file} differs`);
    }
  });

  it('the image copies them and the licence of each bundled package', () => {
    const dockerfile = read(join(SERVER, 'Dockerfile'));
    assert.match(dockerfile, /^COPY LICENSE NOTICE \.\/$/m);
    const pkg = JSON.parse(read(join(SERVER, 'package.json'))) as {
      dependencies: Record<string, string>;
    };
    const bundled = Object.keys(pkg.dependencies);
    assert.deepEqual(bundled, ['ws'], 'a new dependency needs its licence in the image');
    for (const name of bundled) {
      assert.ok(dockerfile.includes(`cat node_modules/${name}/LICENSE`), name);
      assert.ok(read(join(SERVER, 'node_modules', name, 'LICENSE')).length > 0, name);
    }
    assert.match(dockerfile, /> THIRD-PARTY-LICENSES\.txt/);
  });
});
