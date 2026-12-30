import { describe, expect, it } from 'vitest';
import { createBackup } from '../backup';
import { MemoryStore } from '../lists/event-log';
import { deviceId } from '../tree/test-tree';
import { ROOT_ID } from '../tree/types';
import { encodeEnvelope, generateKey, sealText } from './format';
import { sealedThere } from './place-sealed';

const F = 'Tab-Bat';

async function place(files: Record<string, string>) {
  const store = new MemoryStore();
  for (const [path, text] of Object.entries(files)) await store.put(`${F}/${path}`, text);
  return store;
}
const newKey = async () => (await generateKey()).key;
const plain = (text = '{}') => sealText(undefined, text);
const backup = (key?: CryptoKey) =>
  encodeEnvelope(createBackup([{ id: ROOT_ID, type: 'root', parentId: null, children: [] }], 1), {
    kind: 'backup',
    machine: { id: deviceId('a'), name: 'A', browser: 'Chrome', app: '1' },
    ...(key ? { key } : {}),
  });

describe('encrypted files in a storage location without a key check (sealedThere)', () => {
  it('empty, or in use without encryption: none', async () => {
    const key = await newKey();
    expect(await sealedThere(new MemoryStore(), F, key)).toBe('none');
    const store = await place({
      'settings.json': await plain(),
      'devices/a.json': await plain(),
      'lists/L/meta.json': await plain(),
      'backups/a/1.json': await backup(),
    });
    expect(await sealedThere(store, F, undefined)).toBe('none');
    expect(await sealedThere(store, F, key)).toBe('none');
  });

  it('each kind of file alone says it, and whether the key opens it', async () => {
    const key = await newKey();
    const files = {
      'settings.json': await sealText(key, '{}', 'settings'),
      'devices/a.json': await sealText(key, '{}', 'presence|a'),
      'lists/L/meta.json': await sealText(key, '{}', 'meta|L'),
      'backups/a/1.json': await backup(key),
    };
    for (const [path, text] of Object.entries(files)) {
      const store = await place({ [path]: text });
      expect([path, await sealedThere(store, F, undefined)]).toEqual([path, 'other']);
      expect([path, await sealedThere(store, F, key)]).toEqual([path, 'fits']);
      expect([path, await sealedThere(store, F, await newKey())]).toEqual([path, 'other']);
    }
  });

  it('after a new key: old files beside new ones, both keys are at home there', async () => {
    const [old, next] = [await newKey(), await newKey()];
    const store = await place({
      'settings.json': await sealText(old, '{}', 'settings'),
      'devices/a.json': await sealText(next, '{}', 'presence|a'),
    });
    expect(await sealedThere(store, F, next)).toBe('fits');
    expect(await sealedThere(store, F, old)).toBe('fits');
  });

  it('a private list in a storage location without encryption is no sign of a key', async () => {
    const own = await newKey();
    const store = await place({
      'lists/P/meta.json': await plain(),
      'lists/P/secret.json': await sealText(own, '{}', 'secret|P'),
      'lists/P/events/a/0000000001.json': await sealText(own, '{}', 'event'),
    });
    expect(await sealedThere(store, F, undefined)).toBe('none');
  });

  it('only files that cannot be read, or a list without its description: not known, not empty', async () => {
    expect(await sealedThere(await place({ 'settings.json': '' }), F, undefined)).toBe('unclear');
    const list = await place({ 'lists/L/events/a/0000000001.json': 'x' });
    expect(await sealedThere(list, F, undefined)).toBe('unclear');
    // Beside a plain one, the storage location is known to be without encryption.
    await list.put(`${F}/devices/a.json`, await plain());
    expect(await sealedThere(list, F, undefined)).toBe('none');
  });

  it('folders of others without a file yet (a cloud folder still arriving): not known, not empty', async () => {
    /** A store with folders that hold nothing. */
    const withFolder = (parent: string, name: string) => {
      const store = new MemoryStore();
      const list = store.list.bind(store);
      store.list = async (path) =>
        path === `${F}/${parent}` ? [{ name, folder: true }] : await list(path);
      return store;
    };
    const key = await newKey();
    expect(await sealedThere(withFolder('lists', 'L'), F, key)).toBe('unclear');
    expect(await sealedThere(withFolder('backups', 'other'), F, key)).toBe('unclear');
    // This device's own says nothing.
    expect(await sealedThere(withFolder('backups', 'me'), F, key, { machineId: 'me' })).toBe(
      'none',
    );
  });

  it('plain shared settings or a plain list: one old sealed note does not make it unknown', async () => {
    const old = await newKey();
    const note = { 'devices/old.json': await sealText(old, '{}', 'presence|old') };
    for (const shared of ['settings.json', 'lists/L/meta.json']) {
      const store = await place({ ...note, [shared]: await plain() });
      for (const key of [undefined, await newKey()]) {
        expect([shared, await sealedThere(store, F, key)]).toEqual([shared, 'none']);
      }
    }
    // A plain note alone does not say it: a device without encryption may have left it there.
    const notes = await place({ ...note, 'devices/a.json': await plain() });
    expect(await sealedThere(notes, F, undefined)).toBe('other');
  });

  it('sealed and plain shared files: in use encrypted for a new device, plain for one that uses it so', async () => {
    const store = await place({
      'settings.json': await plain(),
      'lists/L/meta.json': await sealText(await newKey(), '{}', 'meta|L'),
    });
    expect(await sealedThere(store, F, undefined)).toBe('other');
    expect(await sealedThere(store, F, undefined, { plainCounts: true })).toBe('none');
  });

  it('what cannot be fetched is unknown: it fails instead of saying "none"', async () => {
    const store = await place({ 'settings.json': await plain() });
    store.get = () => Promise.reject(new Error('offline'));
    await expect(sealedThere(store, F, undefined)).rejects.toThrow('offline');
  });
});
