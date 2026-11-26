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
 * opens only for the join whose code was compared. A request says that its device reads this
 * kind (`seal`), and an answer that it is one (`v`). Tab-Bat before 0.48.12 used what both
 * keys share as the key itself, without context: a request or an answer without them is
 * refused as coming from such a version (`join-older`, decision 0072).
 */
import { JOIN_AHEAD_MS, JOIN_MAX_AGE_MS, MAX_JOIN_NAME_LENGTH } from '../limits';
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

/** Thrown for a request or an answer of a Tab-Bat older than 0.48.12 (without `JOIN_SEAL`). */
export const JOIN_OLDER = 'join-older';

export interface JoinRequest {
  id: string;
  /** SHA-256 of the new one's public key (hex); the key itself follows in reveal.json. */
  commit: string;
  name: string;
  browser: string;
  createdAt: number;
  /** `JOIN_SEAL`: the new one reads answers bound to the join; missing before 0.48.12. */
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
  /** `JOIN_SEAL`: an answer bound to the join; missing before 0.48.12. */
  v?: number;
}

// Checks for the files of a join. Whoever can write to the place writes them, with no key
// needed: each field has the form its maker gives it, and a length. What passes here can be
// shown (the names), decoded (base64) and compared without a further look.
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = <K extends string>(value: unknown, ...keys: K[]) =>
  record(value) && keys.every((key) => typeof value[key] === 'string');
const field = (value: unknown, key: string): unknown =>
  record(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const matches = (value: unknown, key: string, form: RegExp): boolean => {
  const text = field(value, key);
  return typeof text === 'string' && form.test(text);
};
/** A name to show: a text of a length that fits a line of a dialog (cut when written). */
const isName = (value: unknown, key: string): boolean => {
  const text = field(value, key);
  return typeof text === 'string' && text.length <= MAX_JOIN_NAME_LENGTH;
};
/** The name of a join's folder: made as a UUID; letters, digits and hyphens, never a path. */
const JOIN_ID = /^[0-9A-Za-z-]{1,64}$/;
/** SHA-256 as `commitTo` writes it. */
const COMMIT = /^[0-9a-f]{64}$/;
/** A public key as `publicKeyText` writes it: base64 of the 65 bytes of a P-256 point. */
const PUBLIC_KEY = /^[A-Za-z0-9+/]{87}=$/;
/** The 12 bytes of an AES-GCM nonce in base64. */
const IV = /^[A-Za-z0-9+/]{16}$/;
/** A sealed secret in base64: a key and its check, far below this. */
const SEALED = /^[A-Za-z0-9+/]{1,65536}={0,2}$/;
const isTime = (value: unknown, key: string): boolean => Number.isFinite(field(value, key));
/** `seal` and `v` are a small number or missing (before 0.48.12). */
const isKind = (value: unknown, key: string): boolean => {
  const kind = field(value, key);
  return kind === undefined || (Number.isSafeInteger(kind) && (kind as number) >= 0);
};

export const isJoinRequest = (value: unknown): value is JoinRequest =>
  matches(value, 'id', JOIN_ID) &&
  matches(value, 'commit', COMMIT) &&
  isName(value, 'name') &&
  isName(value, 'browser') &&
  isTime(value, 'createdAt') &&
  isKind(value, 'seal');
export const isJoinOffer = (value: unknown): value is JoinOffer =>
  matches(value, 'pub', PUBLIC_KEY) && isName(value, 'name') && isTime(value, 'createdAt');
export const isJoinReveal = (value: unknown): value is JoinReveal =>
  matches(value, 'pub', PUBLIC_KEY);
export const isJoinAnswer = (value: unknown): value is JoinAnswer =>
  matches(value, 'iv', IV) && matches(value, 'data', SEALED) && isKind(value, 'v');

/** A name as it goes into a request or an offer: cut to what the other side takes. */
export const joinName = (name: string): string => name.slice(0, MAX_JOIN_NAME_LENGTH);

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

/**
 * Whether a revealed public key is the one the request was bound to. A text that is no public
 * key (not base64, say) does not fit: it must never stop whoever looks through the requests.
 */
export async function revealMatches(commit: string, pub: string): Promise<boolean> {
  if (typeof commit !== 'string' || typeof pub !== 'string' || !PUBLIC_KEY.test(pub)) return false;
  return (await commitTo(pub)) === commit;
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
 * HKDF with the join's context.
 */
async function sharedKey(
  own: CryptoKeyPair,
  otherPub: string,
  context: string,
): Promise<CryptoKey> {
  const other = await crypto.subtle.importKey('raw', fromBase64(otherPub), CURVE, false, []);
  const aes = { name: 'AES-GCM', length: 256 } as const;
  const ecdh = { name: 'ECDH', public: other } as const;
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

/** How an answer is sealed: bound to the join's `context`. */
const cipher = (iv: Bytes, context: string) => ({
  name: 'AES-GCM',
  iv,
  additionalData: new TextEncoder().encode(context),
});

/** The answer for the new one. `context`: the join's, the text its code was made from. */
export async function sealSecret(
  own: CryptoKeyPair,
  requestPub: string,
  secret: JoinSecret,
  context: string,
): Promise<JoinAnswer> {
  const key = await sharedKey(own, requestPub, context);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      cipher(iv, context),
      key,
      new TextEncoder().encode(JSON.stringify(secret)),
    ),
  );
  return { iv: toBase64(iv), data: toBase64(data), v: JOIN_SEAL };
}

/**
 * Opens the answer; throws if it was not made for these keys and this join (`context`), and
 * `JOIN_OLDER` for one without `v` (a Tab-Bat older than 0.48.12 answered).
 */
export async function openSecret(
  own: CryptoKeyPair,
  offerPub: string,
  answer: JoinAnswer,
  context: string,
): Promise<JoinSecret> {
  if (answer.v !== JOIN_SEAL) throw new Error(JOIN_OLDER);
  const key = await sharedKey(own, offerPub, context);
  const plain = await crypto.subtle.decrypt(
    cipher(fromBase64(answer.iv), context),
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
 * the join goes on waiting for the right answer until its time is up. One of a Tab-Bat older
 * than 0.48.12 throws `JOIN_OLDER`: waiting on is of no use, the other device must update.
 */
export async function secretOf(
  text: string | undefined,
  own: CryptoKeyPair,
  offerPub: string,
  context: string,
): Promise<JoinSecret | undefined> {
  const answer = text ? parseAs(text, isJoinAnswer) : undefined;
  if (!answer) return undefined;
  if (answer.v !== JOIN_SEAL) throw new Error(JOIN_OLDER);
  try {
    return await openSecret(own, offerPub, answer, context);
  } catch {
    // ignore: not for these keys, or not a secret: not the answer this device waits for.
    return undefined;
  }
}
