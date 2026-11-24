/**
 * The steps both kinds of join share (joining a storage location, `storage-join.ts`, and
 * joining a private list, `background/list-join.ts`): the files of one join in one folder
 * (`path`) of one or more storage locations, as described in `join.ts`. Who keeps the keys
 * and what a received secret opens differ between the two; the files and the rules do not.
 *
 * Each side computes only with what it noted itself: the new device pins the first offer
 * it saw, the device with the key the request as it first saw it (its `commit`).
 */
import { parseAs } from '../guards';
import {
  commitTo,
  compareCode,
  isJoinOffer,
  isJoinRequest,
  isJoinReveal,
  joinExpired,
  newJoinKeys,
  publicKeyText,
  revealMatches,
  sealSecret,
  secretOf,
  type JoinOffer,
  type JoinRequest,
  type JoinReveal,
  type JoinSecret,
} from './join';
import type { SyncStore } from './store';

/** A file's text; undefined if there is none or the storage location cannot be read now. */
const read = (store: SyncStore, file: string) => store.get(file).catch(() => undefined);

/** A file of the join, if it has its shape. */
function parse<T>(text: string | undefined, guard: (value: unknown) => value is T): T | undefined {
  return text ? parseAs(text, guard) : undefined;
}

// --- The new device ------------------------------------------------------------------

/** The new device's keys and its request, bound to the hash of its public key. */
export async function newRequest(
  self: { name: string; browser: string },
  now: number,
): Promise<{ keys: CryptoKeyPair; ownPub: string; request: JoinRequest }> {
  const keys = await newJoinKeys();
  const ownPub = await publicKeyText(keys);
  const request: JoinRequest = {
    id: crypto.randomUUID(),
    commit: await commitTo(ownPub),
    name: self.name,
    browser: self.browser,
    createdAt: now,
  };
  return { keys, ownPub, request };
}

/** Puts the request into every storage location; a failing one throws. */
export async function putRequest(
  stores: SyncStore[],
  path: string,
  request: JoinRequest,
): Promise<void> {
  for (const store of stores) {
    await store.makeFolders(path);
    await store.put(`${path}/request.json`, JSON.stringify(request));
  }
}

/**
 * The first offer found, in the order of the storage locations; undefined while there is
 * none. The caller pins it: a later one in its place must change nothing.
 */
export async function firstOffer(
  stores: SyncStore[],
  path: string,
): Promise<JoinOffer | undefined> {
  for (const store of stores) {
    const offer = parse(await read(store, `${path}/offer.json`), isJoinOffer);
    if (offer) return offer;
  }
  return undefined;
}

/**
 * Shows the new device's public key, once the offer is pinned. Throws only if no storage
 * location took it (with the first error).
 */
export async function putReveal(stores: SyncStore[], path: string, ownPub: string): Promise<void> {
  const reveal: JoinReveal = { pub: ownPub };
  const errors: unknown[] = [];
  for (const store of stores) {
    await store.put(`${path}/reveal.json`, JSON.stringify(reveal)).catch((error: unknown) => {
      errors.push(error);
    });
  }
  if (errors.length > 0 && errors.length === stores.length) throw errors[0];
}

/**
 * The secrets in the answers made for these keys and the pinned offer, in the order of the
 * storage locations. A damaged answer, one made for other keys or one that cannot be read
 * now is skipped: the join goes on waiting for the right one until its time is up.
 */
export async function* answersIn(
  stores: SyncStore[],
  path: string,
  keys: CryptoKeyPair,
  offerPub: string,
): AsyncGenerator<JoinSecret> {
  for (const store of stores) {
    const secret = await secretOf(await read(store, `${path}/answer.json`), keys, offerPub);
    if (secret) yield secret;
  }
}

// --- The device with the key ---------------------------------------------------------

/**
 * A request as a device with the key finds it: with the hash, in time and not answered yet.
 * `expired` for one past its time (the caller clears it away); undefined for one that is
 * damaged, from an older version (without the hash), answered or missing.
 */
export async function readRequest(
  store: SyncStore,
  path: string,
  now: number,
): Promise<JoinRequest | 'expired' | undefined> {
  const request = parse(await read(store, `${path}/request.json`), isJoinRequest);
  if (typeof request?.commit !== 'string' || typeof request.createdAt !== 'number') {
    return undefined;
  }
  if (joinExpired(request, now)) return 'expired';
  if (await store.stat(`${path}/answer.json`).catch(() => undefined)) return undefined;
  return request;
}

/**
 * Puts this device's public key next to the request, wherever the request still is; the
 * code follows with the reveal. Throws `gone` if it is nowhere any more.
 */
export async function putOffer(
  stores: SyncStore[],
  path: string,
  keys: CryptoKeyPair,
  name: string,
  now: number,
): Promise<void> {
  const offer: JoinOffer = { pub: await publicKeyText(keys), name, createdAt: now };
  let put = false;
  for (const store of stores) {
    if (!(await read(store, `${path}/request.json`))) continue;
    await store.put(`${path}/offer.json`, JSON.stringify(offer));
    put = true;
  }
  if (!put) throw new Error('gone');
}

/**
 * After the offer: the new device's public key, if it showed one that fits the request's
 * hash as first seen (`commit`), and the code made from it with this device's own key.
 * Undefined until then; a key that does not fit the hash gives no code at all.
 */
export async function revealIn(
  stores: SyncStore[],
  path: string,
  commit: string,
  keys: CryptoKeyPair,
  context: string,
): Promise<{ revealPub: string; code: string } | undefined> {
  for (const store of stores) {
    const reveal = parse(await read(store, `${path}/reveal.json`), isJoinReveal);
    if (!reveal || !(await revealMatches(commit, reveal.pub))) continue;
    const code = await compareCode(reveal.pub, await publicKeyText(keys), context);
    return { revealPub: reveal.pub, code };
  }
  return undefined;
}

/**
 * After comparing the code: the secret goes out, sealed for the key the code was made from
 * (nothing is read again now), wherever the request still is. Gives whether it went out.
 */
export async function putAnswer(
  stores: SyncStore[],
  path: string,
  keys: CryptoKeyPair,
  revealPub: string,
  secret: JoinSecret,
): Promise<boolean> {
  const answer = await sealSecret(keys, revealPub, secret);
  let put = false;
  for (const store of stores) {
    if (!(await read(store, `${path}/request.json`))) continue;
    await store.put(`${path}/answer.json`, JSON.stringify(answer));
    put = true;
  }
  return put;
}
