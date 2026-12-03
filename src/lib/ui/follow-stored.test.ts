import { describe, expect, it } from 'vitest';
import { followStored } from './follow-stored';

describe('a form follows the stored values changed elsewhere', () => {
  const before = { url: '', user: '', connected: [] as string[], target: 'off' };
  const stored = {
    url: 'https://dav.example/',
    user: 'anna',
    connected: ['webdav'],
    target: 'webdav',
  };

  it('a field not touched takes the stored value', () => {
    expect(followStored(before, before, stored)).toEqual(stored);
  });

  it('a field being edited keeps what was typed', () => {
    expect(followStored({ ...before, user: 'ben' }, before, stored)).toEqual({
      ...stored,
      user: 'ben',
    });
  });

  it('lists are compared by their content; a field gone goes', () => {
    expect(
      followStored<Record<string, unknown>>({ ...before, connected: [] }, before, {
        url: 'x',
        connected: ['local'],
      }),
    ).toEqual({ url: 'x', connected: ['local'] });
  });

  it('a key named like a property of every object is left out, never set', () => {
    const odd = JSON.parse('{"__proto__": "x", "url": "y"}') as Record<string, unknown>;
    const result = followStored<Record<string, unknown>>({}, {}, odd);
    expect(result).toEqual({ url: 'y' });
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  });
});
