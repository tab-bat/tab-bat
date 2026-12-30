/**
 * Setting up a place with the one key of this computer (0.28.1): which key counts,
 * when the place gets this computer's key check, and when this computer's own old files
 * go aside. Taken out of the settings page so that it can be tested; the page keeps the
 * fields, the messages and saving the key on this computer.
 *
 * The layout of a place (0.35.2):
 *
 *     <folder>/keycheck.json              when encrypted
 *     <folder>/settings.json              the shared settings
 *     <folder>/lists/<list>/…             events/<device>/…, snapshots/<device>.json
 *     <folder>/devices/<device>.json      a note per device
 *     <folder>/backups/<device>/…         a backup a day per device
 *     <folder>/_join/…                    joining with a confirmation
 *     <folder>/<device>/…                 before 0.35.2: a device's own folder
 *
 * The Tab-Bat server has the same layout at its root: its folder is ''.
 */
import { MAX_PASSPHRASE_ROUNDS, MIN_PASSPHRASE_ROUNDS } from '../limits';
import { parseAs } from '../guards';
import { t } from '../i18n';
import {
  generateKey,
  keyFromCode,
  keyFromPassphrase,
  keyMatches,
  makeKeyCheck,
  sealText,
  fromBase64,
  type KeyCheck,
} from './format';
import type { FollowHow } from './keystore';
import { placeKeyState, placeKeyText } from './place-key';
import { isUnknown, sealedOrPlain, sealedThere } from './place-sealed';
import { copyFolder, type SyncStore } from './store';

export const KEY_CHECK = 'keycheck.json';
/**
 * Where this device's own files go that were written with another key. The background and
 * the lists never look into `_` folders.
 */
export const ASIDE_FOLDER = '_removed';
/** How long what was put aside stays: long enough to notice a mistake. */
export const ASIDE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** A path in a place's folder; the server's files lie at its root (folder ''). */
export const inFolder = (folder: string, name: string): string =>
  folder ? `${folder}/${name}` : name;

/** Of the folders put aside (`<device>--<time>`), those older than `ASIDE_KEEP_MS`. */
export function staleAside(names: readonly string[], now: number): string[] {
  return names.filter((name) => {
    const at = Number(/--(\d+)$/.exec(name)?.[1]);
    return Number.isFinite(at) && now - at > ASIDE_KEEP_MS;
  });
}

export type Encryption = 'none' | 'key' | 'passphrase';

/** How a key is made, for an encryption setting. */
export const kindOf = (encryption: Encryption): KeyCheck['kind'] =>
  encryption === 'key' ? 'code' : 'passphrase';

/** The encryption setting for a key made that way: what a storage location in use asks for. */
export const encryptionOf = (kind: KeyCheck['kind']): 'key' | 'passphrase' =>
  kind === 'code' ? 'key' : 'passphrase';

/** A salt is 16 bytes; anything far longer is no salt. */
const MAX_SALT_LENGTH = 1024;

const isKeyCheck = (value: unknown): value is KeyCheck => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const check = value as Record<string, unknown>;
  const { rounds, salt } = check;
  return (
    typeof check.check === 'string' &&
    typeof check.iv === 'string' &&
    (check.kind === 'code' || check.kind === 'passphrase') &&
    (salt === undefined || (typeof salt === 'string' && salt.length <= MAX_SALT_LENGTH)) &&
    (rounds === undefined ||
      (typeof rounds === 'number' &&
        Number.isInteger(rounds) &&
        rounds >= MIN_PASSPHRASE_ROUNDS &&
        rounds <= MAX_PASSPHRASE_ROUNDS))
  );
};

/** A key check read from a place or this computer; undefined if it is none or not sensible. */
export function parseKeyCheck(text: string | undefined): KeyCheck | undefined {
  return text ? parseAs(text, isKeyCheck) : undefined;
}

/**
 * What a place's `keycheck.json` says, as read from its store (`undefined`: no such file):
 * none, the key check, or there but not readable here. The one rule for every reader: only a
 * file that is not there counts as none. One that is there and cannot be read (a newer
 * Tab-Bat, an upload cut off, a sync program's empty placeholder: also an empty file) is
 * unknown, never none: taken for none, it would be written over, or plain text written next
 * to what other devices sealed.
 */
export function keyCheckThere(text: string | undefined): KeyCheck | 'none' | 'unreadable' {
  if (text === undefined) return 'none';
  return parseKeyCheck(text) ?? 'unreadable';
}

/** The first of some key checks that belongs to a key, if any. */
export async function fittingCheck(
  key: CryptoKey,
  texts: readonly (string | undefined)[],
): Promise<string | undefined> {
  for (const text of texts) {
    const check = parseKeyCheck(text);
    if (check && (await keyMatches(key, check))) return text;
  }
  return undefined;
}

/** What the user typed for a key: a recovery code, or a passphrase (twice for a new one). */
export interface EnteredKey {
  code: string;
  passphrase: string;
  passphraseAgain: string;
}

export type EnteredResult =
  | {
      key: CryptoKey;
      /** A new key, shown to be copied. */
      newCode?: string;
      /** The salt of a new passphrase, for its key check. */
      salt?: Uint8Array<ArrayBuffer>;
    }
  | {
      error: string;
      /** For a place with a key check: nothing was typed (`missing`), or what was does not fit. */
      reason?: 'missing' | 'wrong';
    };

/**
 * The key from what was typed, for a place with or without a key check: a new place
 * gets a new key (or the typed code, or a new passphrase); one with a check needs the key
 * that fits it.
 */
export async function keyFromEntry(
  check: KeyCheck | undefined,
  encryption: 'key' | 'passphrase',
  entered: EnteredKey,
): Promise<EnteredResult> {
  if (check && check.kind !== kindOf(encryption)) {
    return { error: check.kind === 'code' ? t.options.syncUsesCode : t.options.syncUsesPassphrase };
  }
  if (encryption === 'key') {
    if (!check && entered.code.trim()) {
      const typed = await keyFromCode(entered.code);
      return typed ? { key: typed } : { error: t.options.syncWrongKey };
    }
    if (!check) {
      const generated = await generateKey();
      return { key: generated.key, newCode: generated.code };
    }
    if (!entered.code.trim()) return { error: t.options.syncKeyNeeded, reason: 'missing' };
    const key = await keyFromCode(entered.code);
    if (!key || !(await keyMatches(key, check))) {
      return { error: t.options.syncWrongKey, reason: 'wrong' };
    }
    return { key };
  }
  if (!check) {
    if (entered.passphrase.length < 8) return { error: t.options.syncPassphraseShort };
    if (entered.passphrase !== entered.passphraseAgain) {
      return { error: t.options.syncPassphraseDiffers };
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return { key: await keyFromPassphrase(entered.passphrase, salt), salt };
  }
  if (!entered.passphrase) return { error: t.options.syncKeyNeeded, reason: 'missing' };
  const key = await keyFromPassphrase(
    entered.passphrase,
    fromBase64(check.salt ?? ''),
    check.rounds,
  );
  if (!(await keyMatches(key, check))) return { error: t.options.syncWrongKey, reason: 'wrong' };
  return { key };
}

/**
 * Whether a place holds nothing but this computer's own files, so that it may take this
 * computer's key (its old files go aside). Shared files count as own: the key check and
 * the settings. Folders starting with `_` (joining, files set aside) are left out, and so
 * is this device's folder from before 0.35.2. `devices/` and `backups/` count only if they
 * hold nothing but this device's; `lists/` only if no list is in it. An unknown folder is
 * not own: better to ask for the key than to make another device's files unreadable.
 */
export async function onlyOwnFiles(
  store: SyncStore,
  folder: string,
  machineId: string | null | undefined,
): Promise<boolean> {
  const own = machineId ?? '';
  for (const entry of await store.list(folder)) {
    if (!entry.folder || entry.name.startsWith('_')) continue;
    if (own && entry.name === own) continue;
    const path = inFolder(folder, entry.name);
    if (entry.name === 'devices') {
      const notes = await store.list(path);
      if (!notes.every((note) => !note.folder && own && note.name === `${own}.json`)) {
        return false;
      }
    } else if (entry.name === 'backups') {
      const devices = await store.list(path);
      if (!devices.every((device) => own && device.name === own)) return false;
    } else if (entry.name === 'lists') {
      // Lists are shared: a list there, even one only this device wrote, is never taken
      // over with another key. Its description would no longer open, and the lists here
      // could take that for a deletion. The key is asked for instead.
      if ((await store.list(path)).some((list) => list.folder)) return false;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * This device's own files in a place, written with another key, go aside into
 * `_removed/<device>--<time>/`: everything but the key check and the `_` folders (only
 * called where `onlyOwnFiles` holds); the key check too with `keyCheckToo` (one that cannot
 * be read here, kept rather than written over). What was put aside there more than 30 days
 * ago goes then. Returns where they went, or undefined if there was nothing to move.
 */
export async function moveOwnAside(
  store: SyncStore,
  folder: string,
  machineId: string | null | undefined,
  now: number,
  keyCheckToo = false,
): Promise<string | undefined> {
  const entries = (await store.list(folder)).filter(
    (entry) =>
      (keyCheckToo || entry.name !== KEY_CHECK) && !(entry.folder && entry.name.startsWith('_')),
  );
  if (entries.length === 0) return undefined;
  const aside = inFolder(folder, `${ASIDE_FOLDER}/${machineId || 'device'}--${now}`);
  await store.makeFolders(aside);
  for (const entry of entries) {
    await moveEntry(store, inFolder(folder, entry.name), `${aside}/${entry.name}`, entry.folder);
  }
  await tidyAside(store, folder, now);
  return aside;
}

/** Removes what was put aside more than 30 days ago. */
export async function tidyAside(store: SyncStore, folder: string, now: number): Promise<void> {
  // ignore: not read: nothing old is removed this time.
  const kept = await store.list(inFolder(folder, ASIDE_FOLDER)).catch(() => []);
  for (const old of staleAside(
    kept.filter((entry) => entry.folder).map((entry) => entry.name),
    now,
  )) {
    // ignore: stays aside until the next time a device moves its files there.
    await store.delete(inFolder(folder, `${ASIDE_FOLDER}/${old}`)).catch(() => undefined);
  }
}

/**
 * What connecting with "None" would meet in a place, only read (nothing written): `'plain'`
 * where `connectTarget` would connect without encryption (no key check, or nothing but this
 * device's own files, which go aside: the key here would go too), else the key check that
 * binds the place (its key is asked for), `'unreadable'`, or `'unknown'` (encrypted files
 * without a key check). Lets the page look at the place before it asks whether to remove the
 * key here.
 */
export async function plainConnectMeets(
  store: SyncStore,
  folder: string,
  machineId: string | null | undefined,
): Promise<KeyCheck | 'plain' | 'unreadable' | 'unknown'> {
  const there = keyCheckThere(await store.get(inFolder(folder, KEY_CHECK)));
  if (there === 'none' && !isUnknown(await sealedThere(store, folder, undefined, { machineId }))) {
    return 'plain';
  }
  if (await onlyOwnFiles(store, folder, machineId)) return 'plain';
  return there === 'none' ? 'unknown' : there;
}

/**
 * "Use this storage location unencrypted again …": the place's key check, and nothing else,
 * goes aside into `_removed/<device>--<time>/`, for all devices. For a place whose key check
 * no device here has the key for (left by Tab-Bat 1.0.0, which removed the key when a device
 * switched to "None" and kept the check). Only after the user's explicit question, never by
 * itself: a key check binds a device without encryption, so that no plain text goes next to
 * what others sealed. Returns where it went, or undefined if there was none.
 */
export async function setKeyCheckAside(
  store: SyncStore,
  folder: string,
  machineId: string | null | undefined,
  now: number,
): Promise<string | undefined> {
  const path = inFolder(folder, KEY_CHECK);
  if ((await store.get(path)) === undefined) return undefined;
  const aside = inFolder(folder, `${ASIDE_FOLDER}/${machineId || 'device'}--${now}`);
  await store.makeFolders(aside);
  await moveEntry(store, path, `${aside}/${KEY_CHECK}`, false);
  return aside;
}

/**
 * The user chose to use a place without encryption although encrypted files lie there: the
 * shared settings say so from now on, plain and empty (sealed ones, which no device without
 * the key could read or replace, are copied aside first). Without that, each later round
 * would find a place that is not known to be plain, and write nothing.
 */
export async function leavePlain(
  store: SyncStore,
  folder: string,
  machineId: string | null | undefined,
  now: number,
): Promise<void> {
  const path = inFolder(folder, 'settings.json');
  const text = await store.get(path);
  if (sealedOrPlain(text) === 'plain') return;
  if (text !== undefined) {
    const aside = inFolder(folder, `${ASIDE_FOLDER}/${machineId || 'device'}--${now}`);
    await store.makeFolders(aside);
    await store.put(`${aside}/settings.json`, text);
  }
  await store.put(path, await sealText(undefined, '{}', 'settings'));
}

/**
 * Whether a place can be written at all, before this device keeps another key for it: a file
 * among those put aside, removed again. Rejects where it cannot; nothing has changed then.
 */
export async function tryWriting(
  store: SyncStore,
  folder: string,
  machineId: string | null | undefined,
  now: number,
): Promise<void> {
  const aside = inFolder(folder, `${ASIDE_FOLDER}/${machineId || 'device'}--${now}`);
  await store.makeFolders(aside);
  await store.put(`${aside}/try.json`, '{}');
  // ignore: not removed: tidied with what was put aside, after 30 days.
  await store.delete(aside).catch(() => undefined);
}

/**
 * Moves a file or folder aside. The Tab-Bat server moves only below one of its top folders
 * and never removes a top folder (`backups`, `devices` at its root): there it is copied,
 * and then what is in it removed. The copy comes first: stopped halfway, both are there.
 */
async function moveEntry(
  store: SyncStore,
  from: string,
  to: string,
  folder: boolean,
): Promise<void> {
  try {
    await store.move(from, to);
    return;
  } catch {
    // ignore: not movable as a whole in this store: copied instead.
  }
  if (!folder) {
    const text = await store.get(from);
    if (text !== undefined) await store.put(to, text);
    await store.delete(from);
    return;
  }
  await copyFolder(store, from, to);
  for (const entry of await store.list(from)) await store.delete(`${from}/${entry.name}`);
}

/**
 * The key of a storage location in use by other devices (`placeKeyState` 'in-use' or
 * 'other-key'), from what was typed for it and checked against its key check; nothing is
 * read or written there. Another kind of key than chosen, or nothing typed, says what the
 * storage location is and where its key is found (`join`: whether a device that has it can
 * confirm this one instead); a wrong generated key says where the right one is.
 */
export async function placeKeyFromEntry(
  check: KeyCheck,
  state: 'in-use' | 'other-key',
  encryption: 'key' | 'passphrase',
  entered: EnteredKey,
  join: boolean,
): Promise<{ key: CryptoKey } | { error: string }> {
  if (check.kind !== kindOf(encryption)) return { error: placeKeyText(state, check.kind, join) };
  const entry = await keyFromEntry(check, encryption, entered);
  if (!('error' in entry)) return { key: entry.key };
  if (entry.reason === 'missing') return { error: placeKeyText(state, check.kind, join) };
  if (entry.reason === 'wrong' && check.kind === 'code') {
    return { error: `${entry.error} ${t.options.keyWhere}` };
  }
  return { error: entry.error };
}

export interface ConnectOptions {
  /** The folder in the place (`Tab-Bat` unless set otherwise). */
  folder: string;
  encryption: Encryption;
  machineId: string | null | undefined;
  /** The key on this computer, unless a new one is to be entered. */
  stored?: CryptoKey;
  /** Its key check (from this computer, or from another place it fits, see below). */
  storedCheck?: string;
  entered: EnteredKey;
  /**
   * Keeps a key on this device (with its key check), before anything about it is written into
   * the place: closed in between, the key is here and the place as it was. The other way
   * round, the place would have a key nobody ever saw. `made`: this device made the key. False
   * when the user would rather keep the key there is: then nothing is written.
   */
  keep: (key: CryptoKey, checkText: string, made: boolean) => Promise<boolean>;
  /**
   * The key just kept is in no storage location, as another device set this one up first:
   * what was here before may come back.
   */
  takeBack?: (checkText: string) => Promise<void>;
  /**
   * The user chose to go on in a place that is `unknown`: it then counts as one without
   * encrypted files. Never set without that choice.
   */
  takeUnknown?: boolean;
  /**
   * The key check there was written while this device was looking around: another device is
   * setting the place up right now, so it is in use, although nothing else lies there yet.
   */
  justSetUp?: boolean;
  now?: number;
}

export type ConnectResult =
  /**
   * Without encryption: no key is used. Only for a place without a key check, or one with
   * nothing but this device's own files (`movedAside`: where they went, the check with them).
   */
  | { status: 'plain'; movedAside?: string }
  | {
      status: 'ready';
      key: CryptoKey;
      /** The key check that now counts, to keep on this computer. */
      checkText: string | undefined;
      /** Whether the key differs from the one on this computer (the other places follow). */
      changed: boolean;
      newCode?: string;
      /** The place was empty and this device made its key (a new one, or a new passphrase). */
      made?: true;
      /** Where this computer's old files went, if they were moved aside. */
      movedAside?: string;
    }
  | {
      status: 'needs-key';
      /** What is missing, with where the key is found (shown to the user). */
      error?: string;
      /** The place's key check: another computer can confirm this one instead. */
      placeCheck?: string;
      /** How the place's key is made: the page asks for that kind. */
      placeKind?: KeyCheck['kind'];
    }
  /**
   * The place has a key check this version cannot read (a newer Tab-Bat, an upload cut off,
   * changed by a sync program) and other devices' files: not known which key it needs, so
   * nothing is written there. `error` says so, with the next step.
   */
  | { status: 'unreadable'; error: string }
  /**
   * Encrypted files of other devices, but no key check, and no key here opens them: it is
   * missing, and nothing is written there. The user tries again, enters the key, or chooses
   * to go on (`takeUnknown`). `error` says so.
   */
  | { status: 'unknown'; error: string }
  /**
   * The key here has no key check that fits it, and the place has none to take it from. It is
   * not made up: how the key was made (generated, or from a passphrase, with which salt) is
   * not known. `error` leads to a new key for all devices.
   */
  | { status: 'incomplete'; error: string }
  /** The user kept the key this device has (`keep`): nothing changed here or there. */
  | { status: 'declined' };

/**
 * Sets up a place with the one key of this computer (0.28.1): a new place gets it (and its
 * key check); a place with a key check needs the key that fits it. A place that holds only
 * this computer's own files takes this computer's key; those files move aside. Writes only
 * into the place, and into one in use by other devices only with its own key, once it is
 * here (`placeKeyState`). A key new to this device is kept here first (`keep`).
 */
export async function connectTarget(
  store: SyncStore,
  options: ConnectOptions,
): Promise<ConnectResult> {
  const { folder, encryption, stored, storedCheck: storedCheckText } = options;
  await store.makeFolders(folder);
  const path = inFolder(folder, KEY_CHECK);
  let text = await store.get(path);
  const there = keyCheckThere(text);
  const check = typeof there === 'object' ? there : undefined;
  if (there === 'unreadable') {
    // There but not readable here: unknown, never taken for none (it would be written over).
    // Only a place with nothing but this device's own files may get a new one; that check
    // goes aside with them, as they do for another key.
    if (!(await onlyOwnFiles(store, folder, options.machineId))) {
      return { status: 'unreadable', error: t.options.placeCheckUnreadable };
    }
    await moveOwnAside(store, folder, options.machineId, options.now ?? Date.now(), true);
    text = undefined;
  }
  const { takeUnknown = false, justSetUp = false } = options;
  const unknown = (reason?: string) =>
    ({
      status: 'unknown',
      error: reason ? `${reason} ${t.options.placeCheckMissing}` : t.options.placeCheckMissing,
    }) as const;
  if (encryption === 'none') {
    if (text === undefined) {
      const { machineId } = options;
      if (!isUnknown(await sealedThere(store, folder, undefined, { machineId }))) {
        return { status: 'plain' };
      }
      if (takeUnknown) {
        await leavePlain(store, folder, machineId, options.now ?? Date.now());
        return { status: 'plain' };
      }
      // Encrypted files, and what says with which key is missing: no plain text beside them.
      if (!(await onlyOwnFiles(store, folder, options.machineId))) return unknown();
    }
    // Encrypted there: no plain text goes next to what other devices sealed. Its key is asked
    // for, of the kind it uses. A place with only this device's own files (an old key here)
    // takes no encryption; they and the key check go aside first.
    if (check && !(await onlyOwnFiles(store, folder, options.machineId))) {
      return {
        status: 'needs-key',
        error: `${t.options.placeEncryptedNone} ${placeKeyText('in-use', check.kind, true)}`,
        placeCheck: text,
        placeKind: check.kind,
      };
    }
    const movedAside = await moveOwnAside(
      store,
      folder,
      options.machineId,
      options.now ?? Date.now(),
      true,
    );
    return { status: 'plain', ...(movedAside ? { movedAside } : {}) };
  }
  const storedCheck = parseKeyCheck(storedCheckText);
  const own =
    stored !== undefined &&
    storedCheckText !== undefined &&
    storedCheck !== undefined &&
    storedCheck.kind === kindOf(encryption) &&
    (await keyMatches(stored, storedCheck))
      ? { key: stored, checkText: storedCheckText }
      : undefined;
  const fits = own !== undefined && check !== undefined && (await keyMatches(own.key, check));
  const sealedOther =
    check === undefined &&
    !takeUnknown &&
    isUnknown(await sealedThere(store, folder, own?.key, { machineId: options.machineId }));
  const state = placeKeyState({
    check: check !== undefined,
    keyHere: own !== undefined,
    fits,
    sealedOther,
    onlyOwn:
      !justSetUp &&
      ((own !== undefined && check !== undefined && !fits) || sealedOther) &&
      (await onlyOwnFiles(store, folder, options.machineId)),
  });
  /** Whether the key check there is still as decided on: the looking around takes a while. */
  const asRead = async () => (await store.get(path)) === text;
  if (own && state === 'fits') {
    if (!check) {
      if (!(await asRead())) return connectTarget(store, { ...options, justSetUp: true });
      await store.put(path, own.checkText);
    }
    return {
      status: 'ready',
      key: own.key,
      checkText: check ? text : own.checkText,
      changed: false,
    };
  }
  if (own && state === 'own') {
    const movedAside = await moveOwnAside(
      store,
      folder,
      options.machineId,
      options.now ?? Date.now(),
    );
    if (!(await asRead())) return connectTarget(store, { ...options, justSetUp: true });
    await store.put(path, own.checkText);
    return {
      status: 'ready',
      key: own.key,
      checkText: own.checkText,
      changed: false,
      ...(movedAside ? { movedAside } : {}),
    };
  }
  if (check && (state === 'in-use' || state === 'other-key')) {
    const asked = {
      status: 'needs-key',
      placeKind: check.kind,
      ...(text ? { placeCheck: text } : {}),
    } as const;
    const entry = await placeKeyFromEntry(check, state, encryption, options.entered, true);
    if ('error' in entry) return { ...asked, error: entry.error };
    // The place's own key, checked against its key check: nothing is written there.
    if (!(await options.keep(entry.key, text!, false))) return { status: 'declined' };
    return { status: 'ready', key: entry.key, checkText: text, changed: entry.key !== stored };
  }
  if (stored && !own && !(storedCheck && (await keyMatches(stored, storedCheck)))) {
    return { status: 'incomplete', error: t.options.syncKeyIncomplete };
  }
  if (state === 'unknown') {
    // A key typed for it may open what is there: then it is the one, and its key check goes
    // back. A passphrase cannot be tried: its salt was in the file that is missing.
    const typed = encryption === 'key' ? options.entered.code.trim() : '';
    if (own || !typed) return unknown();
    const key = await keyFromCode(typed);
    if (!key || (await sealedThere(store, folder, key)) !== 'fits') {
      return unknown(t.options.syncWrongKey);
    }
  }
  // Empty: this device makes the key (or takes the one typed), and the place its key check.
  const entry = await keyFromEntry(undefined, encryption, options.entered);
  if ('error' in entry) return { status: 'needs-key', error: entry.error };
  const made = entry.newCode !== undefined || entry.salt !== undefined;
  const checkText = JSON.stringify(await makeKeyCheck(entry.key, kindOf(encryption), entry.salt));
  // Before the key here is replaced: the place can be written, and is still as read.
  await tryWriting(store, folder, options.machineId, options.now ?? Date.now());
  if (!(await asRead())) return connectTarget(store, { ...options, justSetUp: true });
  if (!(await options.keep(entry.key, checkText, made))) return { status: 'declined' };
  const added = {
    changed: true,
    ...(entry.newCode ? { newCode: entry.newCode } : {}),
    ...(made ? { made: true as const } : {}),
  };
  /**
   * Another device set it up in the meantime: its key check counts. The key kept here is in no
   * place then (unless it is the same, the same code typed on both), so it goes back, and the
   * place is decided on anew.
   */
  const second = async (): Promise<ConnectResult> => {
    const theirs = await store.get(path);
    if (await fittingCheck(entry.key, [theirs])) {
      return { status: 'ready', key: entry.key, checkText: theirs, ...added };
    }
    await options.takeBack?.(checkText);
    return connectTarget(store, { ...options, justSetUp: true });
  };
  if (!(await asRead())) return second();
  const movedAside =
    state === 'empty' && sealedOther
      ? await moveOwnAside(store, folder, options.machineId, options.now ?? Date.now())
      : undefined;
  await store.put(path, checkText);
  // ignore: not read again: it was written, and a round says it if another key is there.
  const written = await store.get(path).catch(() => undefined);
  if (written !== undefined && written !== checkText) return second();
  return {
    status: 'ready',
    key: entry.key,
    checkText,
    ...added,
    ...(movedAside ? { movedAside } : {}),
  };
}

/** Another place set up before, opened when it is needed (it may not be reachable). */
export interface OtherPlace<T extends string = string> {
  target: T;
  store: () => Promise<SyncStore | undefined>;
  /** Its folder, where not the one set for the places: '' for the server (its root). */
  folder?: string;
}

/**
 * Set up before 0.28.1, the key check was not kept on this computer: it is taken from a
 * place already connected, if it fits the key here.
 */
export async function checkFromPlaces(
  key: CryptoKey,
  places: readonly OtherPlace[],
  folder: string,
): Promise<string | undefined> {
  for (const place of places) {
    try {
      const store = await place.store();
      const text = await store?.get(inFolder(place.folder ?? folder, KEY_CHECK));
      const check = parseKeyCheck(text);
      if (text && check && (await keyMatches(key, check))) return text;
    } catch {
      // ignore: not reachable right now: the key cannot be checked against it.
    }
  }
  return undefined;
}

/**
 * Whether a place uses this key, before it is replaced here: its key check fits. One that
 * cannot be reached or read may use it; one without a key check does not.
 */
export async function mayUseKey(
  key: CryptoKey,
  place: OtherPlace,
  folder: string,
): Promise<boolean> {
  try {
    const store = await place.store();
    if (!store) return false;
    const there = keyCheckThere(await store.get(inFolder(place.folder ?? folder, KEY_CHECK)));
    if (typeof there === 'object') return await keyMatches(key, there);
    return there === 'unreadable';
  } catch {
    // ignore: not reachable now: it may use the key, and the user is asked.
    return true;
  }
}

/**
 * One place follows the key here (`how`, see `FollowHow`), read and decided anew each time, so
 * that it can be stopped anywhere and done again, also by the background after the page. A
 * place that cannot be reached rejects, and is still to be done.
 *
 * `rule`: one with only this computer's files gets the new key check (its old files move
 * aside); one that holds other computers' files or lists with another key is left as it is
 * ('kept'), also one whose encrypted files lack their key check; a place without a key check
 * gets it. `was` (a new key for all devices): the key check goes, but only the very one that
 * was there when the user asked for it; another one was written by another device since, and
 * the newer key counts ('newer').
 */
export async function followPlace(
  key: CryptoKey,
  checkText: string,
  how: FollowHow,
  store: SyncStore,
  { folder, machineId, now }: { folder: string; machineId: string | null | undefined; now: number },
): Promise<'followed' | 'kept' | 'newer'> {
  const path = inFolder(folder, KEY_CHECK);
  const text = await store.get(path);
  const there = keyCheckThere(text);
  if (typeof there === 'object' && (await keyMatches(key, there))) return 'followed';
  if (how !== 'rule') {
    if ((text ?? null) !== how.was) return 'newer';
    await store.put(path, checkText);
    return 'followed';
  }
  const own = await onlyOwnFiles(store, folder, machineId);
  if (!own) {
    if (there !== 'none' || isUnknown(await sealedThere(store, folder, key))) return 'kept';
  }
  // One that cannot be read here is never taken for none: only a place with nothing but
  // this device's files gets the new one, and that check goes aside with them.
  if (own) await moveOwnAside(store, folder, machineId, now, there === 'unreadable');
  // Looking around takes a while: another device may have set it up since.
  const before = own && there === 'unreadable' ? undefined : text;
  if ((await store.get(path)) !== before) return 'kept';
  await store.put(path, checkText);
  return 'followed';
}

/**
 * After the key changed, the other connected places follow by the rule (`followPlace`), the
 * Tab-Bat server too. Returns those that keep another key, to be reported. `settled` is told
 * each one that is done with; one not reachable is still to be done.
 */
export async function rekeyTargets<T extends string>(
  key: CryptoKey,
  checkText: string,
  places: readonly OtherPlace<T>[],
  {
    folder,
    machineId,
    now,
    settled,
  }: {
    folder: string;
    machineId: string | null | undefined;
    now?: number;
    settled?: (target: T) => Promise<void>;
  },
): Promise<T[]> {
  const otherKey: T[] = [];
  for (const place of places) {
    try {
      const store = await place.store();
      if (!store) continue;
      const result = await followPlace(key, checkText, 'rule', store, {
        folder: place.folder ?? folder,
        machineId,
        now: now ?? Date.now(),
      });
      if (result !== 'followed') otherKey.push(place.target);
      await settled?.(place.target);
    } catch {
      // ignore: not reachable right now: the next round that reaches it goes on with it.
    }
  }
  return otherKey;
}
