import { describe, expect, it } from 'vitest';
import { isListId, MAIN_LIST, PRIVATE_LIST, ROOT_ID } from './types';

describe('list ids from outside', () => {
  it('takes the ids made here and plain names', () => {
    for (const id of [MAIN_LIST, crypto.randomUUID(), 'work', 'a_b-1', 'x'.repeat(64)]) {
      expect(isListId(id)).toBe(true);
    }
  });

  it('refuses the reserved ids, path characters, keys of every object and other shapes', () => {
    for (const id of [
      PRIVATE_LIST,
      ROOT_ID,
      '',
      '.',
      '..',
      'a/b',
      'a\\b',
      'other/x/..',
      'a b',
      'x'.repeat(65),
      '__proto__',
      'constructor',
      'toString',
      'liste-ä',
      5,
      null,
      undefined,
    ]) {
      expect(isListId(id)).toBe(false);
    }
  });
});
