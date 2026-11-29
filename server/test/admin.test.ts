import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteDevice, deleteList, stats } from '../src/admin.ts';
import { Store } from '../src/store.ts';

/** A server with two lists and a device with backups. */
function filled(): Store {
  const store = new Store(join(mkdtempSync(join(tmpdir(), 'tbs-admin-')), 'db.sqlite'));
  store.put('lists/a/meta.json', 'x');
  store.put('lists/b/meta.json', 'xx');
  store.put('lists/b/join/r1/request.json', 'yyy');
  store.addEvents('a', 'dev1', [
    { seq: 1, data: 'aaaa' },
    { seq: 2, data: 'bb' },
  ]);
  store.addEvents('b', 'dev1', [{ seq: 1, data: 'c' }]);
  store.put('devices/dev1.json', 'note');
  store.put('backups/dev1/2026.json', 'backup');
  return store;
}

describe('looking after the server', () => {
  it('stats: lists, devices and backups', () => {
    const s = stats(filled());
    assert.deepEqual(
      s.lists.map((l) => [l.id, l.events, l.eventBytes]),
      [
        ['a', 2, 6],
        ['b', 1, 1],
      ],
    );
    assert.equal(s.lists[1]!.fileBytes, 5);
    assert.deepEqual(
      s.devices.map((d) => d.id),
      ['dev1'],
    );
    assert.deepEqual(
      s.backups.map((b) => [b.device, b.files]),
      [['dev1', 1]],
    );
  });

  it('a list and a device can be deleted by hand', () => {
    const store = filled();
    assert.deepEqual(deleteList(store, 'b'), { events: 1 });
    assert.deepEqual(
      stats(store).lists.map((l) => l.id),
      ['a'],
    );
    assert.equal(store.get('lists/b/join/r1/request.json'), undefined);
    assert.deepEqual(deleteDevice(store, 'dev1'), { backups: 1 });
    const s = stats(store);
    assert.equal(s.devices.length, 0);
    assert.equal(s.backups.length, 0);
    // Its part of the lists stays: it is the lists' content.
    assert.equal(s.lists[0]!.events, 2);
  });

  it('events that every snapshot covers go, the newest of a member stays', () => {
    const store = filled();
    assert.equal(store.pruneEvents('a', { dev1: 5 }), 1);
    assert.equal(store.lastSeq('a', 'dev1'), 2);
  });
});

describe('a new key for a list', () => {
  it('emptying its room takes its snapshots too', () => {
    const store = filled();
    store.put('lists/a/snapshots/dev1.json', 'old key');
    store.deleteRoom('a');
    assert.equal(store.get('lists/a/snapshots/dev1.json'), undefined);
    assert.equal(store.lastSeq('a', 'dev1'), 0);
    // The list's description stays: it is written anew with the new key.
    assert.equal(store.get('lists/a/meta.json')?.data, 'x');
  });
});
