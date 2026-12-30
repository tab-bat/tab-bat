import { JOIN_MAX_AGE_MS, MAX_JOIN_NAME_LENGTH } from '../limits';
import { describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../lists/event-log';
import { t } from '../i18n';
import { exportRaw, generateKey, makeKeyCheck, toBase64 } from './format';
import {
  commitTo,
  JOIN_OLDER,
  JOIN_SEAL,
  newJoinKeys,
  openSecret,
  publicKeyText,
  sealSecret,
} from './join';
import { explainError } from '../errors';
import {
  approveStorageJoin,
  confirmStorageJoin,
  findStorageJoins,
  followStorageJoin,
  offerStorageJoin,
  rejectStorageJoin,
  requestStorageJoin,
  type IncomingStorageJoin,
  type OutgoingStorageJoin,
} from './storage-join';

const FOLDER = 'Tab-Bat';
const self = { name: 'New', browser: 'Firefox' };

/** The storage key of the device that has it, with the check written next to it. */
async function storageKey() {
  const { key } = await generateKey();
  const checkText = JSON.stringify(await makeKeyCheck(key, 'code'));
  const secret = {
    key: toBase64((await exportRaw(key))!),
    keyCheck: checkText,
    encryption: 'key' as const,
  };
  return { key, checkText, secret };
}

/** One round of the new device; fails the test unless it is still waiting. */
async function step(
  store: MemoryStore,
  join: OutgoingStorageJoin,
  checkText: string,
): Promise<OutgoingStorageJoin> {
  const next = await followStorageJoin(store, join, checkText, () => Promise.resolve());
  if (next.state !== 'waiting') throw new Error(next.state);
  return next.join;
}

/** The only request the device with the key sees. */
async function onlyRequest(store: MemoryStore, known: IncomingStorageJoin[] = []) {
  const found = await findStorageJoins([store], FOLDER, known);
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** Someone who can write to the storage location: their own keys. */
async function intruder() {
  const keys = await newJoinKeys();
  const pub = await publicKeyText(keys);
  return { keys, pub, commit: await commitTo(pub) };
}

const file = (join: { path: string }, name: string) => `${join.path}/${name}`;
/** What a join's code and answer are bound to. */
const context = (join: { path: string }) => `tab-bat-storage-join:${join.path}`;

/** Replaces the hash in a request file (as someone who can write there could). */
function swapRequest(store: MemoryStore, join: { path: string }, commit: string) {
  const request = JSON.parse(store.files.get(file(join, 'request.json'))!);
  store.files.set(file(join, 'request.json'), JSON.stringify({ ...request, commit }));
}

describe('joining a storage location', () => {
  it('both show the same code, and the new device gets the key', async () => {
    const { key, checkText, secret } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    expect(mine.path).toMatch(/^Tab-Bat\/_join\/[0-9a-f-]{36}$/);
    const theirs = await onlyRequest(store);
    expect(theirs.request.name).toBe('New');
    await offerStorageJoin(theirs, 'Old');
    // No reveal yet: no code over there.
    expect(theirs.code).toBeUndefined();
    mine = await step(store, mine, checkText);
    expect(mine.offer?.name).toBe('Old');
    expect(mine.code).toMatch(/^\d{3} \d{3}$/);
    await findStorageJoins([store], FOLDER, [theirs]);
    expect(theirs.code).toBe(mine.code);
    expect(await approveStorageJoin(theirs, secret)).toBe('sent');
    // Bound to this join: the request said its device reads such answers.
    expect(JSON.parse(store.files.get(file(mine, 'answer.json'))!).v).toBe(JOIN_SEAL);
    const saved: CryptoKey[] = [];
    const done = await followStorageJoin(store, confirmStorageJoin(mine), checkText, (got) => {
      saved.push(got);
      return Promise.resolve();
    });
    expect(done).toEqual({ state: 'done', encryption: 'key', from: 'Old' });
    expect(await exportRaw(saved[0]!)).toEqual(await exportRaw(key));
    // The join's folder is cleared away.
    expect([...store.files.keys()].filter((name) => name.startsWith(mine.path))).toEqual([]);
  });

  // Was a bug: the key was taken, but the device was not connected and an error showed.
  it('the request cannot be taken away afterwards: joined all the same', async () => {
    const { checkText, secret } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    await findStorageJoins([store], FOLDER, [theirs]);
    expect(await approveStorageJoin(theirs, secret)).toBe('sent');
    store.delete = () => Promise.reject(new Error('offline'));
    const save = vi.fn(() => Promise.resolve());
    const done = await followStorageJoin(store, confirmStorageJoin(mine), checkText, save);
    expect(done).toMatchObject({ state: 'done' });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('the first offer is pinned: a later one changes neither code nor trusted key', async () => {
    const { checkText, secret } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    const code = mine.code;
    const other = await intruder();
    store.files.set(
      file(mine, 'offer.json'),
      JSON.stringify({ pub: other.pub, name: 'X', createdAt: Date.now() }),
    );
    mine = await step(store, mine, checkText);
    expect(mine.code).toBe(code);
    expect(mine.offer?.name).toBe('Old');
    // An answer sealed by the later offer's keys is not taken.
    store.files.set(
      file(mine, 'answer.json'),
      JSON.stringify(await sealSecret(other.keys, mine.ownPub, secret, context(mine))),
    );
    const next = await followStorageJoin(store, confirmStorageJoin(mine), checkText, () => {
      throw new Error('must not save');
    });
    expect(next.state).toBe('waiting');
  });

  it('request and reveal swapped after "Check": no code, nothing goes out', async () => {
    const { checkText, secret } = await storageKey();
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    let theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    // Before the new device shows its key, someone puts in their own hash and key.
    const other = await intruder();
    swapRequest(store, mine, other.commit);
    store.files.set(file(mine, 'reveal.json'), JSON.stringify({ pub: other.pub }));
    theirs = await onlyRequest(store, [theirs]);
    // The request as first seen counts: the swapped key does not fit its hash.
    expect(theirs.code).toBeUndefined();
    expect(await approveStorageJoin(theirs, secret)).toBe('not-ready');
    expect(store.files.has(file(mine, 'answer.json'))).toBe(false);
    // The new device's own reveal (after the offer) gives the code as before.
    const shown = await step(store, mine, checkText);
    theirs = await onlyRequest(store, [theirs]);
    expect(theirs.code).toBe(shown.code);
  });

  it('request and reveal swapped after comparing: the intruder cannot open the answer', async () => {
    const { checkText, secret } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    let theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    theirs = await onlyRequest(store, [theirs]);
    expect(theirs.code).toBe(mine.code);
    const other = await intruder();
    swapRequest(store, mine, other.commit);
    store.files.set(file(mine, 'reveal.json'), JSON.stringify({ pub: other.pub }));
    theirs = await onlyRequest(store, [theirs]);
    expect(theirs.code).toBe(mine.code);
    expect(await approveStorageJoin(theirs, secret)).toBe('sent');
    const answer = JSON.parse(store.files.get(file(mine, 'answer.json'))!);
    await expect(
      openSecret(other.keys, theirs.revealPub!, answer, context(mine)),
    ).rejects.toThrow();
    const offerPub = JSON.parse(store.files.get(file(mine, 'offer.json'))!).pub;
    await expect(openSecret(other.keys, offerPub, answer, context(mine))).rejects.toThrow();
    // The new device still gets it.
    const done = await followStorageJoin(store, confirmStorageJoin(mine), checkText, () =>
      Promise.resolve(),
    );
    expect(done.state).toBe('done');
  });

  it('a request swapped before it was seen: the codes differ', async () => {
    const { checkText } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const other = await intruder();
    swapRequest(store, mine, other.commit);
    let theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    // The new device's own key does not fit the swapped hash: no code over there.
    theirs = await onlyRequest(store, [theirs]);
    expect(theirs.code).toBeUndefined();
    // The intruder shows its key instead: then the two codes differ.
    store.files.set(file(mine, 'reveal.json'), JSON.stringify({ pub: other.pub }));
    theirs = await onlyRequest(store, [theirs]);
    expect(theirs.code).toBeDefined();
    expect(theirs.code).not.toBe(mine.code);
  });

  it('a reveal that does not fit or is damaged gives no code', async () => {
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    store.files.set(file(mine, 'reveal.json'), JSON.stringify({ pub: (await intruder()).pub }));
    await offerStorageJoin(theirs, 'Old');
    expect(theirs.code).toBeUndefined();
    store.files.set(file(mine, 'reveal.json'), '{"pub":');
    await findStorageJoins([store], FOLDER, [theirs]);
    expect(theirs.code).toBeUndefined();
  });

  it('a reveal that is no public key gives no code, and the other requests still show', async () => {
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    const second = await requestStorageJoin(store, FOLDER, { name: 'Other', browser: 'Chrome' });
    // Whoever can write to the place needs no key for this; it must not stop the list of
    // requests from being read (text that is not base64 made the decoding throw).
    for (const pub of ['%%%', '', 'x'.repeat(88), `${'A'.repeat(87)}=`, 5, null]) {
      store.files.set(file(mine, 'reveal.json'), JSON.stringify({ pub }));
      const found = await findStorageJoins([store], FOLDER, [theirs]);
      expect(found.map((join) => join.path).sort(), String(pub)).toEqual(
        [mine.path, second.path].sort(),
      );
      expect(theirs.code, String(pub)).toBeUndefined();
    }
  });

  it('a request that names another join than its folder, or is not of its form, is not shown', async () => {
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, {
      name: 'N'.repeat(5_000),
      browser: 'B'.repeat(5_000),
    });
    // A name longer than a request takes is cut when it is written, not refused when read.
    const shown = await onlyRequest(store);
    expect(shown.request.name).toHaveLength(MAX_JOIN_NAME_LENGTH);
    expect(shown.request.browser).toHaveLength(MAX_JOIN_NAME_LENGTH);
    const request = file(mine, 'request.json');
    const good = JSON.parse(store.files.get(request)!) as Record<string, unknown>;
    for (const change of [
      { id: 'another' },
      { name: 'x'.repeat(10 * 1024 * 1024) },
      { browser: 'x'.repeat(MAX_JOIN_NAME_LENGTH + 1) },
      { commit: 'not a hash' },
      { commit: 'A'.repeat(64) },
      { seal: 'x' },
      { createdAt: '5' },
    ]) {
      store.files.set(request, JSON.stringify({ ...good, ...change }));
      expect(await findStorageJoins([store], FOLDER, []), Object.keys(change)[0]).toEqual([]);
    }
    store.files.set(request, JSON.stringify(good));
    await onlyRequest(store);
  });

  it('approving goes only after a code', async () => {
    const { secret } = await storageKey();
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    expect(await approveStorageJoin(theirs, secret)).toBe('not-ready');
    await offerStorageJoin(theirs, 'Old');
    expect(await approveStorageJoin(theirs, secret)).toBe('not-ready');
    expect(store.files.has(file(mine, 'answer.json'))).toBe(false);
  });

  it('without the key here nothing goes out', async () => {
    const { checkText } = await storageKey();
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    await step(store, mine, checkText);
    await findStorageJoins([store], FOLDER, [theirs]);
    expect(theirs.code).toBeDefined();
    expect(await approveStorageJoin(theirs, undefined)).toBe('not-ready');
    expect(store.files.has(file(mine, 'answer.json'))).toBe(false);
  });

  it('a request taken away meanwhile: no offer, no answer', async () => {
    const { checkText, secret } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    const late = { ...theirs };
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    await findStorageJoins([store], FOLDER, [theirs]);
    await store.delete(mine.path);
    await expect(offerStorageJoin(late, 'Old')).rejects.toThrow('gone');
    expect(await approveStorageJoin(theirs, secret)).toBe('gone');
    expect(store.files.size).toBe(0);
  });

  it('a key that does not fit the storage location is refused', async () => {
    const { checkText } = await storageKey();
    const wrong = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    await findStorageJoins([store], FOLDER, [theirs]);
    await approveStorageJoin(theirs, wrong.secret);
    await expect(
      followStorageJoin(store, confirmStorageJoin(mine), checkText, () => {
        throw new Error('must not save');
      }),
    ).rejects.toThrow(t.options.syncWrongKey);
  });

  it('an answer that cannot be read now is waited for', async () => {
    const { checkText } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    const get = store.get.bind(store);
    store.get = (path: string) =>
      path.endsWith('answer.json') ? Promise.reject(new Error('offline')) : get(path);
    mine = await step(store, mine, checkText);
    expect(mine.code).toBeDefined();
  });

  it('a request past its time ends', async () => {
    const { checkText } = await storageKey();
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    const later = mine.createdAt + JOIN_MAX_AGE_MS + 1;
    expect(await followStorageJoin(store, mine, checkText, () => Promise.resolve(), later)).toEqual(
      { state: 'expired' },
    );
  });

  it('the new device keeps no key before the code was confirmed on it', async () => {
    // Someone who can write to the storage location answers with a key and key check of
    // their own; no device with the real key ever saw the request.
    const forged = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const other = await intruder();
    store.files.set(
      file(mine, 'offer.json'),
      JSON.stringify({ pub: other.pub, name: 'Old', createdAt: Date.now() }),
    );
    mine = await step(store, mine, forged.checkText);
    expect(mine.code).toMatch(/^\d{3} \d{3}$/);
    store.files.set(
      file(mine, 'answer.json'),
      JSON.stringify(await sealSecret(other.keys, mine.ownPub, forged.secret, context(mine))),
    );
    for (let round = 0; round < 3; round++) {
      mine = await step(store, mine, forged.checkText);
    }
    const next = await followStorageJoin(store, mine, forged.checkText, () => {
      throw new Error('must not save');
    });
    expect(next.state).toBe('waiting');
    // The join is still there: nothing was taken, nothing cleared away.
    expect(store.files.has(file(mine, 'answer.json'))).toBe(true);
  });

  it('confirming needs a code to compare', async () => {
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    expect(confirmStorageJoin(mine).confirmed).toBeUndefined();
  });
});

describe('requests seen by the device with the key', () => {
  it('past their time, answered or damaged ones are not shown', async () => {
    const store = new MemoryStore();
    const old = await requestStorageJoin(store, FOLDER, self, Date.now() - JOIN_MAX_AGE_MS - 1);
    const answered = await requestStorageJoin(store, FOLDER, self);
    store.files.set(file(answered, 'answer.json'), '{}');
    store.files.set(`${FOLDER}/_join/broken/request.json`, '{"commit":');
    const fine = await requestStorageJoin(store, FOLDER, self);
    const found = await findStorageJoins([store], FOLDER, []);
    expect(found.map((join) => join.path)).toEqual([fine.path]);
    expect(old.path).not.toBe(fine.path);
  });

  it('one known stays as first seen while its storage location cannot be read', async () => {
    const store = new MemoryStore();
    await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    // Offline for a moment: unknown, not gone.
    const offline = Object.assign(Object.create(store) as MemoryStore, {
      list: () => Promise.reject(new Error('offline')),
    });
    const found = await findStorageJoins([offline], FOLDER, [{ ...theirs, store: offline }]);
    expect(found.map((join) => join.path)).toEqual([theirs.path]);
    // Read again and it is not there: now it is gone.
    store.files.clear();
    expect(await findStorageJoins([store], FOLDER, [theirs])).toEqual([]);
  });

  it('one seen in two storage locations shows once', async () => {
    const first = new MemoryStore();
    const mine = await requestStorageJoin(first, FOLDER, self);
    const second = new MemoryStore();
    for (const [name, text] of first.files) second.files.set(name, text);
    const found = await findStorageJoins([first, second], FOLDER, []);
    expect(found.map((join) => join.path)).toEqual([mine.path]);
  });

  it('a rejected one is gone', async () => {
    const store = new MemoryStore();
    await requestStorageJoin(store, FOLDER, self);
    await rejectStorageJoin(await onlyRequest(store));
    expect(store.files.size).toBe(0);
  });
});

describe('joining with a Tab-Bat before 0.48.12', () => {
  it('a request without `seal`: "Check" says so, and nothing goes out for it', async () => {
    const { secret } = await storageKey();
    const store = new MemoryStore();
    const mine = await requestStorageJoin(store, FOLDER, self);
    // As an older version wrote it.
    const request = JSON.parse(store.files.get(file(mine, 'request.json'))!);
    delete request.seal;
    store.files.set(file(mine, 'request.json'), JSON.stringify(request));
    const theirs = await onlyRequest(store);
    await expect(offerStorageJoin(theirs, 'Old')).rejects.toThrow(JOIN_OLDER);
    expect(store.files.has(file(mine, 'offer.json'))).toBe(false);
    expect(explainError(new Error(JOIN_OLDER))).toBe(t.errors.joinOlder);
    // Nor an answer, even with keys and a code noted.
    const keys = await newJoinKeys();
    const forced = { ...theirs, keys, revealPub: mine.ownPub, code: '000 000' };
    await expect(approveStorageJoin(forced, secret)).rejects.toThrow(JOIN_OLDER);
    expect(store.files.has(file(mine, 'answer.json'))).toBe(false);
  });

  it('an answer without `v`: the new device says so instead of waiting', async () => {
    const { checkText, secret } = await storageKey();
    const store = new MemoryStore();
    let mine = await requestStorageJoin(store, FOLDER, self);
    const theirs = await onlyRequest(store);
    await offerStorageJoin(theirs, 'Old');
    mine = await step(store, mine, checkText);
    await findStorageJoins([store], FOLDER, [theirs]);
    expect(await approveStorageJoin(theirs, secret)).toBe('sent');
    // As an older version answers: no `v`.
    const answer = JSON.parse(store.files.get(file(mine, 'answer.json'))!);
    delete answer.v;
    store.files.set(file(mine, 'answer.json'), JSON.stringify(answer));
    const saved: CryptoKey[] = [];
    await expect(
      followStorageJoin(store, confirmStorageJoin(mine), checkText, (key) => {
        saved.push(key);
        return Promise.resolve();
      }),
    ).rejects.toThrow(JOIN_OLDER);
    expect(saved).toEqual([]);
  });
});
