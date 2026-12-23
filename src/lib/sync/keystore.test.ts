import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addPendingListKey,
  clearJoinKeys,
  clearListKey,
  clearSyncKey,
  dropPendingListKey,
  loadJoinKeys,
  loadKeyCheck,
  loadListKey,
  loadSyncKey,
  pendingListKeys,
  saveJoinKeys,
  saveKeyCheck,
  saveListKey,
  saveSyncKey,
} from './keystore';

const aesKey = (extractable = false) =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, extractable, ['encrypt', 'decrypt']);

/** Whether two keys are the same key: what one seals, the other opens. */
async function sameKey(a: CryptoKey, b: CryptoKey): Promise<boolean> {
  const iv = new Uint8Array(12);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, a, new Uint8Array([1, 2]));
  return crypto.subtle
    .decrypt({ name: 'AES-GCM', iv }, b, sealed)
    .then(() => true)
    .catch(() => false);
}

describe('the key store', () => {
  afterEach(() => vi.useRealTimers());

  it('the sync key and its check go there and back; clearing takes both', async () => {
    expect(await loadSyncKey()).toBeUndefined();
    const key = await aesKey();
    await saveSyncKey(key);
    await saveKeyCheck('check-text');
    const loaded = await loadSyncKey();
    expect(loaded?.extractable).toBe(false);
    expect(await sameKey(key, loaded!)).toBe(true);
    expect(await loadKeyCheck()).toBe('check-text');
    await clearSyncKey();
    expect(await loadSyncKey()).toBeUndefined();
    expect(await loadKeyCheck()).toBeUndefined();
  });

  it('a key with its check: stored in one step, both or neither', async () => {
    const begun = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await saveSyncKey(await aesKey(), 'its check');
    expect(begun).toHaveBeenCalledTimes(1);
    begun.mockRestore();
    expect(await loadKeyCheck()).toBe('its check');
    // Without one, the check here stays.
    await saveSyncKey(await aesKey());
    expect(await loadKeyCheck()).toBe('its check');
    await clearSyncKey();
  });

  it('a list key per list; clearing one leaves the others and the sync key', async () => {
    const sync = await aesKey();
    const one = await aesKey(true);
    const two = await aesKey(true);
    await saveSyncKey(sync);
    await saveListKey('one', one);
    await saveListKey('two', two);
    expect(await sameKey(one, (await loadListKey('one'))!)).toBe(true);
    expect(await sameKey(one, (await loadListKey('two'))!)).toBe(false);
    expect(await loadListKey('three')).toBeUndefined();
    await clearListKey('one');
    expect(await loadListKey('one')).toBeUndefined();
    expect(await loadListKey('two')).toBeDefined();
    expect(await loadSyncKey()).toBeDefined();
    await clearListKey('two');
    await clearSyncKey();
  });

  it('a list key does not answer for the sync key or a join of the same name', async () => {
    await saveListKey('x', await aesKey());
    expect(await loadSyncKey()).toBeUndefined();
    expect(await loadJoinKeys('x')).toBeUndefined();
    await clearListKey('x');
  });

  it('join keys while a join is open', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
      'deriveKey',
    ]);
    await saveJoinKeys('j', pair);
    const loaded = await loadJoinKeys('j');
    expect(loaded?.privateKey.type).toBe('private');
    expect(loaded?.publicKey.type).toBe('public');
    await clearJoinKeys('j');
    expect(await loadJoinKeys('j')).toBeUndefined();
  });

  it('keys entered for a list not here yet wait a week, then go', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000_000);
    const key = await aesKey();
    await addPendingListKey(key);
    // A list key is no pending key.
    await saveListKey('l', await aesKey());
    const [pending, ...more] = await pendingListKeys(1_000_000);
    expect(more).toEqual([]);
    expect(pending!.id).toMatch(/^pending:1000000:/);
    expect(await sameKey(key, pending!.key)).toBe(true);
    const week = 7 * 24 * 60 * 60 * 1000;
    expect(await pendingListKeys(1_000_000 + week)).toHaveLength(1);
    expect(await pendingListKeys(1_000_000 + week + 1)).toEqual([]);
    // Gone for good, not only left out.
    expect(await pendingListKeys(1_000_000)).toEqual([]);
    expect(await loadListKey('l')).toBeDefined();
    await clearListKey('l');
  });

  it('a pending key that opened its list is dropped', async () => {
    await addPendingListKey(await aesKey());
    const [pending] = await pendingListKeys();
    await dropPendingListKey(pending!.id);
    expect(await pendingListKeys()).toEqual([]);
  });

  it('a database that cannot be opened is an error, not "no key"', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      const request = {} as IDBOpenDBRequest;
      queueMicrotask(() => {
        Object.defineProperty(request, 'error', { value: new DOMException('x', 'UnknownError') });
        request.onerror?.(new Event('error'));
      });
      return request;
    });
    try {
      await expect(loadSyncKey()).rejects.toMatchObject({ name: 'UnknownError' });
      await expect(saveListKey('l', await aesKey())).rejects.toMatchObject({
        name: 'UnknownError',
      });
    } finally {
      open.mockRestore();
    }
  });
});
