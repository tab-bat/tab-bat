import { describe, expect, it } from 'vitest';
import type { RoomMember } from '../shared/presence';
import { changedBy, RECENT_MS, usedElsewhere } from './usage';
import { listId, deviceId } from '../tree/test-tree';

const device = (member: string, extra: Partial<RoomMember> = {}): RoomMember => ({
  member: deviceId(member),
  self: false,
  name: member,
  browser: 'Chrome',
  app: '',
  seenAt: 0,
  open: [],
  ...extra,
});

describe('who uses a list', () => {
  const now = 100 * RECENT_MS;
  it('the last change: this device, a device seen here, or another one', () => {
    const devices = [device('laptop'), device('here', { self: true })];
    expect(
      changedBy({ listId: listId('a'), changedAt: 5, changedBy: 'here', self: true }, devices),
    ).toEqual({ kind: 'self' });
    expect(
      changedBy({ listId: listId('a'), changedAt: 5, changedBy: 'laptop', self: false }, devices),
    ).toEqual({
      kind: 'device',
      label: 'laptop · Chrome',
    });
    expect(
      changedBy({ listId: listId('a'), changedAt: 5, changedBy: 'work', self: false }, devices),
    ).toEqual({
      kind: 'unknown',
    });
    expect(changedBy({ listId: listId('a'), self: false }, devices)).toBeUndefined();
  });

  it('in use elsewhere: changed lately on another device, or active on one seen here', () => {
    const lately = { listId: listId('a'), changedAt: now - 1000, changedBy: 'work', self: false };
    const long = {
      listId: listId('a'),
      changedAt: now - 2 * RECENT_MS,
      changedBy: 'work',
      self: false,
    };
    // Not seen from here at all, but changed there lately: the DE-0CX case.
    expect(usedElsewhere(listId('a'), lately, [], now)).toBe(true);
    expect(usedElsewhere(listId('a'), long, [], now)).toBe(false);
    expect(usedElsewhere(listId('a'), { ...lately, self: true }, [], now)).toBe(false);
    expect(
      usedElsewhere(listId('a'), long, [device('laptop', { lists: [listId('a')] })], now),
    ).toBe(true);
    expect(
      usedElsewhere(listId('a'), long, [device('here', { self: true, lists: [listId('a')] })], now),
    ).toBe(false);
  });
});
