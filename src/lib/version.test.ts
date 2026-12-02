import { describe, expect, it } from 'vitest';
import { devBuildOf, shownVersion } from './version';

describe('devBuildOf', () => {
  it('names the commit of a local build from a branch other than main', () => {
    expect(devBuildOf('everyday', 'release/1.1.0', '3f2a9c1')).toBe('3f2a9c1');
    expect(devBuildOf('everyday', 'HEAD', '3f2a9c1')).toBe('3f2a9c1');
  });

  it('names nothing for main, store builds or without git', () => {
    expect(devBuildOf('everyday', 'main', '3f2a9c1')).toBeUndefined();
    expect(devBuildOf('production', 'release/1.1.0', '3f2a9c1')).toBeUndefined();
    expect(devBuildOf('everyday', undefined, undefined)).toBeUndefined();
    expect(devBuildOf('everyday', 'release/1.1.0', '')).toBeUndefined();
  });
});

describe('shownVersion', () => {
  it('shows the version, and marks a test build', () => {
    expect(shownVersion('1.1.0', undefined)).toBe('1.1.0');
    expect(shownVersion('1.1.0', '3f2a9c1')).toBe('1.1.0-dev (3f2a9c1)');
  });
});
