/**
 * "Create a new key for all devices …": a new key in every storage location of this device, in
 * an order that can be stopped anywhere. Taken out of the settings page so that it can be
 * tested; the page asks first, keeps the key (`keep`) and shows it.
 *
 * 1. Every storage location is opened and written to: what its key check says goes aside (it
 *    also holds the salt of a passphrase, without which older backups would not open any more).
 *    One that fails ends it: nothing has changed anywhere.
 * 2. The key is kept here, with the storage locations that still have to follow it.
 * 3. Each gets the new key check. One that fails now does not stop the others; it is followed
 *    up by the next round that reaches it (`followPlace`), as after a page closed in between.
 */
import {
  ASIDE_FOLDER,
  followPlace,
  inFolder,
  KEY_CHECK,
  tidyAside,
  type OtherPlace,
} from './connect';
import { generateKey, makeKeyCheck } from './format';
import type { FollowPlace, KeyFollow } from './keystore';
import type { SyncStore } from './store';

export interface NewKeyOptions {
  folder: string;
  machineId: string | null | undefined;
  now: number;
  /** Keeps the key here, before any storage location has it, and shows it. */
  keep: (made: {
    key: CryptoKey;
    code: string;
    checkText: string;
    follow: KeyFollow;
  }) => Promise<void>;
  /** A storage location is done with (it has the new key, or a newer one from elsewhere). */
  settled: (target: FollowPlace, checkText: string) => Promise<void>;
}

export type NewKeyResult =
  /** Nothing changed: this storage location could not be opened or written. */
  | { status: 'stopped'; target: FollowPlace; error: unknown }
  | {
      status: 'made';
      /** Not reached any more: they get the key with the next round that reaches them. */
      later: FollowPlace[];
      /** Given another key by another device in the meantime: that one counts there. */
      newer: FollowPlace[];
    };

export async function newKeyForAll(
  places: readonly OtherPlace<FollowPlace>[],
  { folder, machineId, now, keep, settled }: NewKeyOptions,
): Promise<NewKeyResult> {
  const ready: { target: FollowPlace; store: SyncStore; folder: string; was: string | null }[] = [];
  for (const place of places) {
    const at = place.folder ?? folder;
    try {
      const store = await place.store();
      if (!store) throw new Error('no-place');
      const text = await store.get(inFolder(at, KEY_CHECK));
      const aside = inFolder(at, `${ASIDE_FOLDER}/${machineId || 'device'}--${now}`);
      await store.makeFolders(aside);
      await store.put(`${aside}/${KEY_CHECK}`, text ?? '');
      await tidyAside(store, at, now);
      ready.push({ target: place.target, store, folder: at, was: text ?? null });
    } catch (error) {
      return { status: 'stopped', target: place.target, error };
    }
  }
  const { key, code } = await generateKey();
  const checkText = JSON.stringify(await makeKeyCheck(key, 'code'));
  const follow: KeyFollow = {};
  for (const { target, was } of ready) follow[target] = { was };
  await keep({ key, code, checkText, follow });
  const later: FollowPlace[] = [];
  const newer: FollowPlace[] = [];
  for (const { target, store, folder: at, was } of ready) {
    try {
      const options = { folder: at, machineId, now };
      const result = await followPlace(key, checkText, { was }, store, options);
      if (result === 'newer') newer.push(target);
      await settled(target, checkText);
    } catch {
      // ignore: not reached any more: named to the user, and the next round goes on with it.
      later.push(target);
    }
  }
  return { status: 'made', later, newer };
}
