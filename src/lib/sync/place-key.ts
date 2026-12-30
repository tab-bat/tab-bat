/**
 * What a storage location needs from this device's key when it is connected: whether this
 * device makes the key, uses its own, or has to be given the key of the storage location
 * first. Decided from what was read, without reading or writing anything; the reading is in
 * `connect.ts` and in the server's settings, the words for each state are here too.
 */
import { t } from '../i18n';
import type { KeyCheck } from './format';

export type PlaceKeyState =
  /** No key check there and no key here: nobody encrypted it yet, this device makes the key. */
  | 'empty'
  /** The key here fits the key check there, or there is none yet and it gets this one. */
  | 'fits'
  /**
   * Another key check, but only this device's own files (a reinstall, an old key): they go
   * aside and the storage location takes the key here.
   */
  | 'own'
  /** A key check there and no key here: other devices use it encrypted. Its key is needed. */
  | 'in-use'
  /** A key check there that the key here does not fit, with other devices' files in it. */
  | 'other-key'
  /**
   * No key check there, but encrypted files that the key here does not open: the check is
   * missing (not arrived yet, deleted), and which key it needs is not known. Never 'empty'.
   */
  | 'unknown';

export interface PlaceKeyFacts {
  /** Whether the storage location has a key check. */
  check: boolean;
  /** Whether this device has a key of the kind chosen, set up and not asked to be replaced. */
  keyHere: boolean;
  /** Whether that key fits the key check there (false without either). */
  fits: boolean;
  /** Whether the storage location holds only this device's own files (`onlyOwnFiles`). */
  onlyOwn: boolean;
  /**
   * Without a key check: whether there are encrypted files all the same that the key here does
   * not open (`sealedThere`, `isUnknown`).
   */
  sealedOther: boolean;
}

/**
 * The state of a storage location for this device's key. Only 'empty', 'fits' and 'own'
 * let this device write there; the others need the key of the storage location first,
 * so that no key check is written over another one and nothing is sealed with a key the
 * other devices do not have.
 */
export function placeKeyState(facts: PlaceKeyFacts): PlaceKeyState {
  if (!facts.check) {
    if (facts.sealedOther && !facts.onlyOwn) return 'unknown';
    if (!facts.keyHere) return 'empty';
    return facts.sealedOther ? 'own' : 'fits';
  }
  if (!facts.keyHere) return 'in-use';
  if (facts.fits) return 'fits';
  return facts.onlyOwn ? 'own' : 'other-key';
}

/**
 * What to say when a storage location needs its key: it is in use (and with which kind of
 * key), where that key is found on another device, and whether a device that has it can
 * confirm this one instead (`join`: offered where joining works).
 */
export function placeKeyText(
  state: 'in-use' | 'other-key',
  kind: KeyCheck['kind'],
  join: boolean,
): string {
  const text = state === 'in-use' ? t.options.placeInUse : t.options.placeOtherKey;
  return text(kind === 'passphrase', join);
}
