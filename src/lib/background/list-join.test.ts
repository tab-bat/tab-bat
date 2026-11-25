import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../lists/event-log';
import {
  commitTo,
  JOIN_OLDER,
  JOIN_SEAL,
  newJoinKeys,
  openSecret,
  publicKeyText,
} from '../sync/join';
import { exportRaw, generateKey } from '../sync/format';
import { listId } from '../tree/test-tree';
import { loadListKey, saveListKey } from '../sync/keystore';
import {
  approveJoin,
  confirmListJoin,
  findRequests,
  followJoin,
  offerJoin,
  requestJoin,
  revealOf,
  type IncomingJoin,
  type OutgoingJoin,
} from './list-join';

const LIST = listId('11111111-2222-3333-4444-555555555555');
const self = { name: 'Neu', browser: 'Chrome' };
const path = (id: string, file: string) => `lists/${LIST}/join/${id}/${file}`;

/** A list's key on the device that has it (both devices share the test's key store). */
async function holderKey(): Promise<CryptoKey> {
  const { key } = await generateKey();
  await saveListKey(LIST, key);
  return key;
}

/** Saving the join: nothing to do in most tests. */
const remember = () => Promise.resolve();

async function step(store: MemoryStore, join: OutgoingJoin): Promise<OutgoingJoin> {
  const next = await followJoin([store], join, { remember });
  if (typeof next === 'string') throw new Error(next);
  return next;
}

describe('joining a private list', () => {
  it('both show the same code, and the new device gets the key', async () => {
    const key = await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    const shown = await revealOf([store], theirs!);
    expect(shown?.code).toMatch(/^\d{3} \d{3}$/);
    expect(mine.code).toBe(shown?.code);
    await approveJoin([store], { ...theirs!, ...shown });
    // Bound to this join: the request said its device reads such answers.
    expect(JSON.parse(store.files.get(path(mine.id, 'answer.json'))!).v).toBe(JOIN_SEAL);
    expect(await followJoin([store], confirmListJoin(mine), { remember })).toBe('done');
    const got = await loadListKey(LIST);
    expect(await exportRaw(got!)).toEqual(await exportRaw(key));
  });

  it('a request swapped after comparing gives the intruder nothing', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [first] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], first!, 'Alt');
    mine = await step(store, mine);
    const shown = await revealOf([store], first!);
    const noted: IncomingJoin = { ...first!, ...shown };
    // Someone who can write to the place swaps in their own key after the comparing.
    const intruder = await newJoinKeys();
    const intruderPub = await publicKeyText(intruder);
    const request = JSON.parse(store.files.get(path(mine.id, 'request.json'))!);
    store.files.set(
      path(mine.id, 'request.json'),
      JSON.stringify({ ...request, commit: await commitTo(intruderPub) }),
    );
    store.files.set(path(mine.id, 'reveal.json'), JSON.stringify({ pub: intruderPub }));
    await approveJoin([store], noted);
    const answer = JSON.parse(store.files.get(path(mine.id, 'answer.json'))!);
    const offer = JSON.parse(store.files.get(path(mine.id, 'offer.json'))!);
    await expect(
      openSecret(intruder, offer.pub, answer, `tab-bat-list-join:${LIST}:${mine.id}`),
    ).rejects.toThrow();
    expect(await followJoin([store], confirmListJoin(mine), { remember })).toBe('done');
  });

  it('a foreign request: the codes differ, or no code shows at all', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    // The request is swapped before the device with the key sees it.
    const intruder = await newJoinKeys();
    const intruderPub = await publicKeyText(intruder);
    const request = JSON.parse(store.files.get(path(mine.id, 'request.json'))!);
    store.files.set(
      path(mine.id, 'request.json'),
      JSON.stringify({ ...request, commit: await commitTo(intruderPub) }),
    );
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    // The new device's own key does not fit the swapped hash: no code over there.
    expect(await revealOf([store], theirs!)).toBeUndefined();
    // The intruder shows its key instead: then the two codes differ.
    store.files.set(path(mine.id, 'reveal.json'), JSON.stringify({ pub: intruderPub }));
    const shown = await revealOf([store], theirs!);
    expect(shown?.code).toBeDefined();
    expect(shown?.code).not.toBe(mine.code);
  });

  it('an offer swapped later changes nothing on the new device', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    const code = mine.code;
    const other = await newJoinKeys();
    store.files.set(
      path(mine.id, 'offer.json'),
      JSON.stringify({ pub: await publicKeyText(other), name: 'X', createdAt: Date.now() }),
    );
    mine = await step(store, mine);
    expect(mine.code).toBe(code);
  });

  it('a key that does not open the list is not kept', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    await approveJoin([store], { ...theirs!, ...(await revealOf([store], theirs!)) });
    const next = await followJoin([store], confirmListJoin(mine), {
      fits: () => Promise.resolve(false),
      remember,
    });
    expect(next).not.toBe('done');
  });

  it('the offer seen is saved before the new device shows its key', async () => {
    await holderKey();
    const store = new MemoryStore();
    const mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    const offerPub = JSON.parse(store.files.get(path(mine.id, 'offer.json'))!).pub;
    const order: string[] = [];
    const put = store.put.bind(store);
    store.put = (file: string, text: string) => {
      order.push(file.split('/').pop()!);
      return put(file, text);
    };
    const saved: OutgoingJoin[] = [];
    await followJoin([store], mine, {
      remember: (join) => {
        order.push('saved');
        saved.push(join);
        return Promise.resolve();
      },
    });
    expect(order).toEqual(['saved', 'reveal.json']);
    expect(saved).toEqual([{ ...mine, offerPub, from: 'Alt' }]);
  });

  it('when saving fails, the key is not shown', async () => {
    await holderKey();
    const store = new MemoryStore();
    const mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    await expect(
      followJoin([store], mine, { remember: () => Promise.reject(new Error('full')) }),
    ).rejects.toThrow('full');
    expect(store.files.has(path(mine.id, 'reveal.json'))).toBe(false);
  });

  it('the new device keeps no key before the code was confirmed on it', async () => {
    const key = await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    await approveJoin([store], { ...theirs!, ...(await revealOf([store], theirs!)) });
    // Only the test's key store: the key here must stay as it was until confirmed.
    const { key: other } = await generateKey();
    await saveListKey(LIST, other);
    for (let round = 0; round < 3; round++) mine = await step(store, mine);
    expect(mine.confirmed).toBeUndefined();
    expect(await exportRaw((await loadListKey(LIST))!)).toEqual(await exportRaw(other));
    expect(store.files.has(path(mine.id, 'answer.json'))).toBe(true);
    // Confirmed: now it is taken.
    expect(await followJoin([store], confirmListJoin(mine), { remember })).toBe('done');
    expect(await exportRaw((await loadListKey(LIST))!)).toEqual(await exportRaw(key));
  });

  it('confirming needs a code to compare', async () => {
    const store = new MemoryStore();
    const mine = await requestJoin([store], LIST, self);
    expect(confirmListJoin(mine).confirmed).toBeUndefined();
  });
});

describe('requests are checked', () => {
  it('one from the future is cleared away, not kept for ever', async () => {
    const store = new MemoryStore();
    const mine = await requestJoin([store], LIST, self);
    const request = JSON.parse(store.files.get(path(mine.id, 'request.json'))!);
    store.files.set(
      path(mine.id, 'request.json'),
      JSON.stringify({ ...request, createdAt: Date.now() + 10 * 60 * 60 * 1000 }),
    );
    expect((await findRequests([store], [LIST])).found).toEqual([]);
    expect(store.files.has(path(mine.id, 'request.json'))).toBe(false);
  });

  it('a damaged one is left alone', async () => {
    const store = new MemoryStore();
    store.files.set(path('x', 'request.json'), '{"commit":');
    expect((await findRequests([store], [LIST])).found).toEqual([]);
  });
});

describe('a storage location that cannot be read', () => {
  /** The store, failing every read while `down`. */
  function flaky(store: MemoryStore) {
    const state = { down: false };
    const fail = () => Promise.reject(new Error('offline'));
    const flakyStore = Object.assign(Object.create(store) as MemoryStore, {
      get: (path: string) => (state.down ? fail() : store.get(path)),
      list: (path: string) => (state.down ? fail() : store.list(path)),
    });
    return { store: flakyStore, state };
  }

  it('leaves the requests of the list unread, not gone', async () => {
    const store = new MemoryStore();
    await requestJoin([store], LIST, self);
    const { store: down, state } = flaky(store);
    state.down = true;
    expect(await findRequests([down], [LIST])).toEqual({ found: [], unread: new Set([LIST]) });
    state.down = false;
    const { found, unread } = await findRequests([down], [LIST]);
    expect(found).toHaveLength(1);
    expect(unread.size).toBe(0);
  });

  it('does not take an approval as sent, and keeps the keys for it', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    const shown = await revealOf([store], theirs!);
    const { store: down, state } = flaky(store);
    state.down = true;
    await expect(approveJoin([down], { ...theirs!, ...shown })).rejects.toThrow('offline');
    // Back again: the same approval goes out, the keys for it are still here.
    state.down = false;
    await approveJoin([down], { ...theirs!, ...shown });
    expect(await followJoin([store], confirmListJoin(mine), { remember })).toBe('done');
  });

  it('an approval for a request that is gone says so', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    const shown = await revealOf([store], theirs!);
    store.files.delete(path(mine.id, 'request.json'));
    await expect(approveJoin([store], { ...theirs!, ...shown })).rejects.toThrow('gone');
  });

  it('shows the key of the new device again when no location took it', async () => {
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    const refusing = Object.assign(Object.create(store) as MemoryStore, {
      put: () => Promise.reject(new Error('offline')),
    });
    mine = await step(refusing, mine);
    expect(store.files.has(path(mine.id, 'reveal.json'))).toBe(false);
    // The next round shows it, and the device with the key gets its code.
    mine = await step(store, mine);
    expect(store.files.has(path(mine.id, 'reveal.json'))).toBe(true);
    expect((await revealOf([store], theirs!))?.code).toBe(mine.code);
  });
});

describe('entered keys wait a week', () => {
  it('an older one is dropped', async () => {
    const { addPendingListKey, pendingListKeys } = await import('../sync/keystore');
    await addPendingListKey((await generateKey()).key);
    expect((await pendingListKeys()).length).toBeGreaterThan(0);
    expect(await pendingListKeys(Date.now() + 8 * 24 * 60 * 60 * 1000)).toEqual([]);
    expect(await pendingListKeys()).toEqual([]);
  });
});

describe('joining a private list with a Tab-Bat before 0.48.12', () => {
  it('a request without `seal` is refused at "Check", and nothing goes out for it', async () => {
    await holderKey();
    const store = new MemoryStore();
    const mine = await requestJoin([store], LIST, self);
    const request = JSON.parse(store.files.get(path(mine.id, 'request.json'))!);
    delete request.seal;
    store.files.set(path(mine.id, 'request.json'), JSON.stringify(request));
    const [theirs] = (await findRequests([store], [LIST])).found;
    expect(theirs!.seal).toBeUndefined();
    await expect(offerJoin([store], theirs!, 'Alt')).rejects.toThrow(JOIN_OLDER);
    expect(store.files.has(path(mine.id, 'offer.json'))).toBe(false);
    await expect(
      approveJoin([store], { ...theirs!, revealPub: 'x', code: '000 000' }),
    ).rejects.toThrow();
    expect(store.files.has(path(mine.id, 'answer.json'))).toBe(false);
  });

  it('an answer without `v`: the join stops and says so, the key is not kept', async () => {
    await holderKey();
    const store = new MemoryStore();
    let mine = await requestJoin([store], LIST, self);
    const [theirs] = (await findRequests([store], [LIST])).found;
    await offerJoin([store], theirs!, 'Alt');
    mine = await step(store, mine);
    const shown = await revealOf([store], theirs!);
    await approveJoin([store], { ...theirs!, ...shown });
    const answer = JSON.parse(store.files.get(path(mine.id, 'answer.json'))!);
    delete answer.v;
    store.files.set(path(mine.id, 'answer.json'), JSON.stringify(answer));
    let kept = false;
    const fits = () => {
      kept = true;
      return Promise.resolve(true);
    };
    const next = await followJoin([store], confirmListJoin(mine), { remember, fits });
    expect(next).toMatchObject({ failed: JOIN_OLDER });
    expect(kept).toBe(false);
    // Stays stopped, without reading again, until it is cancelled.
    expect(await followJoin([store], next as OutgoingJoin, { remember, fits })).toBe(next);
  });
});
