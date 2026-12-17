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

function after(events: RoomEvent[], here: string[] = []) {
  const state = emptyState();
  applyEvents(state, events);
  const clock = new Clock('a', () => 1000);
  applyEvents(
    state,
    goneWithList(state, 100, (id) => here.includes(id), clock),
  );
  return events.map((event) => event.node).filter((id) => isAlive(state, id));
}

describe('what a restored list held when it was deleted', () => {
  it('goes, up to the time of the deletion', () => {
    expect(after([put('w', 10), put('t', 100, 'w')])).toEqual([]);
  });

  it('a window stays whole when something in it was changed later, or is here', () => {
    const before = [put('w', 10), put('t', 10, 'w'), put('other', 10)];
    expect(after([...before, put('new', 101, 'w')])).toEqual(['w', 't', 'new']);
    expect(after(before, ['t'])).toEqual(['w', 't']);
  });
});
