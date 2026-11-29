import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headingVersions, releaseNotes, tagVersion } from './release-notes.ts';

const CHANGELOG = [
  '# Changelog',
  '',
  'Intro text.',
  '',
  '## 1.0.1 – 2027-01-02',
  '',
  '- A fix.',
  '',
  '## 1.0.0 – 2027-01-01',
  '',
  'The first store version.',
  '',
  '- One.',
  '- Two.',
  '',
  '## 0.37.0 to 0.37.15 – 2026-11-20',
  '',
  '- Grouped.',
  '',
  '## 0.36.0 – 2026-11-19',
  '',
].join('\r\n');

describe('release notes from the changelog', () => {
  it('reads the versions of a heading', () => {
    expect(headingVersions('1.0.0 – 2027-01-01')).toEqual(['1.0.0']);
    expect(headingVersions('0.37.0 to 0.37.15 – 2026-11-20')).toEqual(['0.37.0', '0.37.15']);
    expect(headingVersions('1.0.0')).toEqual(['1.0.0']);
    expect(headingVersions('Unreleased')).toEqual([]);
    expect(headingVersions('1.0.0-beta – date')).toEqual([]);
  });

  it('takes the section of the version, up to the next one', () => {
    expect(releaseNotes(CHANGELOG, '1.0.0')).toBe('The first store version.\n\n- One.\n- Two.');
    expect(releaseNotes(CHANGELOG, '1.0.1')).toBe('- A fix.');
  });

  it('finds a version at either end of a grouped heading', () => {
    expect(releaseNotes(CHANGELOG, '0.37.0')).toBe('- Grouped.');
    expect(releaseNotes(CHANGELOG, '0.37.15')).toBe('- Grouped.');
    // A version inside the range has no heading of its own.
    expect(releaseNotes(CHANGELOG, '0.37.3')).toBeUndefined();
  });

  it('has nothing for a missing version, an empty section or a version that only starts the same', () => {
    expect(releaseNotes(CHANGELOG, '2.0.0')).toBeUndefined();
    expect(releaseNotes(CHANGELOG, '0.36.0')).toBeUndefined();
    expect(releaseNotes(CHANGELOG, '1.0')).toBeUndefined();
    expect(releaseNotes('## 1.0.10 – date\n\n- x', '1.0.1')).toBeUndefined();
  });

  it('reads the version of a release tag', () => {
    expect(tagVersion('v1.0.0')).toBe('1.0.0');
    expect(tagVersion('v0.48.22')).toBe('0.48.22');
    expect(tagVersion('1.0.0')).toBeUndefined();
    expect(tagVersion('v1.0')).toBeUndefined();
    expect(tagVersion('v1.0.0-rc1')).toBeUndefined();
  });

  it('finds the notes of the current version in CHANGELOG.md', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version)).toMatch(/\S/);
  });
});
