import { describe, expect, it } from 'vitest';
import { applyEvents, Clock, diffEvents, emptyState, materialize } from './crdt';
import {
  openElsewhere,
  PRESENCE_AGAIN_MS,
  PRESENCE_FRESH_MS,
  presenceDue,
  readersOf,
  snapshotEvents,
  type RoomMember,
  devicesUsing,
  openForNote,
} from './presence';
import { Tree } from '../tree/tree';
import { ROOT_ID, type TreeNode, type ListId } from '../tree/types';
import { listId, deviceId } from '../tree/test-tree';

const member = (id: string, extra: Partial<RoomMember> = {}): RoomMember => ({
  member: deviceId(id),
  name: 'Laptop',
  browser: 'Chrome',
  app: '0.31.3',
  seenAt: 1000,
  open: [],
  self: false,
  ...extra,
});

describe('presence', () => {
  it('lists the windows open on the others, not on this one or on gone ones', () => {
    const now = 1000;
    const result = openElsewhere(
      [
        member('a', { open: ['w1', 'w2'], name: 'Office' }),
        member('b', { open: ['w1'], name: 'Laptop', browser: 'Firefox' }),
        member('me', { open: ['w1'], self: true }),
        member('old', { open: ['w3'], seenAt: now - PRESENCE_FRESH_MS - 1 }),
      ],
      now,
    );
    expect(Object.fromEntries(result)).toEqual({
      w1: ['Office · Chrome', 'Laptop · Firefox'],
      w2: ['Office · Chrome'],
    });
  });

  it('tidying up a list waits for the devices that read it, older notes and this one', () => {
    const members = [
      member('me', { self: true, reads: [] }),
      member('reader', { reads: [listId('l1'), listId('l2')] }),
      member('other', { reads: [listId('l2')] }),
      member('older'),
    ];
    expect(readersOf(members, listId('l1'), deviceId('me'))).toEqual(['me', 'reader', 'older']);
    expect(readersOf(members, listId('l3'), deviceId('me'))).toEqual(['me', 'older']);
  });

  it('writes again when the open windows or the name change, or after a while', () => {
    const written = { open: ['w1', 'w2'], seenAt: 0, name: 'A' };
    expect(presenceDue(undefined, { open: [], name: 'A' }, 0)).toBe(true);
    expect(presenceDue(written, { open: ['w2', 'w1'], name: 'A' }, 10)).toBe(false);
    expect(presenceDue(written, { open: ['w1'], name: 'A' }, 10)).toBe(true);
    expect(presenceDue(written, { open: ['w1', 'w2'], name: 'B' }, 10)).toBe(true);
    expect(presenceDue(written, { open: ['w1', 'w2'], name: 'A' }, PRESENCE_AGAIN_MS)).toBe(true);
  });

  it('writes again at once when a list is left or no longer read', () => {
    const written = { open: [], seenAt: 0, name: 'A', lists: ['l1', 'l2'], reads: ['l1', 'l2'] };
    const now = { open: [], name: 'A', lists: ['l2', 'l1'], reads: ['l2', 'l1'] };
    expect(presenceDue(written, now, 10)).toBe(false);
    expect(presenceDue(written, { ...now, lists: ['l1'] }, 10)).toBe(true);
    expect(presenceDue(written, { ...now, reads: ['l1'] }, 10)).toBe(true);
  });

  it('a snapshot gives a new member the same tree', () => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 1, name: 'W' },
      ROOT_ID,
    );
    for (const id of ['a', 'b', 'c']) {
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        'w',
      );
    }
    tree.remove('b');
    const state = emptyState();
    const clock = new Clock('x');
    applyEvents(state, diffEvents(tree.map, new Map(), clock));
    tree.move('c', 'w', 0);
    applyEvents(state, diffEvents(tree.map, new Map(), clock));
    const fresh = emptyState();
    applyEvents(fresh, snapshotEvents(state, new Clock('y')));
    const strip = (s: typeof state) =>
      JSON.stringify(
        [...materialize(s).values()].map((n) => [n.id, n.parentId, n.children, n.title ?? n.name]),
      );
    expect(strip(fresh)).toEqual(strip(state));
  });
});

describe('the devices a list is active on', () => {
  it('this device first, then the one seen last; others not', () => {
    const members = [
      member('old', { seenAt: 1, lists: [listId('main')] }),
      member('new', { seenAt: 9, lists: [listId('main'), listId('work')] }),
      member('here', { self: true, seenAt: 5, lists: [listId('main')] }),
      member('none', { seenAt: 7 }),
    ];
    expect(devicesUsing(members, listId('main')).map((m) => m.member)).toEqual([
      'here',
      'new',
      'old',
    ]);
    expect(devicesUsing(members, listId('work')).map((m) => m.member)).toEqual(['new']);
    expect(devicesUsing(members, listId('windows'))).toEqual([]);
  });
});

describe('the windows a note names as open', () => {
  it('only open windows, none of a private list or of the private windows', () => {
    const win = (id: string, chromeWindowId: number | null, listId?: ListId): TreeNode => ({
      id,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId,
      createdAt: 0,
      ...(listId ? { listId } : {}),
    });
    const top = [
      win('main-open', 1),
      win('main-saved', null),
      win('work-open', 2, listId('work')),
      win('sealed-open', 3, listId('sealed')),
      win('private-open', 4, listId('private')),
      undefined,
    ];
    const kept = new Set(['sealed', 'private']);
    expect(openForNote(top, (listId) => kept.has(listId))).toEqual(['main-open', 'work-open']);
  });
});
