/**
 * The copy taken along when leaving a list, from a record that cannot be read as a tree: it
 * says so instead of giving an empty copy.
 */
import { describe, expect, it, vi } from 'vitest';
import { newListRecord } from '../lists/replica';
import { applyEvents, Clock } from '../shared/crdt';
import { listId, deviceId } from '../tree/test-tree';

// What `readOnlyNodes` gives for a tree it cannot read (too many nodes, say).
vi.mock('./remotes', () => ({ readOnlyNodes: () => ({ nodes: [], error: 'damaged' }) }));

const { entriesOfRecord } = await import('./lists-controller');

describe('a record that cannot be read as a tree', () => {
  it('gives "damaged", never an empty copy', () => {
    const list = listId('list-damaged');
    const record = newListRecord(list, deviceId('dev-a'));
    applyEvents(record.state, [
      { node: 'w', hlc: new Clock('dev-b').tick(), fields: { type: 'window', name: 'W' } },
    ]);
    expect(entriesOfRecord(record, list)).toBe('damaged');
  });
});
