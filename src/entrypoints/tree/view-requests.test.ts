import { describe, expect, it } from 'vitest';
import type { FromViewMessage, SentByView } from '@/lib/messages';
import { LATE_MS, ViewRequests, whenLate } from './view-requests';

const rename: FromViewMessage = { type: 'rename', nodeId: 'n', name: 'Work' };
const insert: FromViewMessage = {
  type: 'insert',
  node: { id: 'n', type: 'note' },
  parentId: 'root',
};
const paste: FromViewMessage = { type: 'paste', items: [], rowId: 'a' };
const remove: FromViewMessage = { type: 'delete', nodeId: 'n' };
const batch = (...messages: FromViewMessage[]): FromViewMessage => ({
  type: 'batch',
  label: 'Both',
  messages,
});

describe('a late request', () => {
  it('stays only when it is text; a paste opens nothing any more', () => {
    for (const text of [rename, insert, paste]) expect(whenLate(text)).toEqual(text);
    expect(whenLate({ ...paste, open: true } as SentByView)).toEqual(paste);
    for (const type of ['undo', 'redo', 'save-close-all', 'save-close-quit', 'clear-all'] as const)
      expect(whenLate({ type })).toBeUndefined();
    expect(whenLate(remove)).toBeUndefined();
    expect(whenLate({ type: 'private-close' })).toBeUndefined();
    expect(whenLate({ type: 'new-tab', windowNodeId: 'w' })).toBeUndefined();
    // A kind of message nobody thought of here.
    expect(whenLate({ type: 'brand-new' } as unknown as SentByView)).toBeUndefined();
  });

  it('of several parts stays only if all of them do', () => {
    expect(whenLate(batch(rename, { ...paste, open: true } as FromViewMessage))).toEqual(
      batch(rename, paste),
    );
    expect(whenLate(batch(rename, remove))).toBeUndefined();
    expect(whenLate(batch(rename, batch(remove)))).toBeUndefined();
  });
});

describe('requests that wait for the tree', () => {
  it('a late delete of a new note takes back the note, and nothing is to say', () => {
    const requests = new ViewRequests();
    requests.wait(insert, 0);
    requests.wait(rename, 0);
    requests.wait({ ...rename, nodeId: 'other' } as SentByView, 0);
    requests.wait(remove, 0);
    expect(requests.holds).toBe(true);
    expect(requests.treeCame(LATE_MS + 1)).toEqual({
      send: [{ ...rename, nodeId: 'other' }],
      dropped: 0,
    });
    expect(requests.holds).toBe(false);
  });

  it('a late delete of an entry of the tree is dropped', () => {
    const requests = new ViewRequests();
    requests.wait(remove, 0);
    expect(requests.treeCame(LATE_MS + 1)).toEqual({ send: [], dropped: 1 });
  });
});
