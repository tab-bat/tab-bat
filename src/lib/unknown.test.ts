import { describe, expect, it } from 'vitest';
import { isKnown, UNKNOWN, unknownOnError } from './unknown';

describe('unknownOnError', () => {
  it('gives what was read, also "not there"', async () => {
    expect(await unknownOnError(Promise.resolve('text'))).toBe('text');
    expect(await unknownOnError(Promise.resolve(undefined))).toBeUndefined();
  });

  it('gives UNKNOWN for a failed read, not "not there"', async () => {
    const value = await unknownOnError(Promise.reject(new Error('offline')));
    expect(value).toBe(UNKNOWN);
    expect(value).not.toBeUndefined();
    expect(isKnown(value)).toBe(false);
    expect(isKnown(undefined)).toBe(true);
  });
});
