import { describe, expect, it } from 'vitest';
import {
  countsAsNamed,
  isKeptUnnamed,
  isListId,
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type WindowNode,
} from './types';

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

describe('windows kept in the list', () => {
  const window = (extra: Partial<WindowNode> = {}): WindowNode => ({
    id: 'w',
    type: 'window',
    parentId: ROOT_ID,
    children: [],
    chromeWindowId: null,
    createdAt: 0,
    ...extra,
  });

  it('count as named; the mark only on unnamed ones outside the archive', () => {
    expect(countsAsNamed(window())).toBe(false);
    expect(countsAsNamed(window({ name: 'Trip' }))).toBe(true);
    expect(countsAsNamed(window({ keepInList: true }))).toBe(true);
    expect(countsAsNamed(window({ keepInList: true, archivedAt: 1 }))).toBe(false);
    expect(isKeptUnnamed(window({ keepInList: true }))).toBe(true);
    expect(isKeptUnnamed(window({ keepInList: true, name: 'Trip' }))).toBe(false);
    expect(isKeptUnnamed(window({ keepInList: true, archivedAt: 1 }))).toBe(false);
    expect(isKeptUnnamed(window())).toBe(false);
  });
});
