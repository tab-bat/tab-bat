import { describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../lists/event-log';
import { followPlace } from './connect';
import { generateKey, makeKeyCheck } from './format';
import type { FollowPlace, KeyFollow } from './keystore';
import { newKeyForAll } from './new-key';

const F = 'Tab-Bat';
const ME = 'me-1';

/** A folder, a WebDAV and a server with the old key and another device's files. */
async function setup() {
  const old = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
  const stores = { local: new MemoryStore(), webdav: new MemoryStore(), server: new MemoryStore() };
  for (const store of [stores.local, stores.webdav]) {
    await store.put(`${F}/keycheck.json`, old);
    await store.put(`${F}/devices/other.json`, '{}');
  }
  await stores.server.put('keycheck.json', old);
  const checkOf = (target: FollowPlace) =>
    stores[target].files.get(target === 'server' ? 'keycheck.json' : `${F}/keycheck.json`);
  const places = (['local', 'webdav', 'server'] as const).map((target) => ({
    target,
    store: () => Promise.resolve(stores[target]),
    ...(target === 'server' ? { folder: '' } : {}),
  }));
  const kept: { key: CryptoKey; checkText: string; follow: KeyFollow }[] = [];
  const settled = vi.fn<(target: FollowPlace, checkText: string) => Promise<void>>();
  settled.mockResolvedValue();
  const run = (keep?: () => Promise<void>) =>
    newKeyForAll(places, {
      folder: F,
      machineId: ME,
      now: 7,
      keep: async ({ key, checkText, follow }) => {
        // Nothing has the new key yet when it is kept.
        for (const { target } of places) expect(checkOf(target)).not.toBe(checkText);
        await keep?.();
        kept.push({ key, checkText, follow });
      },
      settled,
    });
  return { old, stores, checkOf, places, kept, settled, run };
}

describe('a new key for all devices (newKeyForAll)', () => {
  it('every storage location gets it, what its key check said is kept aside', async () => {
    const s = await setup();
    expect(await s.run()).toEqual({ status: 'made', later: [], newer: [] });
    const { checkText, follow } = s.kept[0]!;
    for (const target of ['local', 'webdav', 'server'] as const) {
      expect(s.checkOf(target)).toBe(checkText);
      expect(follow[target]).toEqual({ was: s.old });
      expect(s.settled).toHaveBeenCalledWith(target, checkText);
    }
    expect(s.stores.webdav.files.get(`${F}/_removed/${ME}--7/keycheck.json`)).toBe(s.old);
    expect(s.stores.server.files.get(`_removed/${ME}--7/keycheck.json`)).toBe(s.old);
  });

  it('the second one refuses writing: no key was made and nothing changed anywhere', async () => {
    const s = await setup();
    s.stores.webdav.put = () => Promise.reject(new Error('403'));
    expect(await s.run()).toMatchObject({ status: 'stopped', target: 'webdav' });
    expect(s.kept).toEqual([]);
    for (const target of ['local', 'webdav', 'server'] as const) {
      expect(s.checkOf(target)).toBe(s.old);
    }
  });

  it('a storage location without a key check gets it, but not over one written since', async () => {
    const s = await setup();
    s.stores.server.files.delete('keycheck.json');
    s.stores.webdav.files.delete(`${F}/keycheck.json`);
    const result = await s.run(() => s.stores.webdav.put(`${F}/keycheck.json`, s.old));
    expect(result).toEqual({ status: 'made', later: [], newer: ['webdav'] });
    expect(s.kept[0]!.follow.server).toEqual({ was: null });
    expect(s.checkOf('server')).toBe(s.kept[0]!.checkText);
    expect(s.checkOf('webdav')).toBe(s.old);
  });

  it('one that cannot be opened stops it too', async () => {
    const s = await setup();
    s.places[2]!.store = () => Promise.reject(new Error('no-access'));
    expect(await s.run()).toMatchObject({ status: 'stopped', target: 'server' });
    s.places[2]!.store = () => Promise.resolve(undefined as never);
    expect(await s.run()).toMatchObject({ status: 'stopped', target: 'server' });
    expect(s.kept).toEqual([]);
  });

  it('one that fails only afterwards: the key is kept, the others go on, it follows later', async () => {
    const s = await setup();
    const put = s.stores.local.put.bind(s.stores.local);
    let offline = false;
    s.stores.local.put = (path, text) =>
      offline ? Promise.reject(new Error('offline')) : put(path, text);
    const result = await s.run(() => {
      offline = true;
      return Promise.resolve();
    });
    expect(result).toEqual({ status: 'made', later: ['local'], newer: [] });
    const { key, checkText, follow } = s.kept[0]!;
    expect(s.checkOf('local')).toBe(s.old);
    expect(s.checkOf('webdav')).toBe(checkText);
    expect(s.settled).not.toHaveBeenCalledWith('local', checkText);
    // As the background's next round does.
    offline = false;
    const options = { folder: F, machineId: ME, now: 8 };
    expect(await followPlace(key, checkText, follow.local!, s.stores.local, options)).toBe(
      'followed',
    );
    expect(s.checkOf('local')).toBe(checkText);
  });

  it('the key not kept (the database fails): no storage location has it', async () => {
    const s = await setup();
    await expect(s.run(() => Promise.reject(new Error('full')))).rejects.toThrow('full');
    for (const target of ['local', 'webdav', 'server'] as const) {
      expect(s.checkOf(target)).toBe(s.old);
    }
  });

  it('two devices at the same moment: the key check of the other one is not replaced', async () => {
    const s = await setup();
    const theirs = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    const result = await s.run(() => s.stores.webdav.put(`${F}/keycheck.json`, theirs));
    expect(result).toEqual({ status: 'made', later: [], newer: ['webdav'] });
    expect(s.checkOf('webdav')).toBe(theirs);
  });
});
