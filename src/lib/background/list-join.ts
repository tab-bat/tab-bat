/**
 * Joining a private list with an invitation, as joining a storage: the
 * invitation code only says which list is meant. The new device puts a request next to the
 * list, a device with the list's key answers, both show the same short code, and after a
 * click there the key reaches the new device, encrypted for it alone.
 *
 *     lists/<list>/join/<id>/request.json   the new device: hash of its public key, name, browser
 *     lists/<list>/join/<id>/offer.json     the device with the key: its public key
 *     lists/<list>/join/<id>/reveal.json    the new device: its public key, after the offer
 *     lists/<list>/join/<id>/answer.json    the key, encrypted with what both keys share
 *
 * Each side computes only with what it noted itself (see `sync/join.ts`).
 */
import { listFolder } from '../lists/event-log';
import { fromBase64, importRaw, toBase64, exportRaw } from '../sync/format';
import { parseAs } from '../guards';
import {
  isJoinOffer,
  isJoinRequest,
  isJoinReveal,
  commitTo,
  compareCode,
  JOIN_MAX_AGE_MS,
  joinExpired,
  newJoinKeys,
  publicKeyText,
  revealMatches,
  sealSecret,
  secretOf,
  type JoinOffer,
  type JoinRequest,
  type JoinReveal,
} from '../sync/join';
import { keyStore, type KeyStore } from '../sync/keystore';

/** The keys of this device; a test passes each device's own. */
const ownKeys = keyStore();
import type { SyncStore } from '../sync/store';
import type { ListId } from '../tree/types';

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
}

export const INVITE_PREFIX = 'TBL-';

/** The invitation code of a list: only which list it is. */
export const inviteCode = (listId: ListId) => `${INVITE_PREFIX}${listId}`;

/** The list an invitation code means; undefined if it is none. */
export function listOfInvite(code: string): ListId | undefined {
  const clean = code.trim();
  if (!clean.toUpperCase().startsWith(INVITE_PREFIX)) return undefined;
  const id = clean.slice(INVITE_PREFIX.length).toLowerCase();
  return /^[0-9a-f-]{36}$/.test(id) ? id : undefined;
}

const joinFolder = (listId: ListId) => `${listFolder(listId)}/join`;
const joinPath = (listId: ListId, id: string) => `${joinFolder(listId)}/${id}`;
/** What the code is about: this list, this request. */
const codeContext = (listId: ListId, id: string) => `tab-bat-list-join:${listId}:${id}`;

/** A file of the join, if it has its shape. */
function parse<T>(text: string | undefined, guard: (value: unknown) => value is T): T | undefined {
  return text ? parseAs(text, guard) : undefined;
}

/** The new device: puts its request into every place. */
export async function requestJoin(
  stores: SyncStore[],
  listId: ListId,
  self: { name: string; browser: string },
  vault: KeyStore = ownKeys,
): Promise<OutgoingJoin> {
  const keys = await newJoinKeys();
  const id = crypto.randomUUID();
  const request: JoinRequest = {
    id,
    commit: await commitTo(await publicKeyText(keys)),
    name: self.name,
    browser: self.browser,
    createdAt: Date.now(),
  };
  await vault.saveJoinKeys(id, keys);
  for (const store of stores) {
    await store.makeFolders(joinPath(listId, id));
    await store.put(`${joinPath(listId, id)}/request.json`, JSON.stringify(request));
  }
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
 * saved by `remember`), shows its own key (reveal) and the code; once there is an answer, it
 * opens it with the noted key and keeps the list's key if it opens the list (`fits`). Gives
 * the join as it stands, or `done`.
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
  const keys = await vault.loadJoinKeys(join.id);
  if (!keys) return 'expired';
  const path = joinPath(join.listId, join.id);
  let { offerPub, from } = join;
  // The first offer seen counts; a later one in its place changes nothing.
  for (const store of stores) {
    if (offerPub) break;
    const offer = parse(await store.get(`${path}/offer.json`).catch(() => undefined), isJoinOffer);
    if (typeof offer?.pub !== 'string') continue;
    offerPub = offer.pub;
    from = offer.name;
  }
  if (!offerPub) return join;
  const ownPub = await publicKeyText(keys);
  if (!join.offerPub) {
    // Noted for good first: if this throws, nothing was shown and the next round starts over.
    await remember({ ...join, offerPub, ...(from ? { from } : {}) });
    const reveal: JoinReveal = { pub: ownPub };
    for (const store of stores) {
      await store.put(`${path}/reveal.json`, JSON.stringify(reveal)).catch(() => undefined);
    }
  }
  const code = await compareCode(ownPub, offerPub, codeContext(join.listId, join.id));
  const now: OutgoingJoin = { ...join, offerPub, ...(from ? { from } : {}), code };
  for (const store of stores) {
    // One not made for this device's key is not from the device it compared with.
    const secret = await secretOf(
      await store.get(`${path}/answer.json`).catch(() => undefined),
      keys,
      offerPub,
    );
    if (!secret) continue;
    let key: CryptoKey;
    try {
      key = await importRaw(fromBase64(secret.key));
    } catch {
      // Not a key: not from the device it compared with either.
      continue;
    }
    if (!(await fits(key))) continue;
    await vault.saveListKey(join.listId, key);
    await dropJoin(stores, join.listId, join.id);
    return 'done';
  }
  return now;
}

/** Takes a request away (done, cancelled, rejected) and forgets its keys. */
export async function dropJoin(
  stores: SyncStore[],
  listId: ListId,
  id: string,
  vault: KeyStore = ownKeys,
): Promise<void> {
  for (const store of stores) await store.delete(joinPath(listId, id)).catch(() => undefined);
  await vault.clearJoinKeys(id).catch(() => undefined);
  await vault.clearJoinKeys(`offer:${id}`).catch(() => undefined);
}

/** A device with the key: open requests for its private lists. */
export async function findRequests(
  stores: SyncStore[],
  listIds: ListId[],
  vault: KeyStore = ownKeys,
): Promise<IncomingJoin[]> {
  const found = new Map<string, IncomingJoin>();
  const now = Date.now();
  for (const listId of listIds) {
    for (const store of stores) {
      for (const entry of await store.list(joinFolder(listId)).catch(() => [])) {
        if (!entry.folder || found.has(entry.name)) continue;
        const path = joinPath(listId, entry.name);
        const request = parse(
          await store.get(`${path}/request.json`).catch(() => undefined),
          isJoinRequest,
        );
        // Requests of an older version (without the hash) or damaged ones are left alone.
        if (typeof request?.commit !== 'string' || typeof request.createdAt !== 'number') continue;
        if (joinExpired(request, now)) {
          await store.delete(path).catch(() => undefined);
          // An offer this device made for it goes too.
          await vault.clearJoinKeys(`offer:${entry.name}`).catch(() => undefined);
          continue;
        }
        if (await store.get(`${path}/answer.json`).catch(() => undefined)) continue;
        found.set(entry.name, {
          id: entry.name,
          listId,
          name: typeof request.name === 'string' ? request.name : '',
          browser: typeof request.browser === 'string' ? request.browser : '',
          createdAt: request.createdAt,
          commit: request.commit,
        });
      }
    }
  }
  return [...found.values()];
}

/** A device with the key: puts its public key next to the request (the code follows). */
export async function offerJoin(
  stores: SyncStore[],
  join: IncomingJoin,
  name: string,
  vault: KeyStore = ownKeys,
): Promise<void> {
  const keys = await newJoinKeys();
  const offer: JoinOffer = { pub: await publicKeyText(keys), name, createdAt: Date.now() };
  await vault.saveJoinKeys(`offer:${join.id}`, keys);
  let put = false;
  for (const store of stores) {
    const path = joinPath(join.listId, join.id);
    if (!(await store.get(`${path}/request.json`).catch(() => undefined))) continue;
    await store.put(`${path}/offer.json`, JSON.stringify(offer));
    put = true;
  }
  if (!put) throw new Error('gone');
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
  for (const store of stores) {
    const path = joinPath(join.listId, join.id);
    const reveal = parse(
      await store.get(`${path}/reveal.json`).catch(() => undefined),
      isJoinReveal,
    );
    if (!reveal || !(await revealMatches(join.commit, reveal.pub))) continue;
    const code = await compareCode(
      reveal.pub,
      await publicKeyText(keys),
      codeContext(join.listId, join.id),
    );
    return { revealPub: reveal.pub, code };
  }
  return undefined;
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
  const answer = await sealSecret(keys, join.revealPub, {
    key: toBase64(raw),
    keyCheck: '',
    encryption: 'key',
  });
  for (const store of stores) {
    const path = joinPath(join.listId, join.id);
    if (!(await store.get(`${path}/request.json`).catch(() => undefined))) continue;
    await store.put(`${path}/answer.json`, JSON.stringify(answer));
  }
  await vault.clearJoinKeys(`offer:${join.id}`).catch(() => undefined);
}
