import { describe, expect, it } from 'vitest';
import {
  isChoiceLab,
  LAB_IDS,
  LABS,
  labChoices,
  labOptions,
  labsOf,
  startsOn,
  withLab,
} from './labs';
import { isPortableKey } from './portable-settings';
import { HOSTILE } from './test/hostile';

/** Two switches, for the mechanism. */
const SAMPLE = { quick: { default: false }, early: { default: true } };
/** Switches and choices together. */
const MIXED = {
  quick: { default: false },
  size: { options: ['small', 'medium', 'large'], default: 'small' },
  early: { options: ['off', 'on'], default: 'on' },
} as const;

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
    // A choice starts "on" when its default is not its first option (how Tab-Bat was before).
    expect(startsOn('size', MIXED)).toBe(false);
    expect(startsOn('early', MIXED)).toBe(true);
    // The experiments of this version all start off: dragging as before.
    for (const id of LAB_IDS) expect(startsOn(id)).toBe(false);
  });

  it('a choice takes one of its options; anything else is its default', () => {
    expect(labsOf(undefined, MIXED)).toEqual({ quick: false, size: 'small', early: 'on' });
    expect(labsOf({ size: 'large', early: 'off' }, MIXED)).toEqual({
      quick: false,
      size: 'large',
      early: 'off',
    });
    // An option of an older or newer version, a wrong type, a switch's value for a choice.
    for (const value of ['huge', '', 'LARGE', 1, true, null, ['large'], { size: 'large' }]) {
      expect(labsOf({ size: value }, MIXED).size).toBe('small');
      expect(labChoices({ size: value }, MIXED)).toEqual({});
    }
    // An option's name for a switch is no yes or no either.
    expect(labChoices({ quick: 'on' }, MIXED)).toEqual({});
    // A name every object has is not an option.
    expect(labChoices({ size: 'toString' }, MIXED)).toEqual({});
  });

  it('sets a choice only to one of its options', () => {
    expect(withLab({}, 'size', 'medium', MIXED)).toEqual({ size: 'medium' });
    expect(withLab({ size: 'large' }, 'size', 'small', MIXED)).toEqual({ size: 'small' });
    // Not an option (from an older page, say): what is stored stays as it is.
    expect(withLab({ size: 'large' }, 'size', 'huge', MIXED)).toEqual({
      size: 'large',
    });
    expect(withLab({ size: 'large' }, 'quick', 'yes', MIXED)).toEqual({
      size: 'large',
    });
    expect(withLab({ size: 'large' }, 'gone' as 'quick', true, MIXED)).toEqual({ size: 'large' });
  });

  it('knows which experiments are choices, with their options in order', () => {
    expect(isChoiceLab('size', MIXED)).toBe(true);
    expect(isChoiceLab('quick', MIXED)).toBe(false);
    expect(isChoiceLab('toString', MIXED)).toBe(false);
    expect(labOptions('size', MIXED)).toEqual(['small', 'medium', 'large']);
    expect(labOptions('quick', MIXED)).toEqual([]);
    expect(labOptions('constructor', MIXED)).toEqual([]);
  });

  it('every choice of this version has its default first and each option once', () => {
    const defaults: Record<string, unknown> = labsOf(undefined);
    for (const id of LAB_IDS) {
      const options = labOptions(id);
      if (options.length === 0) continue;
      expect(options[0]).toBe(defaults[id]);
      expect(new Set(options).size).toBe(options.length);
    }
  });

  it('ignores the choices stored for experiments that went: graduated or dropped', () => {
    expect(labChoices({ virtualTree: true, skipOffscreen: true })).toEqual({});
    expect(labsOf({ virtualTree: false })).toEqual(labsOf(undefined));
  });

  it('survives hostile values', () => {
    for (const { value } of HOSTILE) {
      for (const catalog of [SAMPLE, MIXED, LABS]) {
        const labs: Record<string, unknown> = labsOf(value, catalog);
        expect(Object.keys(labs).sort()).toEqual(Object.keys(catalog).sort());
        for (const [id, lab] of Object.entries(catalog)) expect(labs[id]).toBe(lab.default);
      }
    }
    expect(Object.keys(labsOf(undefined)).sort()).toEqual([...LAB_IDS].sort());
  });

  it('stays on this device: no experiment travels with the settings', () => {
    for (const id of [...Object.keys(LABS), ...Object.keys(MIXED)]) {
      expect(isPortableKey(id)).toBe(false);
    }
    expect(isPortableKey('labs')).toBe(false);
  });
});
