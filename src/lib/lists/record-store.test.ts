import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FileLog, MemoryStore } from './event-log';
import { forgetRecord, loadRecord, recordIds, saveRecord } from './record-store';
import { clockFor, exchange, newListRecord, pull, push, type Seal } from './replica';
import type { RoomEvent } from '../shared/crdt';
import { Tree } from '../tree/tree';
import { ROOT_ID } from '../tree/types';

const plain: Seal = {
  seal: async (events: RoomEvent[]) => JSON.stringify(events),
  open: async (data: string) => JSON.parse(data) as RoomEvent[],
};

describe('the sync records of lists', () => {
  it('a record with its maps goes there and back unchanged', async () => {
    const tree = Tree.empty();
    tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: 'rs',
        name: 'Holiday',
      },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 't',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.com',
        title: 'Hotel',
        pinned: false,
        active: false,
      },
      'w',
    );
    const record = newListRecord('rs', 'dev-a');
    const places = [{ id: 'folder', log: new FileLog(new MemoryStore()) }];
    const clock = clockFor(record);
    const pulled = await pull(record, places, plain, clock);
    const { events } = exchange(record, tree, clock, pulled);
    // One place set up but not there: the pack is kept.
    await push(record, places, plain, events, ['folder', 'away']);
    record.pending = ['t'];
    record.clearPending = ['old'];
    expect(record.state.size).toBeGreaterThan(0);
    expect(record.known.size).toBeGreaterThan(0);
    expect(record.packs.length).toBe(1);

    await saveRecord(record);
    const loaded = await loadRecord('rs');
    expect(loaded).toEqual(record);
    expect(loaded!.state).toBeInstanceOf(Map);
    expect(loaded!.known).toBeInstanceOf(Map);
    // A copy, not the same object.
    expect(loaded).not.toBe(record);
  });

  it('lists the records there are; forgetting one leaves the others', async () => {
    await saveRecord(newListRecord('x1', 'm'));
    await saveRecord(newListRecord('x2', 'm'));
    expect(await recordIds()).toEqual(expect.arrayContaining(['x1', 'x2']));
    await forgetRecord('x1');
    expect(await loadRecord('x1')).toBeUndefined();
    expect(await loadRecord('x2')).toEqual(newListRecord('x2', 'm'));
    expect(await recordIds()).not.toContain('x1');
    await forgetRecord('nothing');
  });

  it('saving again replaces the record', async () => {
    const record = newListRecord('x3', 'm');
    await saveRecord(record);
    record.seq = 5;
    record.fresh = false;
    await saveRecord(record);
    expect(await loadRecord('x3')).toMatchObject({ seq: 5, fresh: false });
  });
});
