import { describe, expect, it } from 'vitest';
import { applyMutation, outcomeOf, parseGuards, summarize, type Guard } from './mutate-check';

const guard: Guard = {
  id: 'g',
  what: 'w',
  file: 'a.ts',
  pattern: 'if (ok) keep();',
  mutation: '',
  tests: ['a.test.ts'],
};

describe('applyMutation', () => {
  it('replaces the one place the pattern is', () => {
    const result = applyMutation('x\n  if (ok) keep();\ny', guard);
    expect(result).toEqual({ ok: true, source: 'x\n  \ny' });
  });

  it('refuses a pattern that is not there, or more than once', () => {
    expect(applyMutation('nothing', guard)).toEqual({ ok: false, problem: 'not-found' });
    expect(applyMutation('if (ok) keep(); if (ok) keep();', guard)).toEqual({
      ok: false,
      problem: 'ambiguous',
    });
  });

  it('takes the replacement as text', () => {
    const result = applyMutation('a b', { ...guard, pattern: 'a', mutation: '$& $1' });
    expect(result).toEqual({ ok: true, source: '$& $1 b' });
  });

  it('finds a regular expression, once', () => {
    const regex = { ...guard, pattern: 'n >= \\d+', regex: true, mutation: 'false' };
    expect(applyMutation('if (n >= 10) {}', regex)).toEqual({ ok: true, source: 'if (false) {}' });
    expect(applyMutation('n >= 1; n >= 2', regex)).toEqual({ ok: false, problem: 'ambiguous' });
  });

  it('says when the mutation changes nothing', () => {
    const same = { ...guard, pattern: 'a', mutation: 'a' };
    expect(applyMutation('a', same)).toEqual({ ok: false, problem: 'unchanged' });
  });
});

describe('parseGuards', () => {
  const entry = {
    id: 'one',
    what: 'w',
    file: 'a.ts',
    pattern: 'p',
    mutation: 'm',
    tests: ['a.test.ts'],
  };

  it('reads a list', () => {
    expect(parseGuards(JSON.stringify([entry, { ...entry, id: 'two', regex: true }]))).toEqual([
      entry,
      { ...entry, id: 'two', regex: true },
    ]);
  });

  it.each([
    ['not JSON', '{', /not valid JSON/],
    ['not a list', '{}', /must be a list/],
    ['an entry that is no object', '[1]', /not an object/],
    ['a missing field', JSON.stringify([{ ...entry, file: undefined }]), /"file" must be text/],
    ['an empty id', JSON.stringify([{ ...entry, id: '' }]), /empty or used twice/],
    ['an id twice', JSON.stringify([entry, entry]), /empty or used twice/],
    ['an empty pattern', JSON.stringify([{ ...entry, pattern: '' }]), /pattern is empty/],
    ['a mutation that is the pattern', JSON.stringify([{ ...entry, mutation: 'p' }]), /nothing/],
    ['no tests', JSON.stringify([{ ...entry, tests: [] }]), /list of test files/],
    ['tests that are no text', JSON.stringify([{ ...entry, tests: [1] }]), /list of test files/],
    ['a regex flag of the wrong kind', JSON.stringify([{ ...entry, regex: 1 }]), /"regex"/],
    [
      'a bad regular expression',
      JSON.stringify([{ ...entry, regex: true, pattern: '(' }]),
      /not a regular expression/,
    ],
  ])('refuses %s', (_name, text, message) => {
    expect(() => parseGuards(text)).toThrow(message);
  });
});

describe('outcomeOf and summarize', () => {
  it('a passing run means the mutation survived', () => {
    expect(outcomeOf(0)).toBe('survived');
    expect(outcomeOf(1)).toBe('caught');
    expect(outcomeOf(null)).toBe('caught');
  });

  it('passes only when every guard was caught', () => {
    expect(summarize([{ id: 'a', outcome: 'caught' }])).toEqual({
      lines: ['caught   a', '1 of 1 caught.'],
      failed: false,
    });
    const bad = summarize([
      { id: 'a', outcome: 'caught' },
      { id: 'b', outcome: 'survived' },
      { id: 'c', outcome: 'broken', detail: 'not-found' },
    ]);
    expect(bad.failed).toBe(true);
    expect(bad.lines).toEqual([
      'caught   a',
      'SURVIVED b',
      'BROKEN   c (not-found)',
      '1 of 3 caught, 2 not.',
    ]);
  });
});
