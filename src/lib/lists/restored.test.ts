import { describe, expect, it } from 'vitest';
import { applyEvents, Clock, emptyState, isAlive, type RoomEvent } from '../shared/crdt';
import { ROOT_ID } from '../tree/types';
import { cleanupTime, goneWithList } from './restored';

const put = (node: string, at: number, parent: string = ROOT_ID): RoomEvent => ({
  node,
  hlc: `${String(at).padStart(13, '0')}:0000:b`,
  fields: { type: parent === ROOT_ID ? 'window' : 'tab' },
  place: { parent, after: null },
});

function after(
  events: RoomEvent[],
  { here = [] as string[], ids = ['w', 't', 'other'], copiesHere = true } = {},
) {
  const state = emptyState();
  applyEvents(state, events);
  const clock = new Clock('a', () => 1000);
  applyEvents(
    state,
    goneWithList(
      state,
      { before: 100, stamp: 100, ids, until: 0, copiesHere },
      (id) => here.includes(id),
      clock,
      'a',
    ),
  );
  return events.map((event) => event.node).filter((id) => isAlive(state, id));
}

describe('what a restored list held when it was deleted', () => {
  it('goes, up to the time of the deletion, if the file had it', () => {
    expect(after([put('w', 10), put('t', 100, 'w')])).toEqual([]);
    expect(after([put('w', 10), put('t', 100, 'w')], { ids: [] })).toEqual(['w', 't']);
  });

  it('a window stays whole when something in it was changed later, is here, or is not in the file', () => {
    const before = [put('w', 10), put('t', 10, 'w'), put('other', 10)];
    expect(after([...before, put('t', 101, 'w')])).toEqual(['w', 't', 't']);
    expect(after(before, { here: ['t'] })).toEqual(['w', 't']);
    expect(after([...before, put('added', 50, 'w')])).toEqual(['w', 't', 'added']);
    expect(after([put('mine', 10)])).toEqual(['mine']);
  });

  it('stamps its deletions right after the deletion: a later change from away wins, and gets its window back', () => {
    const state = emptyState();
    applyEvents(state, [put('w', 10), put('t', 10, 'w')]);
    const clock = new Clock('a', () => 1000);
    const restored = { before: 100, stamp: 100, ids: ['w', 't'], until: 0, copiesHere: true };
    const before = JSON.stringify([...state]);
    const gone = goneWithList(state, restored, () => false, clock, 'a');
    // It only gives the events.
    expect(JSON.stringify([...state])).toBe(before);
    expect(gone.map((event) => event.hlc)).toEqual([cleanupTime(100, 'a'), cleanupTime(100, 'a')]);
    applyEvents(state, gone);
    // Renamed on a device that was away, after the deletion, arriving now.
    applyEvents(state, [{ node: 't', hlc: put('t', 150).hlc, fields: { title: 'renamed' } }]);
    expect(isAlive(state, 't')).toBe(true);
    applyEvents(
      state,
      goneWithList(state, restored, () => false, clock, 'a'),
    );
    expect(isAlive(state, 'w')).toBe(true);
    expect(isAlive(state, 't')).toBe(true);
    // Nothing left to do: no more events.
    expect(goneWithList(state, restored, () => false, clock, 'a')).toEqual([]);
  });

  it('stays while the copies are not here', () => {
    expect(after([put('w', 10), put('t', 100, 'w')], { copiesHere: false })).toEqual(['w', 't']);
  });

  it('undone, redone and undone again: comes back, goes, comes back; a change since wins', () => {
    const state = emptyState();
    applyEvents(state, [put('w', 10), put('t', 10, 'w'), put('other', 10)]);
    const clock = new Clock('a', () => 1000);
    const ids = ['w', 't', 'other'];
    const open = new Set<string>();
    const look = (copiesHere: boolean) => {
      const restored = { before: 100, stamp: 100, ids, until: 0, copiesHere };
      const here = (id: string) => open.has(id);
      const done = goneWithList(state, restored, here, clock, 'a');
      applyEvents(state, done);
      expect(goneWithList(state, restored, here, clock, 'a')).toEqual([]);
      return ids.filter((id) => isAlive(state, id));
    };
    applyEvents(
      state,
      goneWithList(
        state,
        { before: 100, stamp: 100, ids, until: 0, copiesHere: true },
        () => false,
        clock,
        'a',
      ),
    );
    expect(ids.filter((id) => isAlive(state, id))).toEqual([]);
    expect(look(false)).toEqual(ids);
    expect(look(true)).toEqual([]);
    expect(look(false)).toEqual(ids);
    // Changed since, or open here: it stays, with its window.
    applyEvents(state, [{ node: 't', hlc: put('t', 150).hlc, fields: { title: 'renamed' } }]);
    open.add('other');
    expect(look(true)).toEqual(ids);
    // Deleted elsewhere since: the undo does not bring it back.
    applyEvents(state, [{ node: 'other', hlc: put('other', 200).hlc, deleted: true }]);
    expect(look(false)).toEqual(['w', 't']);
  });
});
