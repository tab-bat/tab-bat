import { describe, expect, it } from 'vitest';
import { applyEvents, Clock, emptyState, isAlive, type RoomEvent } from '../shared/crdt';
import { ROOT_ID } from '../tree/types';
import { goneWithList } from './restored';

const put = (node: string, at: number, parent: string = ROOT_ID): RoomEvent => ({
  node,
  hlc: `${String(at).padStart(13, '0')}:0000:b`,
  fields: { type: parent === ROOT_ID ? 'window' : 'tab' },
  place: { parent, after: null },
});

function after(events: RoomEvent[], { here = [] as string[], ids = ['w', 't', 'other'] } = {}) {
  const state = emptyState();
  applyEvents(state, events);
  const clock = new Clock('a', () => 1000);
  applyEvents(
    state,
    goneWithList(state, { before: 100, ids }, (id) => here.includes(id), clock),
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
});
