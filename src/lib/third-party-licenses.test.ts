import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COPIED, packageOfModule, thirdPartyLicenses } from './third-party-licenses';

describe('the package of a bundled module', () => {
  it('names plain and scoped packages, with their folder', () => {
    expect(packageOfModule('/repo/node_modules/idb/build/index.js')).toEqual({
      name: 'idb',
      root: '/repo/node_modules/idb',
    });
    expect(packageOfModule('C:\\repo\\node_modules\\@wxt-dev\\browser\\src\\index.mjs')).toEqual({
      name: '@wxt-dev/browser',
      root: 'C:/repo/node_modules/@wxt-dev/browser',
    });
  });

  it('takes the innermost package, without the virtual mark and the query', () => {
    expect(
      packageOfModule('\0/repo/node_modules/wxt/node_modules/svelte/src/index.js?commonjs'),
    ).toEqual({ name: 'svelte', root: '/repo/node_modules/wxt/node_modules/svelte' });
  });

  it('knows no package for own code and for paths that end at a package folder', () => {
    expect(packageOfModule('/repo/src/lib/tree/tree.ts')).toBeUndefined();
    expect(packageOfModule('\0vite/preload-helper')).toBeUndefined();
    expect(packageOfModule('/repo/node_modules/idb')).toBeUndefined();
    expect(packageOfModule('/repo/node_modules/@scope/file.js')).toBeUndefined();
    expect(packageOfModule('/repo/node_modules//x.js')).toBeUndefined();
  });
});

describe('what was copied into own files', () => {
  it('is named in NOTICE, with the whole licence in the repository', () => {
    const notice = readFileSync('NOTICE', 'utf8');
    for (const { name, from, file } of COPIED) {
      for (const part of [name, from, file]) expect(notice).toContain(part);
      expect(existsSync(from), from).toBe(true);
      const licence = readFileSync(file, 'utf8');
      expect(licence).toMatch(/Copyright \d{4} The Chromium Authors/);
      expect(licence).toContain('Redistributions in binary form must reproduce');
      expect(licence).toContain('THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS');
    }
  });
});

describe('the third-party licence text', () => {
  it('lists each package once, sorted, with its licence text', () => {
    const text = thirdPartyLicenses([
      { name: 'svelte', version: '5.0.0', license: 'MIT', text: 'MIT text\n' },
      { name: 'idb', version: '8.0.4', license: 'ISC', text: 'ISC text' },
      { name: 'svelte', version: '4.0.0', license: 'MIT', text: 'older' },
    ]);
    expect(text.indexOf('idb 8.0.4 (ISC)')).toBeLessThan(text.indexOf('svelte 5.0.0 (MIT)'));
    expect(text).toContain('ISC text\n');
    expect(text).not.toContain('older');
    expect(text).toContain('AGPL-3.0-or-later');
  });

  it('says what the package states when it has no licence file', () => {
    expect(
      thirdPartyLicenses([{ name: 'a', version: '1', license: 'MIT', text: undefined }]),
    ).toContain('The package has no licence file; it states: MIT.');
    expect(thirdPartyLicenses([{ name: 'b', version: '1', license: '', text: '  ' }])).toContain(
      'b 1 (no licence stated)',
    );
    expect(thirdPartyLicenses([{ name: 'b', version: '1', license: '', text: '' }])).toContain(
      'it states: nothing.',
    );
  });
});
