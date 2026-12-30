/**
 * Joining a storage location with a comparison code (see `join.ts`): the new device asks in
 * `<folder>/_join/<id>/`, a device with the storage key answers, both show the same code,
 * and after a click on both the key reaches the new device, encrypted for it alone, and is
 * kept there.
 *
 * Unlike the list join, both sides live only while the settings page is open: the keys of
 * a join are held in the join's state here, not saved. The steps on the files are those of
 * the list join (`join-steps.ts`).
 */
import { JOIN_MAX_AGE_MS } from '../limits';
import { t } from '../i18n';
import { parseKeyCheck } from './connect';
import { fromBase64, importRaw, keyMatches } from './format';
import { compareCode, JOIN_FOLDER, newJoinKeys, type JoinRequest } from './join';
import {
  answersIn,
  firstOffer,
  newRequest,
  putAnswer,
  putOffer,
  putRequest,
  putReveal,
  readRequest,
  requireCurrent,
  revealIn,
} from './join-steps';
import type { SyncStore } from './store';
import { UNKNOWN, unknownOnError } from '../unknown';

const joinFolder = (folder: string) => `${folder}/${JOIN_FOLDER}`;
/** What the code is about: this storage location's folder, this request. */
const codeContext = (path: string) => `tab-bat-storage-join:${path}`;

// --- The new device ------------------------------------------------------------------

/** This device asking to join a storage location, while the page is open. */
export interface OutgoingStorageJoin {
  path: string;
  createdAt: number;
  keys: CryptoKeyPair;
  ownPub: string;
  /** The offering device's key and name as first seen: a later offer changes nothing. */
  offer?: { pub: string; name: string };
  /** The code to compare, once a device with the key offered. */
  code?: string;
  /**
   * The user confirmed here that the other device shows the same code. Only then is an
   * answer opened and its key kept: the code protects both sides only if both confirm.
   */
  confirmed?: true;
}

/**
 * The user confirmed on this device that both show the same code. Without a code there is
 * nothing to confirm yet, and the join stays as it is.
 */
export function confirmStorageJoin(join: OutgoingStorageJoin): OutgoingStorageJoin {
  return join.code ? { ...join, confirmed: true } : join;
}

/** The new device: puts its request (with the hash of its key) into the storage location. */
export async function requestStorageJoin(
  store: SyncStore,
  folder: string,
  self: { name: string; browser: string },
  now = Date.now(),
): Promise<OutgoingStorageJoin> {
  const { keys, ownPub, request } = await newRequest(self, now);
  const path = `${joinFolder(folder)}/${request.id}`;
  await putRequest([store], path, request);
  return { path, createdAt: request.createdAt, keys, ownPub };
}

export type StorageJoinStep =
  | { state: 'waiting'; join: OutgoingStorageJoin }
  | { state: 'expired' }
  | { state: 'done'; encryption: 'key' | 'passphrase'; from: string };

/**
 * The new device, each round: once there is an offer, it pins it, shows its own key
 * (reveal) and the code; once the user confirmed the code here (`confirmStorageJoin`) and
 * there is an answer made for its key, it checks the key
 * against the storage location's key check (`checkText`, as read when connecting), has it
 * kept by `save`, and clears the join away. An answer with a key that does not fit throws:
 * it came from the device the code was compared with, so waiting on is no use.
 */
export async function followStorageJoin(
  store: SyncStore,
  join: OutgoingStorageJoin,
  checkText: string,
  save: (key: CryptoKey) => Promise<void>,
  now = Date.now(),
): Promise<StorageJoinStep> {
  if (now - join.createdAt > JOIN_MAX_AGE_MS) return { state: 'expired' };
  let { offer } = join;
  if (!offer) {
    const seen = await firstOffer([store], join.path);
    if (!seen) return { state: 'waiting', join };
    offer = { pub: seen.pub, name: seen.name };
    await putReveal([store], join.path, join.ownPub);
  }
  const code = await compareCode(join.ownPub, offer.pub, codeContext(join.path));
  const next: OutgoingStorageJoin = { ...join, offer, code };
  // Not confirmed here yet: an answer may be there, but it is not even opened. Whoever can
  // write to the storage location could have made the offer and the answer.
  if (!join.confirmed) return { state: 'waiting', join: next };
  for await (const secret of answersIn(
    [store],
    join.path,
    join.keys,
    offer.pub,
    codeContext(join.path),
  )) {
    // ignore: not a key: refused right below as the wrong key.
    const key = await importRaw(fromBase64(secret.key)).catch(() => undefined);
    const check = parseKeyCheck(checkText);
    if (!key || !check || !(await keyMatches(key, check))) throw new Error(t.options.syncWrongKey);
    await save(key);
    // ignore: the key is here; a request left there runs out and is cleared away.
    await store.delete(join.path).catch(() => undefined);
    return { state: 'done', encryption: secret.encryption, from: offer.name };
  }
  return { state: 'waiting', join: next };
}

/** Takes this device's request away (cancelled or past its time). */
export async function cancelStorageJoin(store: SyncStore, join: OutgoingStorageJoin) {
  // ignore: a request left there runs out and is cleared away by the device with the key.
  await store.delete(join.path).catch(() => undefined);
}

// --- A device with the key -------------------------------------------------------------

/** Another device asking to join, as this one first saw it. */
export interface IncomingStorageJoin {
  store: SyncStore;
  path: string;
  /** The request as first seen; the key goes out only for a key that fits its hash. */
  request: JoinRequest;
  /** "Check" was clicked: this device's keys, its offer is out. */
  keys?: CryptoKeyPair;
  /** The new device's key, matching the request's hash, and the code made from it. */
  revealPub?: string;
  code?: string;
}

/**
 * The open requests in the storage locations. One already known is kept as it was first
 * seen (the same object; its reveal is read while it has no code yet), so that a request
 * swapped later changes nothing; new ones are read.
 */
export async function findStorageJoins(
  stores: SyncStore[],
  folder: string,
  known: readonly IncomingStorageJoin[],
  now = Date.now(),
): Promise<IncomingStorageJoin[]> {
  const found = new Map<string, IncomingStorageJoin>();
  /** Locations not read now: what is known of their requests stays as it is. */
  const unread = new Set<SyncStore>();
  for (const store of stores) {
    const entries = await unknownOnError(store.list(joinFolder(folder)));
    if (entries === UNKNOWN) {
      unread.add(store);
      continue;
    }
    for (const entry of entries) {
      const path = `${joinFolder(folder)}/${entry.name}`;
      if (!entry.folder || found.has(path)) continue;
      const seen = known.find((join) => join.path === path);
      if (seen) {
        if (seen.keys && !seen.code) await readStorageReveal(seen);
        found.set(path, seen);
        continue;
      }
      // Past its time ones are cleared away by the sync round.
      const request = await readRequest(store, path, now);
      if (request === UNKNOWN) continue;
      if (request && request !== 'expired') found.set(path, { store, path, request });
    }
  }
  for (const join of known) {
    if (unread.has(join.store) && !found.has(join.path)) found.set(join.path, join);
  }
  return [...found.values()];
}

/**
 * "Check": this device puts its public key next to the request (the code follows with the
 * reveal). Notes its keys on `join`. Throws `gone` if the request is no longer there, and
 * `join-older` for a request of a Tab-Bat older than 0.48.12.
 */
export async function offerStorageJoin(
  join: IncomingStorageJoin,
  name: string,
  now = Date.now(),
): Promise<void> {
  requireCurrent(join.request);
  const keys = await newJoinKeys();
  await putOffer([join.store], join.path, keys, name, now);
  join.keys = keys;
  await readStorageReveal(join);
}

/**
 * The new device's key, if it showed one that fits the request's hash as first seen, and the
 * code made from it; noted on `join`. Once there is a code it is not read again.
 */
export async function readStorageReveal(join: IncomingStorageJoin): Promise<void> {
  if (!join.keys || join.code) return;
  const shown = await revealIn(
    [join.store],
    join.path,
    join.request.commit,
    join.keys,
    codeContext(join.path),
  );
  if (!shown) return;
  join.revealPub = shown.revealPub;
  join.code = shown.code;
}

/**
 * After comparing the code: the storage key goes out, sealed for the key the code was made
 * from. `not-ready` without a code (nothing was compared yet) or without the key and its
 * check here; `gone` if the request is no longer there.
 */
export async function approveStorageJoin(
  join: IncomingStorageJoin,
  secret: { key: string; keyCheck: string; encryption: 'key' | 'passphrase' } | undefined,
): Promise<'sent' | 'not-ready' | 'gone'> {
  if (!secret || !join.keys || !join.revealPub || !join.code) return 'not-ready';
  requireCurrent(join.request);
  const context = codeContext(join.path);
  const put = await putAnswer([join.store], join.path, join.keys, join.revealPub, secret, context);
  return put ? 'sent' : 'gone';
}

/** Rejects a request: its folder goes. */
export async function rejectStorageJoin(join: IncomingStorageJoin): Promise<void> {
  await join.store.delete(join.path);
}
