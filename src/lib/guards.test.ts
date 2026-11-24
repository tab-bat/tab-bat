import { describe, expect, it } from 'vitest';
import { isListMeta, isPresence, isRoomEvent, parseAs, roomEvents } from './guards';
import { applyEvents, emptyState, materialize } from './shared/crdt';
import { isJoinAnswer, isJoinOffer, isJoinRequest, isJoinReveal } from './sync/join';

const at = (n: number) => `${String(n).padStart(13, '0')}:0000:dev`;

describe('data from outside is checked', () => {
  it('room events: only of their shape', () => {
    const good = {
      node: 'n',
      hlc: at(1),
      fields: { type: 'note' },
      place: { parent: 'root', after: null },
    };
    expect(isRoomEvent(good)).toBe(true);
    expect(isRoomEvent({ node: 'n', hlc: at(1), deleted: true })).toBe(true);
    for (const bad of [
      null,
      [],
      { ...good, node: 5 },
      { ...good, node: '' },
      { ...good, hlc: 'yesterday' },
      { ...good, fields: [] },
      { ...good, place: { parent: 5, after: null } },
      { ...good, place: { parent: 'root', after: 7 } },
      { ...good, deleted: 'yes' },
    ]) {
      expect(isRoomEvent(bad), JSON.stringify(bad)).toBe(false);
    }
    expect(roomEvents([good, { node: 1 }, 'x'])).toEqual({ events: [good], dropped: 2 });
    expect(roomEvents({})).toEqual({ events: [], dropped: 1 });
  });

  it('a field of the wrong type does not reach the tree; an unknown one is kept as it is', () => {
    const state = emptyState();
    applyEvents(state, [
      {
        node: 't',
        hlc: at(1),
        fields: { type: 'tab', url: 5, title: 'Hotel', pinned: 'yes', future: { x: 1 } },
        place: { parent: 'root', after: null },
      },
    ]);
    const tab = materialize(state).get('t')!;
    expect(tab.url).toBeUndefined();
    expect(tab.pinned).toBeUndefined();
    expect(tab.title).toBe('Hotel');
    expect(tab.future).toEqual({ x: 1 });
  });

  it('field names every object has: the event is left out, nothing throws', () => {
    const base = { node: 't', hlc: at(1), place: { parent: 'root', after: null } };
    for (const name of ['hasOwnProperty', 'toString', 'constructor', '__proto__', 'valueOf']) {
      // As it arrives: parsed from text, so `__proto__` is a field of its own.
      const event: unknown = JSON.parse(
        JSON.stringify({ ...base, fields: { type: 'tab', url: 'https://a' } }).replace(
          '"url"',
          `"${name}":1,"url"`,
        ),
      );
      expect(isRoomEvent(event), name).toBe(false);
    }
    expect(roomEvents([{ ...base, fields: { type: 'tab' } }]).dropped).toBe(0);
  });

  it('a kind or field name every object has does not stop the tree being built', () => {
    const state = emptyState();
    // Straight into the state, past the guard (as an older version may have saved it).
    const fields: Record<string, unknown> = JSON.parse(
      '{"type":"tab","url":"https://a","hasOwnProperty":1,"toString":"x","constructor":2,"__proto__":{"url":5}}',
    );
    applyEvents(state, [
      { node: 't', hlc: at(1), fields, place: { parent: 'root', after: null } },
      { node: 'c', hlc: at(2), fields: { type: 'constructor', name: 'x' } },
      { node: 's', hlc: at(3), fields: { type: 'toString', text: 'x' } },
    ]);
    let shared: ReturnType<typeof materialize> | undefined;
    expect(() => (shared = materialize(state))).not.toThrow();
    const tab = shared!.get('t')!;
    expect(tab.url).toBe('https://a');
    expect(Object.hasOwn(tab, 'hasOwnProperty')).toBe(false);
    expect(Object.hasOwn(tab, 'constructor')).toBe(false);
    expect(Object.getPrototypeOf(tab)).toBe(Object.prototype);
  });

  it('a time stamp that the clock could never make is left out', () => {
    const good = { node: 'n', hlc: at(1), fields: { type: 'note' } };
    expect(isRoomEvent({ ...good, hlc: '10000000000000:0000:dev' })).toBe(false);
  });

  it('device notes, list descriptions and join files', () => {
    const note = { name: 'A', browser: 'Chrome', app: '1', seenAt: 1, open: ['w'], lists: ['l'] };
    expect(isPresence(note)).toBe(true);
    expect(isPresence({ ...note, open: [5] })).toBe(false);
    expect(isPresence({ ...note, seenAt: '1' })).toBe(false);
    const meta = { id: 'l', name: 'Holiday', updatedAt: 1 };
    expect(isListMeta(meta)).toBe(true);
    expect(isListMeta({ ...meta, private: 'yes' })).toBe(false);
    expect(isListMeta({ ...meta, id: 5 })).toBe(false);
    // An id that is not a list id: the private windows, or a path.
    for (const id of ['private', 'root', '..', 'a/b', '__proto__', '']) {
      expect(isListMeta({ ...meta, id })).toBe(false);
    }
    expect(parseAs('{"id":"l","name":"x","updatedAt":2}', isListMeta)).toEqual({
      id: 'l',
      name: 'x',
      updatedAt: 2,
    });
    expect(parseAs('not json', isListMeta)).toBeUndefined();
    expect(isJoinRequest({ id: 'r', commit: 'c', name: 'n', browser: 'b', createdAt: 1 })).toBe(
      true,
    );
    expect(isJoinRequest({ id: 'r', commit: 5, name: 'n', browser: 'b', createdAt: 1 })).toBe(
      false,
    );
    expect(isJoinOffer({ pub: 'p', name: 'n', createdAt: 1 })).toBe(true);
    expect(isJoinOffer({ pub: 'p', name: 'n' })).toBe(false);
    expect(isJoinReveal({ pub: {} })).toBe(false);
    expect(isJoinAnswer({ iv: 'i', data: 'd' })).toBe(true);
  });
});
