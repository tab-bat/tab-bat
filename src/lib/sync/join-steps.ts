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
import { UNKNOWN, unknownOnError, type Unknown } from '../unknown';
import {
  commitTo,
  compareCode,
  isJoinOffer,
  isJoinRequest,
  isJoinReveal,
  JOIN_OLDER,
  JOIN_SEAL,
  joinExpired,
  joinName,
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

/** A file's text; undefined if there is none, `UNKNOWN` if the location cannot be read now. */
const read = (store: SyncStore, file: string) => unknownOnError(store.get(file));

/** A file of the join, if it has its shape; one not read now is not there yet either. */
function parse<T>(
  text: string | undefined | Unknown,
  guard: (value: unknown) => value is T,
): T | undefined {
  return text && text !== UNKNOWN ? parseAs(text, guard) : undefined;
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
    name: joinName(self.name),
    browser: joinName(self.browser),
    createdAt: now,
    seal: JOIN_SEAL,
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
 * The secrets in the answers made for these keys, the pinned offer and this join (`context`,
 * the text its code is made from), in the order of the storage locations. A damaged answer, one made for other keys or one that cannot be read
 * now is skipped: the join goes on waiting for the right one until its time is up.
 */
export async function* answersIn(
  stores: SyncStore[],
  path: string,
  keys: CryptoKeyPair,
  offerPub: string,
  context: string,
): AsyncGenerator<JoinSecret> {
  for (const store of stores) {
    // One not read now is waited for like one not there yet.
    const text = await read(store, `${path}/answer.json`);
    const secret = text === UNKNOWN ? undefined : await secretOf(text, keys, offerPub, context);
    if (secret) yield secret;
  }
}

// --- The device with the key ---------------------------------------------------------

/**
 * A request from a Tab-Bat older than 0.48.12 (without `seal`) is refused before anything
 * goes out for it: it could not open the answer (decision 0072).
 */
export function requireCurrent(request: Pick<JoinRequest, 'seal'>): void {
  if (request.seal !== JOIN_SEAL) throw new Error(JOIN_OLDER);
}

/**
 * A request as a device with the key finds it: with the hash, in time and not answered yet.
 * `expired` for one past its time (the caller clears it away); undefined for one that is
 * damaged, from an older version (without the hash), answered or missing.
 */
export async function readRequest(
  store: SyncStore,
  path: string,
  now: number,
): Promise<JoinRequest | 'expired' | Unknown | undefined> {
  const text = await read(store, `${path}/request.json`);
  // Not read now: neither there nor gone; the caller keeps what it knows of it.
  if (text === UNKNOWN) return UNKNOWN;
  const request = parse(text, isJoinRequest);
  // The folder is named by the request's id: one that names another join is not this one's.
  if (!request || request.id !== path.slice(path.lastIndexOf('/') + 1)) return undefined;
  if (joinExpired(request, now)) return 'expired';
  // ignore: unknown whether it was answered: the request is shown; answering again is harmless.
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
  const offer: JoinOffer = { pub: await publicKeyText(keys), name: joinName(name), createdAt: now };
  const { put, failure } = await whereRequestIs(stores, path, (store) =>
    store.put(`${path}/offer.json`, JSON.stringify(offer)),
  );
  // Not readable now is not gone: the error, so that the user tries again.
  if (!put && failure) throw failure.error;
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
 * `context`: what the code was made from, the answer is bound to it.
 */
export async function putAnswer(
  stores: SyncStore[],
  path: string,
  keys: CryptoKeyPair,
  revealPub: string,
  secret: JoinSecret,
  context: string,
): Promise<boolean> {
  const answer = await sealSecret(keys, revealPub, secret, context);
  const { put, failure } = await whereRequestIs(stores, path, (store) =>
    store.put(`${path}/answer.json`, JSON.stringify(answer)),
  );
  // Not readable now is not gone: the error, and the caller keeps the request and its keys.
  if (!put && failure) throw failure.error;
  return put;
}

/**
 * Writes into each location where the request still is. One that cannot be read now is
 * passed over (the others go on); the first such error is given back.
 */
async function whereRequestIs(
  stores: SyncStore[],
  path: string,
  write: (store: SyncStore) => Promise<void>,
): Promise<{ put: boolean; failure?: { error: unknown } }> {
  let put = false;
  let failure: { error: unknown } | undefined;
  for (const store of stores) {
    let request: string | undefined;
    try {
      request = await store.get(`${path}/request.json`);
    } catch (error) {
      failure ??= { error };
      continue;
    }
    if (!request) continue;
    await write(store);
    put = true;
  }
  return { put, ...(failure ? { failure } : {}) };
}
