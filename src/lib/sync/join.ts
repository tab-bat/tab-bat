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
 *
 * The answer's key is made with HKDF from what both keys share and the join's context (the
 * text the code is made from), and that context is the answer's additional data: an answer
 * opens only for the join whose code was compared. Older versions used what both keys share
 * as the key itself, without context; a request says whether its device reads the new kind
 * (`seal`), and an answer which kind it is (`v`).
 */
import { JOIN_AHEAD_MS, JOIN_MAX_AGE_MS } from '../limits';
import { parseAs } from '../guards';
import { fromBase64, toBase64, type Bytes } from './format';

export const JOIN_FOLDER = '_join';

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

/** The kind of answer made with HKDF and bound to the join's context. */
export const JOIN_SEAL = 2;

export interface JoinRequest {
  id: string;
  /** SHA-256 of the new one's public key (hex); the key itself follows in reveal.json. */
  commit: string;
  name: string;
  browser: string;
  createdAt: number;
  /** `JOIN_SEAL` if the new one reads answers bound to the join; missing from older versions. */
  seal?: number;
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
  /** `JOIN_SEAL` for an answer bound to the join; missing from older versions. */
  v?: number;
}

// Checks for the files of a join, written by the other side.
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = <K extends string>(value: unknown, ...keys: K[]) =>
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
  return crypto.subtle.generateKey(CURVE, false, ['deriveKey', 'deriveBits']);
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

/**
 * The key both sides share: from one's own private key and the other's public key, through
 * HKDF with the join's context; without a context (`undefined`) as older versions made it.
 */
async function sharedKey(
  own: CryptoKeyPair,
  otherPub: string,
  context: string | undefined,
): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', fromBase64(otherPub), CURVE, false, []);
  const aes = { name: 'AES-GCM', length: 256 } as const;
  const ecdh = { name: 'ECDH', public: other } as const;
  if (context === undefined) {
    return crypto.subtle.deriveKey(ecdh, own.privateKey, aes, false, ['encrypt', 'decrypt']);
  }
  const bits = await crypto.subtle.deriveBits(ecdh, own.privateKey, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: new TextEncoder().encode(`tab-bat-join-answer:${context}`),
    },
    base,
    aes,
    false,
    ['encrypt', 'decrypt'],
  );
}

/** How an answer is sealed: bound to `context`, or as older versions read it (`undefined`). */
const cipher = (iv: Bytes, context: string | undefined) =>
  context === undefined
    ? { name: 'AES-GCM', iv }
    : { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) };

/**
 * The answer for the new one. `context`: the join's, the text its code was made from; for a
 * request of an older version (without `seal`) `undefined`, which it can open. Keys an older
 * version made for an offer still under way cannot be used with HKDF: their answer is made as
 * that version made it.
 */
export async function sealSecret(
  own: CryptoKeyPair,
  requestPub: string,
  secret: JoinSecret,
  wanted: string | undefined,
): Promise<JoinAnswer> {
  const context = own.privateKey.usages.includes('deriveBits') ? wanted : undefined;
  const key = await sharedKey(own, requestPub, context);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      cipher(iv, context),
      key,
      new TextEncoder().encode(JSON.stringify(secret)),
    ),
  );
  return {
    iv: toBase64(iv),
    data: toBase64(data),
    ...(context === undefined ? {} : { v: JOIN_SEAL }),
  };
}

/**
 * Opens the answer; throws if it was not made for these keys and this join (`context`). One
 * from an older version is not bound to the join; it still opens only for these keys, which
 * are made new for every join.
 */
export async function openSecret(
  own: CryptoKeyPair,
  offerPub: string,
  answer: JoinAnswer,
  context: string,
): Promise<JoinSecret> {
  const bound = answer.v === JOIN_SEAL ? context : undefined;
  const key = await sharedKey(own, offerPub, bound);
  const plain = await crypto.subtle.decrypt(
    cipher(fromBase64(answer.iv), bound),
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
  context: string,
): Promise<JoinSecret | undefined> {
  const answer = text ? parseAs(text, isJoinAnswer) : undefined;
  if (!answer) return undefined;
  try {
    return await openSecret(own, offerPub, answer, context);
  } catch {
    // ignore: not for these keys, or not a secret: not the answer this device waits for.
    return undefined;
  }
}
