import { describe, expect, it } from 'vitest';
import { LAB_IDS, LABS, labChoices, labsOf, startsOn, withLab } from './labs';
import { isPortableKey } from './portable-settings';
import { HOSTILE } from './test/hostile';

/** Two experiments, for the mechanism: this version may have none. */
const SAMPLE = { quick: { default: false }, early: { default: true } };

describe('labs', () => {
  it('without choices, each experiment has its default', () => {
    expect(labsOf(undefined, SAMPLE)).toEqual({ quick: false, early: true });
    expect(labsOf({}, SAMPLE)).toEqual(labsOf(null, SAMPLE));
  });

  it('a choice wins over the default, also where it is the default', () => {
    expect(labsOf({ quick: true, early: false }, SAMPLE)).toEqual({ quick: true, early: false });
    expect(withLab({}, 'quick', false, SAMPLE)).toEqual({ quick: false });
    expect(withLab({ quick: true }, 'early', true, SAMPLE)).toEqual({ quick: true, early: true });
  });

  it('leaves out experiments it does not know and values that are no yes or no', () => {
    expect(labChoices({ gone: true, quick: 'yes', early: false }, SAMPLE)).toEqual({
      early: false,
    });
    expect(labChoices(JSON.parse('{"__proto__": {"quick": true}}'), SAMPLE)).toEqual({});
    expect(withLab({ gone: true }, 'quick', true, SAMPLE)).toEqual({ quick: true });
  });

  it('says which experiments start switched on', () => {
    expect(startsOn('early', SAMPLE)).toBe(true);
    expect(startsOn('quick', SAMPLE)).toBe(false);
    expect(startsOn('toString', SAMPLE)).toBe(false);
    expect(startsOn('virtualTree')).toBe(false);
  });

  it('ignores the choices stored for experiments that went: graduated or dropped', () => {
    expect(labChoices({ virtualTree: true, skipOffscreen: true })).toEqual({});
    expect(labsOf({ virtualTree: false })).toEqual(labsOf(undefined));
  });

  it('survives hostile values', () => {
    for (const { value } of HOSTILE) {
      for (const catalog of [SAMPLE, LABS]) {
        const labs = labsOf(value, catalog);
        expect(Object.keys(labs).sort()).toEqual(Object.keys(catalog).sort());
        for (const on of Object.values(labs)) expect(typeof on).toBe('boolean');
      }
    }
    expect(Object.keys(labsOf(undefined)).sort()).toEqual([...LAB_IDS].sort());
  });

  it('stays on this device: no experiment travels with the settings', () => {
    for (const id of [...Object.keys(LABS), ...Object.keys(SAMPLE)]) {
      expect(isPortableKey(id)).toBe(false);
    }
    expect(isPortableKey('labs')).toBe(false);
  });
});
