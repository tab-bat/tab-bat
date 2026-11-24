/**
 * Joining a sync storage with a confirmation, as linking devices in Signal: the new
 * installation asks in the storage, one that has the key answers, both show the same short
 * code, and after a click there the key reaches the new one, encrypted for it alone.
 *
 *     <folder>/_join/<id>/request.json   the new one: a hash of its public key, name, browser
 *     <folder>/_join/<id>/offer.json     the one with the key: its public key
 *     <folder>/_join/<id>/reveal.json    the new one: its public key, once it saw the offer
 *     <folder>/_join/<id>/answer.json    the key, encrypted with what both keys share
 *
 * Someone who can write to the storage could put their own public keys in between; the code
 * is made from both public keys as each side sees them, so it then differs on the two
 * screens. That is why the click comes only after comparing it. Two rules keep that so:
 * each side computes only with what it noted itself (its own key, the other's key as
 * it first saw it), never with what it reads again later; and the new one is bound to its
 * key before it sees the offer (the hash in the request), so that nobody in between can try
 * keys until the six digits match.
 */
import { parseAs } from '../guards';
import { fromBase64, toBase64 } from './format';

export const JOIN_FOLDER = '_join';
/** Requests older than this are left alone (and cleared away). */
export const JOIN_MAX_AGE_MS = 30 * 60 * 1000;
/** How far ahead of this device's clock a request may be stamped: clocks differ a little. */
const JOIN_AHEAD_MS = 60 * 1000;

/**
 * Whether a join's folder is past its time and may be cleared away, for both kinds of join.
 * `createdAt` is the time in its request; a request stamped further ahead than clocks differ
 * would otherwise never expire. Without a readable request, `modified` (of the folder or the
 * request file, if the storage location says) is its age. Without either the age is unknown:
 * the folder may only have half arrived (a sync program can deliver the folder before its
 * files), so it stays.
 */
export function joinExpired(
  { createdAt, modified }: { createdAt?: number; modified?: number },
  now: number,
): boolean {
  if (createdAt !== undefined) {
    return now - createdAt > JOIN_MAX_AGE_MS || createdAt > now + JOIN_AHEAD_MS;
  }
  return modified !== undefined && now - modified > JOIN_MAX_AGE_MS;
}

export interface JoinRequest {
  id: string;
  /** SHA-256 of the new one's public key (hex); the key itself follows in reveal.json. */
  commit: string;
  name: string;
  browser: string;
  createdAt: number;
}

export interface JoinOffer {
  pub: string;
  name: string;
  createdAt: number;
}

export interface JoinReveal {
  pub: string;
}

export interface JoinAnswer {
  iv: string;
  data: string;
}

// Checks for the files of a join, written by the other side.
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown, ...keys: string[]) =>
  record(value) && keys.every((key) => typeof value[key] === 'string');
export const isJoinRequest = (value: unknown): value is JoinRequest =>
  strings(value, 'id', 'commit', 'name', 'browser') &&
  Number.isFinite((value as Record<string, unknown>).createdAt);
export const isJoinOffer = (value: unknown): value is JoinOffer =>
  strings(value, 'pub', 'name') && Number.isFinite((value as Record<string, unknown>).createdAt);
export const isJoinReveal = (value: unknown): value is JoinReveal => strings(value, 'pub');
export const isJoinAnswer = (value: unknown): value is JoinAnswer => strings(value, 'iv', 'data');

/** What the new installation gets: the key, its key check, how it was made. */
export interface JoinSecret {
  key: string;
  keyCheck: string;
  encryption: 'key' | 'passphrase';
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;

export function newJoinKeys(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(CURVE, false, ['deriveKey']);
}

export async function publicKeyText(keys: CryptoKeyPair): Promise<string> {
  return toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)));
}

/** What the request binds the new one to: the hash of its public key. */
export async function commitTo(pub: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', fromBase64(pub)));
  return [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Whether a revealed public key is the one the request was bound to. */
export async function revealMatches(commit: string, pub: string): Promise<boolean> {
  return typeof commit === 'string' && typeof pub === 'string' && (await commitTo(pub)) === commit;
}

/**
 * The code both screens show: six digits from both public keys, request first, and what the
 * join is about (`context`: which storage or list, which request), so that a code from one
 * join never fits another.
 */
export async function compareCode(
  requestPub: string,
  offerPub: string,
  context: string,
): Promise<string> {
  const a = fromBase64(requestPub);
  const b = fromBase64(offerPub);
  const c = new TextEncoder().encode(context);
  const all = new Uint8Array(a.length + b.length + c.length);
  all.set(a);
  all.set(b, a.length);
  all.set(c, a.length + b.length);
  const hash = new DataView(await crypto.subtle.digest('SHA-256', all));
  const number = hash.getUint32(0) % 1_000_000;
  const digits = String(number).padStart(6, '0');
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

/** The key both sides share: from one's own private key and the other's public key. */
async function sharedKey(own: CryptoKeyPair, otherPub: string): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', fromBase64(otherPub), CURVE, false, []);
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: other },
    own.privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function sealSecret(
  own: CryptoKeyPair,
  requestPub: string,
  secret: JoinSecret,
): Promise<JoinAnswer> {
  const key = await sharedKey(own, requestPub);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify(secret)),
    ),
  );
  return { iv: toBase64(iv), data: toBase64(data) };
}

/** Opens the answer; throws if it was not made for these keys. */
export async function openSecret(
  own: CryptoKeyPair,
  offerPub: string,
  answer: JoinAnswer,
): Promise<JoinSecret> {
  const key = await sharedKey(own, offerPub);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(answer.iv) },
    key,
    fromBase64(answer.data),
  );
  const secret = parseAs(new TextDecoder().decode(plain), isJoinSecret);
  if (!secret) throw new Error('not a join secret');
  return secret;
}

const isJoinSecret = (value: unknown): value is JoinSecret =>
  strings(value, 'key', 'keyCheck') &&
  ['key', 'passphrase'].includes((value as Record<string, unknown>).encryption as string);

/**
 * The secret in an answer file, if it is one and was made for these keys; undefined for a
 * damaged file or one made for other keys (someone else's, or written in between), so that
 * the join goes on waiting for the right answer until its time is up.
 */
export async function secretOf(
  text: string | undefined,
  own: CryptoKeyPair,
  offerPub: string,
): Promise<JoinSecret | undefined> {
  const answer = text ? parseAs(text, isJoinAnswer) : undefined;
  if (!answer) return undefined;
  try {
    return await openSecret(own, offerPub, answer);
  } catch {
    // ignore: not for these keys, or not a secret: not the answer this device waits for.
    return undefined;
  }
}
