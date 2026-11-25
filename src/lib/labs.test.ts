import { describe, expect, it } from 'vitest';
import { LAB_IDS, LABS, labChoices, labsOf, withLab } from './labs';
import { isPortableKey } from './portable-settings';
import { HOSTILE } from './test/hostile';

describe('labs', () => {
  it('without choices, each experiment has its default', () => {
    expect(labsOf(undefined)).toEqual({ skipOffscreen: false, virtualTree: false });
    expect(labsOf({})).toEqual(labsOf(null));
  });

  it('a choice wins over the default, also where it is the default', () => {
    expect(labsOf({ skipOffscreen: true })).toEqual({ skipOffscreen: true, virtualTree: false });
    expect(withLab({}, 'virtualTree', false)).toEqual({ virtualTree: false });
    expect(withLab({ virtualTree: true }, 'skipOffscreen', false)).toEqual({
      virtualTree: true,
      skipOffscreen: false,
    });
  });

  it('leaves out experiments it does not know and values that are no yes or no', () => {
    expect(labChoices({ gone: true, virtualTree: 'yes', skipOffscreen: false })).toEqual({
      skipOffscreen: false,
    });
    expect(labChoices(JSON.parse('{"__proto__": {"virtualTree": true}}'))).toEqual({});
    expect(withLab({ gone: true }, 'virtualTree', true)).toEqual({ virtualTree: true });
  });

  it('survives hostile values', () => {
    for (const { value } of HOSTILE) {
      const labs = labsOf(value);
      expect(Object.keys(labs).sort()).toEqual([...LAB_IDS].sort());
      for (const on of Object.values(labs)) expect(typeof on).toBe('boolean');
    }
  });

  it('stays on this device: no experiment travels with the settings', () => {
    for (const id of Object.keys(LABS)) expect(isPortableKey(id)).toBe(false);
    expect(isPortableKey('labs')).toBe(false);
  });
});
