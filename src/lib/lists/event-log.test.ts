import { describe, expect, it } from 'vitest';
import { listFolder } from './event-log';
import { PRIVATE_LIST, ROOT_ID } from '../tree/types';
import { listId } from '../tree/test-tree';

describe('the folder of a list in a storage location', () => {
  it('is made for a list id', () => {
    expect(listFolder(listId('main'))).toBe('lists/main');
    expect(listFolder(listId('6f1c3a52-0b7e-4d0e-9a52-3c1d2e4f5a6b'))).toBe(
      'lists/6f1c3a52-0b7e-4d0e-9a52-3c1d2e4f5a6b',
    );
  });

  it.each([PRIVATE_LIST, ROOT_ID, '', '..', '../other', 'a/b', '__proto__', 'constructor'])(
    'is never made for %j: nothing of the private windows goes out, no file lands elsewhere',
    (id) => {
      expect(() => listFolder(listId(id))).toThrow('not-a-list-id');
    },
  );
});
