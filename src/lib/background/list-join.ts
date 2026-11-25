/**
 * Joining a private list with an invitation, as joining a storage: the
 * invitation code only says which list is meant. The new device puts a request next to the
 * list, a device with the list's key answers, both show the same short code, and after a
 * click on both the key reaches the new device, encrypted for it alone, and is kept there.
 *
 *     lists/<list>/join/<id>/request.json   the new device: hash of its public key, name, browser
 *     lists/<list>/join/<id>/offer.json     the device with the key: its public key
 *     lists/<list>/join/<id>/reveal.json    the new device: its public key, after the offer
 *     lists/<list>/join/<id>/answer.json    the key, encrypted with what both keys share
 *
 * Each side computes only with what it noted itself (see `sync/join.ts`); the steps on the
 * files are those of the storage join (`sync/join-steps.ts`).
 */
import { JOIN_MAX_AGE_MS } from '../limits';
import { listFolder } from '../lists/event-log';
import { fromBase64, importRaw, toBase64, exportRaw } from '../sync/format';
import { compareCode, JOIN_OLDER, JOIN_SEAL, newJoinKeys, publicKeyText } from '../sync/join';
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
} from '../sync/join-steps';
import { keyStore, type KeyStore } from '../sync/keystore';
import { UNKNOWN, unknownOnError } from '../unknown';

/** The keys of this device; a test passes each device's own. */
const ownKeys = keyStore();
import type { SyncStore } from '../sync/store';
import { isListId, type ListId } from '../tree/types';

/** This device asking to join a list. */
export interface OutgoingJoin {
  id: string;
  listId: ListId;
  createdAt: number;
  /** The offering device's public key as first seen here, and its name. */
  offerPub?: string;
  from?: string;
  /** The code to compare, once a device with the key answered. */
  code?: string;
  /**
   * The user confirmed here that the other device shows the same code. Only then is an
   * answer opened and its key kept: the code protects both sides only if both confirm.
   */
  confirmed?: true;
  /**
   * The device with the key answered as a Tab-Bat older than 0.48.12 (`join-older`): the join
   * stops here and says so, until it is cancelled or runs out.
   */
  failed?: typeof JOIN_OLDER;
}

/**
 * The user confirmed on this device that both show the same code. Without a code there is
 * nothing to confirm yet, and the join stays as it is.
 */
export function confirmListJoin(join: OutgoingJoin): OutgoingJoin {
  return join.code ? { ...join, confirmed: true } : join;
}

/** Another device asking to join a private list of this one. */
export interface IncomingJoin {
  id: string;
  listId: ListId;
  name: string;
  browser: string;
  createdAt: number;
  /** The hash of the new device's key, as first seen here. */
  commit: string;
  /** "Check" was clicked: this device's offer is out, the code follows with the reveal. */
  offered?: boolean;
  /** The new device's public key, matching `commit`; the key goes out for it alone. */
  revealPub?: string;
  /** The code to compare. */
  code?: string;
  /** `JOIN_SEAL` from the request; without it, from a Tab-Bat older than 0.48.12 (refused). */
  seal?: number;
}

export const INVITE_PREFIX = 'TBL-';

/** The invitation code of a list: only which list it is. */
export const inviteCode = (listId: ListId) => `${INVITE_PREFIX}${listId}`;

/** The list an invitation code means; undefined if it is none. */
export function listOfInvite(code: string): ListId | undefined {
  const clean = code.trim();
  if (!clean.toUpperCase().startsWith(INVITE_PREFIX)) return undefined;
  const id = clean.slice(INVITE_PREFIX.length).toLowerCase();
  return /^[0-9a-f-]{36}$/.test(id) && isListId(id) ? id : undefined;
}

const joinFolder = (listId: ListId) => `${listFolder(listId)}/join`;
const joinPath = (listId: ListId, id: string) => `${joinFolder(listId)}/${id}`;
/** What the code is about: this list, this request. */
const codeContext = (listId: ListId, id: string) => `tab-bat-list-join:${listId}:${id}`;

/** The new device: puts its request into every place. */
export async function requestJoin(
  stores: SyncStore[],
  listId: ListId,
  self: { name: string; browser: string },
  vault: KeyStore = ownKeys,
): Promise<OutgoingJoin> {
  const { keys, request } = await newRequest(self, Date.now());
  const { id } = request;
  await vault.saveJoinKeys(id, keys);
  await putRequest(stores, joinPath(listId, id), request);
  return { id, listId, createdAt: request.createdAt };
}

/** What `followJoin` needs besides the join; a test passes each device's own key store. */
export interface FollowJoinOptions {
  /** Whether a received key opens the list; only then is it kept. */
  fits?: (key: CryptoKey) => Promise<boolean>;
  /**
   * Saves the join with the offer it noted, before this device shows its own key. Until it is
   * saved, a stop would make the next round take "the first offer seen" anew, now with this
   * device's key already in the storage location: the commitment would be worth nothing.
   */
  remember: (join: OutgoingJoin) => Promise<void>;
  vault?: KeyStore;
}

/**
 * The new device, each round: once there is an offer, it notes the offering key (and has it
 * saved by `remember`), shows its own key (reveal) and the code; once the user confirmed the
 * code here (`confirmListJoin`) and there is an answer, it opens it with the noted key and
 * keeps the list's key if it opens the list (`fits`). Gives the join as it stands, or `done`.
 */
export async function followJoin(
  stores: SyncStore[],
  join: OutgoingJoin,
  { fits = () => Promise.resolve(true), remember, vault = ownKeys }: FollowJoinOptions,
): Promise<OutgoingJoin | 'done' | 'expired'> {
  if (Date.now() - join.createdAt > JOIN_MAX_AGE_MS) {
    await dropJoin(stores, join.listId, join.id);
    return 'expired';
  }
  if (join.failed) return join;
  const keys = await vault.loadJoinKeys(join.id);
  if (!keys) return 'expired';
  const path = joinPath(join.listId, join.id);
  let { offerPub, from } = join;
  // The first offer seen counts; a later one in its place changes nothing.
  if (!offerPub) {
    const offer = await firstOffer(stores, path);
    if (!offer) return join;
    offerPub = offer.pub;
    from = offer.name;
  }
  const ownPub = await publicKeyText(keys);
  if (!join.offerPub) {
    // Noted for good first: if this throws, nothing was shown and the next round starts over.
    await remember({ ...join, offerPub, ...(from ? { from } : {}) });
  }
  // Shown again each round until the code is confirmed here: one that no location took
  // (or that a location lost) would otherwise leave the other device without a code.
  if (!join.confirmed) {
    // ignore: a location that does not take it now gets it again in the next round.
    await putReveal(stores, path, ownPub).catch(() => undefined);
  }
  const code = await compareCode(ownPub, offerPub, codeContext(join.listId, join.id));
  const now: OutgoingJoin = { ...join, offerPub, ...(from ? { from } : {}), code };
  // Not confirmed here yet: an answer may be there, but it is not even opened.
  if (!join.confirmed) return now;
  // One not made for this device's key is not from the device it compared with.
  let failed = false;
  const answers = answersIn(stores, path, keys, offerPub, codeContext(join.listId, join.id));
  for await (const secret of olderSaid(answers, () => (failed = true))) {
    let key: CryptoKey;
    try {
      key = await importRaw(fromBase64(secret.key));
    } catch {
      // ignore: not a key: not from the device it compared with either.
      continue;
    }
    if (!(await fits(key))) continue;
    await vault.saveListKey(join.listId, key);
    await dropJoin(stores, join.listId, join.id);
    return 'done';
  }
  return failed ? { ...now, failed: JOIN_OLDER } : now;
}

/** The answers, until one of a Tab-Bat older than 0.48.12: `older` is called, and they end. */
async function* olderSaid<T>(answers: AsyncGenerator<T>, older: () => void): AsyncGenerator<T> {
  try {
    yield* answers;
  } catch (error) {
    if (!(error instanceof Error) || error.message !== JOIN_OLDER) throw error;
    older();
  }
}

/** Takes a request away (done, cancelled, rejected) and forgets its keys. */
export async function dropJoin(
  stores: SyncStore[],
  listId: ListId,
  id: string,
  vault: KeyStore = ownKeys,
): Promise<void> {
  for (const store of stores) {
    // ignore: a request left there runs out and is cleared away by the device with the key.
    await store.delete(joinPath(listId, id)).catch(() => undefined);
  }
  // ignore: keys left over open nothing once the request is gone.
  await vault.clearJoinKeys(id).catch(() => undefined);
  // ignore: as above.
  await vault.clearJoinKeys(`offer:${id}`).catch(() => undefined);
}

/**
 * A device with the key: open requests for its private lists, and the lists whose requests
 * could not all be read now (`unread`): what is known of those is kept, not dropped.
 */
export async function findRequests(
  stores: SyncStore[],
  listIds: ListId[],
  vault: KeyStore = ownKeys,
): Promise<{ found: IncomingJoin[]; unread: Set<ListId> }> {
  const found = new Map<string, IncomingJoin>();
  const unread = new Set<ListId>();
  const now = Date.now();
  for (const listId of listIds) {
    for (const store of stores) {
      const entries = await unknownOnError(store.list(joinFolder(listId)));
      if (entries === UNKNOWN) {
        unread.add(listId);
        continue;
      }
      for (const entry of entries) {
        if (!entry.folder || found.has(entry.name)) continue;
        const path = joinPath(listId, entry.name);
        // Damaged ones, those of an older version (without the hash) and answered ones are
        // left alone.
        const request = await readRequest(store, path, now);
        if (request === UNKNOWN) {
          unread.add(listId);
          continue;
        }
        if (request === 'expired') {
          // ignore: one left there is found as expired again next round.
          await store.delete(path).catch(() => undefined);
          // An offer this device made for it goes too.
          // ignore: keys left over are of no use to anyone; cleared again next round.
          await vault.clearJoinKeys(`offer:${entry.name}`).catch(() => undefined);
          continue;
        }
        if (!request) continue;
        found.set(entry.name, {
          id: entry.name,
          listId,
          name: typeof request.name === 'string' ? request.name : '',
          browser: typeof request.browser === 'string' ? request.browser : '',
          createdAt: request.createdAt,
          commit: request.commit,
          ...(request.seal === JOIN_SEAL ? { seal: JOIN_SEAL } : {}),
        });
      }
    }
  }
  return { found: [...found.values()], unread };
}

/** A device with the key: puts its public key next to the request (the code follows). */
export async function offerJoin(
  stores: SyncStore[],
  join: IncomingJoin,
  name: string,
  vault: KeyStore = ownKeys,
): Promise<void> {
  requireCurrent(join);
  const keys = await newJoinKeys();
  await vault.saveJoinKeys(`offer:${join.id}`, keys);
  await putOffer(stores, joinPath(join.listId, join.id), keys, name, Date.now());
}

/**
 * A device with the key, after its offer: the new device's key, if it showed one that fits
 * the request as first seen, and the code made from it. Undefined until then.
 */
export async function revealOf(
  stores: SyncStore[],
  join: IncomingJoin,
  vault: KeyStore = ownKeys,
): Promise<{ revealPub: string; code: string } | undefined> {
  const keys = await vault.loadJoinKeys(`offer:${join.id}`);
  if (!keys) return undefined;
  return revealIn(
    stores,
    joinPath(join.listId, join.id),
    join.commit,
    keys,
    codeContext(join.listId, join.id),
  );
}

/**
 * A device with the key, after comparing the code: the key goes out, sealed for the key the
 * code was made from; nothing is read again now.
 */
export async function approveJoin(
  stores: SyncStore[],
  join: IncomingJoin,
  vault: KeyStore = ownKeys,
): Promise<void> {
  const keys = await vault.loadJoinKeys(`offer:${join.id}`);
  const key = await vault.loadListKey(join.listId);
  const raw = key ? await exportRaw(key) : undefined;
  if (!keys || !raw || !join.revealPub || !join.code) throw new Error('no-key');
  requireCurrent(join);
  const sent = await putAnswer(
    stores,
    joinPath(join.listId, join.id),
    keys,
    join.revealPub,
    { key: toBase64(raw), keyCheck: '', encryption: 'key' },
    codeContext(join.listId, join.id),
  );
  // Nowhere to put it: the request is gone. Its keys and the request stay until then.
  if (!sent) throw new Error('gone');
  // ignore: keys left over are cleared with the request's expiry.
  await vault.clearJoinKeys(`offer:${join.id}`).catch(() => undefined);
}
