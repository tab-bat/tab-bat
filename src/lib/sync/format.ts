/**
 * What Tab-Bat puts into a sync target: one file per computer for its current tree,
 * and its backups. Each file is an envelope with its own format version around an ordinary
 * backup (the format of exports, with its own version), packed and, if wanted, encrypted.
 *
 * Compatibility: additions that older versions can ignore keep the version; anything an
 * older version would read wrongly raises it. A reader takes envelopes of its own version
 * only: it says "newer Tab-Bat" for anything above, instead of guessing, and "made by a
 * Tab-Bat older than 0.48.12" for anything below (decision 0007). The backup inside is
 * checked the same way (`parseBackup`).
 */
import { MAX_CODE_BYTES, MAX_PARTS, MAX_UNPACKED_BYTES } from '../limits';
import { parseBackup, type BackupData } from '../backup';
import { t } from '../i18n';
import { isRecord, isSealedBox, isStamp, isText, parseAs, type DeviceId } from '../guards';
import { isPartList } from './split';

/** Bytes in an ordinary ArrayBuffer, as WebCrypto and Blob want them. */
export type Bytes = Uint8Array<ArrayBuffer>;

export const SYNC_FORMAT = 'tab-bat-sync';
/** 2: an encrypted envelope binds what lies outside its ciphertext (`envelopeContext`). */
export const SYNC_VERSION = 2;
export const KEY_CHECK_FORMAT = 'tab-bat-key';
/**
 * 3: a daily backup too large for its place, in parts (`split.ts`). Such a file only lists
 * the parts; joined, they are an envelope of `SYNC_VERSION`. Older versions say "newer" for
 * it and never read a part as a backup. A later envelope format takes the next free number.
 */
export const SPLIT_SYNC_VERSION = 3;

export interface MachineInfo {
  /** Stays the same when the computer is renamed. */
  id: string;
  /**
   * The shared tree it belongs to (to come). For now each computer has its own, the
   * same as its id; older versions leave it out.
   */
  session?: string;
  name: string;
  browser: string;
  /** The Tab-Bat version that wrote it. */
  app: string;
}

/** This device as it writes itself: its id made or checked here. */
export interface OwnMachine extends MachineInfo {
  id: DeviceId;
}

export interface SyncEnvelope {
  format: typeof SYNC_FORMAT;
  version: number;
  kind: 'state' | 'backup';
  machine: MachineInfo;
  writtenAt: number;
  /** `none`: gzip, base64. `aes-gcm`: gzip, then AES-GCM with `iv`, base64. */
  encryption: 'none' | 'aes-gcm';
  iv?: string;
  data: string;
}

export class SyncError extends Error {
  constructor(
    readonly reason: 'newer' | 'needs-key' | 'wrong-key' | 'damaged' | 'old-format',
    message: string = reason,
  ) {
    super(message);
  }
}

// --- Packing ------------------------------------------------------------------------------

/** Packs text (also for setup codes). */
export function gzipText(text: string): Promise<Bytes> {
  return gzip(text);
}

/** Unpacks text packed with `gzipText`; `limit` in bytes unpacked (codes are small). */
export function gunzipText(bytes: Bytes, limit = MAX_CODE_BYTES): Promise<string> {
  return gunzip(bytes, limit);
}

async function gzip(text: string): Promise<Bytes> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes: Bytes, limit = MAX_UNPACKED_BYTES): Promise<string> {
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
    .getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      // ignore: the read is given up anyway; the error below says why.
      await reader.cancel().catch(() => undefined);
      throw new SyncError('damaged');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

export function toBase64(bytes: Bytes): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(text: string): Bytes {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function encodeEnvelope(
  backup: BackupData,
  {
    kind,
    machine,
    key,
    now = Date.now(),
  }: {
    kind: SyncEnvelope['kind'];
    machine: MachineInfo;
    key?: CryptoKey;
    now?: number;
  },
): Promise<string> {
  const packed = await gzip(JSON.stringify(backup));
  let data: Bytes = packed;
  let iv: Bytes | undefined;
  if (key) {
    iv = crypto.getRandomValues(new Uint8Array(12));
    data = new Uint8Array(
      await crypto.subtle.encrypt(aesParams(iv, envelopeContext(kind, machine, now)), key, packed),
    );
  }
  const envelope: SyncEnvelope = {
    format: SYNC_FORMAT,
    version: SYNC_VERSION,
    kind,
    machine,
    writtenAt: now,
    encryption: key ? 'aes-gcm' : 'none',
    ...(iv ? { iv: toBase64(iv) } : {}),
    data: toBase64(data),
  };
  return JSON.stringify(envelope);
}

/**
 * What an encrypted envelope is bound to: the fields that lie outside its ciphertext (who
 * wrote it, when, what kind), so that they can be trusted once it opens, and so that its
 * ciphertext cannot be passed off as a sealed text (`sealText`), which has the same build.
 */
function envelopeContext(kind: string, machine: MachineInfo, writtenAt: number): string {
  const { id, session = '', name, browser, app } = machine;
  return JSON.stringify(['envelope', kind, id, session, name, browser, app, writtenAt]);
}

/** An envelope of this version, its fields checked (the tree inside is checked when unpacked). */
function isEnvelope(
  value: Record<string, unknown>,
): value is Record<string, unknown> & SyncEnvelope {
  const machine = value.machine;
  return (
    isRecord(machine) &&
    isText(machine.id) &&
    (machine.session === undefined || isText(machine.session)) &&
    isText(machine.name) &&
    isText(machine.browser) &&
    isText(machine.app) &&
    isStamp(value.writtenAt) &&
    (value.kind === 'state' || value.kind === 'backup') &&
    (value.encryption === 'none' || value.encryption === 'aes-gcm') &&
    (value.iv === undefined || (typeof value.iv === 'string' && value.iv.length <= 64)) &&
    typeof value.data === 'string'
  );
}

/** The file that lists the parts of a backup too large for its place. */
export function splitEnvelopeText(parts: string[]): string {
  return JSON.stringify({
    format: SYNC_FORMAT,
    version: SPLIT_SYNC_VERSION,
    kind: 'backup',
    parts,
  });
}

/** Characters of a list of parts at most: digests of 64 characters, and a little around. */
const MAX_SPLIT_HEAD = MAX_PARTS * 70 + 200;

/**
 * The parts a storage location's file lists, in order, when it is a backup in parts;
 * undefined for any other file (a whole envelope, something else).
 */
export function envelopeParts(text: string): string[] | undefined {
  if (text.length > MAX_SPLIT_HEAD) return undefined;
  const value = parseAs(
    text,
    (value: unknown): value is { parts: string[] } =>
      isRecord(value) &&
      value.format === SYNC_FORMAT &&
      value.version === SPLIT_SYNC_VERSION &&
      value.kind === 'backup' &&
      isPartList(value.parts),
  );
  return value?.parts;
}

/** What an envelope holds: who wrote it, when, and the tree. */
export interface DecodedEnvelope {
  machine: MachineInfo;
  writtenAt: number;
  kind: string;
  backup: BackupData;
  /**
   * Whether it was encrypted: only then the key says that it comes from someone who has it.
   * One that is not opens with any key given, and anyone may have written it.
   */
  encrypted: boolean;
}

/** Reads an envelope. Throws a `SyncError` if it cannot. */
export async function decodeEnvelope(text: string, key?: CryptoKey): Promise<DecodedEnvelope> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SyncError('damaged');
  }
  if (!isRecord(parsed)) throw new SyncError('damaged');
  const raw = parsed;
  if (raw.format !== SYNC_FORMAT || !Number.isSafeInteger(raw.version) || Number(raw.version) < 1) {
    throw new SyncError('damaged');
  }
  if (Number(raw.version) > SYNC_VERSION) throw new SyncError('newer');
  // Version 1 (before 0.48.12) bound nothing outside its ciphertext: no longer read.
  if (Number(raw.version) < SYNC_VERSION) throw new SyncError('old-format', t.background.oldBackup);
  if (!isEnvelope(raw)) throw new SyncError('damaged');
  const envelope = raw;
  let bytes: Bytes;
  try {
    bytes = fromBase64(envelope.data);
  } catch {
    throw new SyncError('damaged');
  }
  if (envelope.encryption === 'aes-gcm') {
    if (!key) throw new SyncError('needs-key');
    try {
      bytes = new Uint8Array(
        await crypto.subtle.decrypt(
          aesParams(
            fromBase64(envelope.iv ?? ''),
            envelopeContext(envelope.kind, envelope.machine, envelope.writtenAt),
          ),
          key,
          bytes,
        ),
      );
    } catch {
      throw new SyncError('wrong-key');
    }
  }
  let backup: BackupData;
  try {
    backup = parseBackup(await gunzip(bytes));
  } catch (error) {
    // A newer or an older backup inside an envelope this version still reads.
    const message = error instanceof Error ? error.message : '';
    if (message === t.background.newerVersion) throw new SyncError('newer');
    if (message === t.background.oldBackup) throw new SyncError('old-format', message);
    throw new SyncError('damaged');
  }
  return {
    machine: envelope.machine,
    writtenAt: envelope.writtenAt,
    kind: envelope.kind,
    backup,
    encrypted: envelope.encryption !== 'none',
  };
}

// --- Keys ---------------------------------------------------------------------------------

/** Crockford's base 32: no I, L, O, U, so that a written-down key reads unambiguously. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A new random key and the recovery code it is shown as (`TBK-XXXX-…`, 52 characters). */
export async function generateKey(): Promise<{ code: string; key: CryptoKey }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return { code: codeFromBytes(bytes), key: await importRaw(bytes) };
}

/** The recovery code of a key's bytes (`TBK-XXXX-…`), as shown to write down. */
export function codeFromBytes(bytes: Bytes): string {
  let bits = 0;
  let value = 0;
  let code = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      code += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) code += ALPHABET[(value << (5 - bits)) & 31];
  const grouped = `TBK-${code.match(/.{1,4}/g)!.join('-')}`;
  return grouped;
}

/** The key behind a recovery code; undefined if it is not one (typos in it). */
export async function keyFromCode(code: string): Promise<CryptoKey | undefined> {
  const clean = code
    .toUpperCase()
    .replace(/^TBK/, '')
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  if (clean.length !== 52 || [...clean].some((c) => !ALPHABET.includes(c))) return undefined;
  const bytes = new Uint8Array(32);
  let bits = 0;
  let value = 0;
  let index = 0;
  for (const char of clean) {
    value = (value << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8 && index < 32) {
      bytes[index++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return importRaw(bytes);
}

/**
 * Keys can be read back as bytes since 0.29.0, so that this computer can hand its key to
 * another one (setup code, joining with a confirmation). They never leave the
 * computer otherwise; older keys stay unreadable until entered again.
 */
export function importRaw(bytes: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', true, ['encrypt', 'decrypt']);
}

/** A key's bytes, or undefined for a key that cannot be read (made before 0.29.0). */
export async function exportRaw(key: CryptoKey): Promise<Bytes | undefined> {
  if (!key.extractable) return undefined;
  return new Uint8Array(await crypto.subtle.exportKey('raw', key));
}

/** How hard a passphrase is made to guess: rounds of PBKDF2-SHA-256. */
export const PASSPHRASE_ROUNDS = 600_000;

export async function keyFromPassphrase(
  passphrase: string,
  salt: Bytes,
  rounds = PASSPHRASE_ROUNDS,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Lies next to the computers' folders when the files are encrypted: how the key is made
 * (a recovery code, or a passphrase with this salt) and a known text encrypted with it, so
 * that a wrong key shows at once. Nothing in it reveals the key.
 */
export interface KeyCheck {
  format: typeof KEY_CHECK_FORMAT;
  version: 1;
  kind: 'code' | 'passphrase';
  salt?: string;
  rounds?: number;
  iv: string;
  check: string;
}

const CHECK_TEXT = 'tab-bat';

export async function makeKeyCheck(
  key: CryptoKey,
  kind: KeyCheck['kind'],
  salt?: Bytes,
): Promise<KeyCheck> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const check = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(CHECK_TEXT),
  );
  return {
    format: KEY_CHECK_FORMAT,
    version: 1,
    kind,
    ...(salt ? { salt: toBase64(salt), rounds: PASSPHRASE_ROUNDS } : {}),
    iv: toBase64(iv),
    check: toBase64(new Uint8Array(check)),
  };
}

export async function keyMatches(key: CryptoKey, keyCheck: KeyCheck): Promise<boolean> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(keyCheck.iv) },
      key,
      fromBase64(keyCheck.check),
    );
    return new TextDecoder().decode(plain) === CHECK_TEXT;
  } catch {
    // ignore: not this key, or a damaged check: the caller says the key does not fit.
    return false;
  }
}

/**
 * A small text for the sync storage: packed, and encrypted if there is a key. With
 * `context` (what it is: kind, list, device, number), format 2 binds the text to it, so
 * that a place cannot swap or copy sealed files unnoticed.
 */
export async function sealText(
  key: CryptoKey | undefined,
  text: string,
  context?: string,
): Promise<string> {
  const packed = await gzip(text);
  if (!key) return JSON.stringify({ v: 1, d: toBase64(packed) });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt(aesParams(iv, context), key, packed));
  return JSON.stringify({ v: context === undefined ? 1 : 2, iv: toBase64(iv), d: toBase64(data) });
}

function aesParams(iv: Bytes, context: string | undefined): AesGcmParams {
  return context === undefined
    ? { name: 'AES-GCM', iv }
    : { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`tab-bat|${context}`) };
}

/** What `sealText` makes: its format, the data, and the nonce when it is encrypted. */
export interface SealedBox {
  v: number;
  iv?: string;
  d: string;
}

/**
 * The text of `sealText`; throws if it cannot be opened (another key, damaged). With a key,
 * a file that is not sealed is refused: whoever can write to a place could otherwise
 * slip in settings, descriptions or events in the clear.
 *
 * With a key and a `context`, an encrypted text of format 1 (bound to nothing: written before
 * 0.41) is refused too: a place could pass it off as any other file sealed with the same key.
 * It still says whether the key fits: `wrong-key` if not, `old-format` if it does, so that the
 * caller can write the file anew in the current format instead of taking the list as locked.
 * Its content is never given out. The same holds for a backup's sealed parts: a backup made
 * before 0.41 is refused as a whole (decision 0007).
 */
export async function openText(
  key: CryptoKey | undefined,
  sealed: string,
  { context }: { context?: string } = {},
): Promise<string> {
  const box = parseAs(sealed, isSealedBox);
  if (!box) throw new SyncError('damaged');
  if (box.v !== 1 && box.v !== 2) throw new SyncError('newer');
  // Format 2 opens only for what it was made for; format 1 has no such binding.
  if (box.v === 2 && context === undefined) throw new SyncError('wrong-key');
  if (key && !box.iv) throw new SyncError('wrong-key');
  let bytes: Bytes;
  let iv: Bytes | undefined;
  try {
    bytes = fromBase64(box.d);
    iv = box.iv ? fromBase64(box.iv) : undefined;
  } catch {
    throw new SyncError('damaged');
  }
  if (iv) {
    if (!key) throw new SyncError('needs-key');
    try {
      bytes = new Uint8Array(
        await crypto.subtle.decrypt(aesParams(iv, box.v === 2 ? context : undefined), key, bytes),
      );
    } catch {
      // Another key, another context, or changed on the way: all one to the caller.
      throw new SyncError('wrong-key');
    }
    if (box.v === 1 && context !== undefined) throw new SyncError('old-format');
  }
  try {
    return await gunzip(bytes);
  } catch {
    throw new SyncError('damaged');
  }
}
