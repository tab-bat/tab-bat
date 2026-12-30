import { describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../lists/event-log';
import { keyStillFits, placeKeyProblem } from '../background/sync-round';
import { t } from '../i18n';
import {
  generateKey,
  keyFromPassphrase,
  keyMatches,
  makeKeyCheck,
  openText,
  sealText,
} from './format';
import { HOSTILE } from '../test/hostile';
import { placeKeyText } from './place-key';
import {
  checkFromPlaces,
  connectTarget,
  encryptionOf,
  fittingCheck,
  followPlace,
  keyCheckThere,
  keyFromEntry,
  moveOwnAside,
  onlyOwnFiles,
  parseKeyCheck,
  placeKeyFromEntry,
  plainConnectMeets,
  rekeyTargets,
  setKeyCheckAside,
  type ConnectOptions,
} from './connect';

const ME = 'me-1';
const OTHER = 'other-2';
const F = 'Tab-Bat';
const noEntry = { code: '', passphrase: '', passphraseAgain: '' };

async function newKey() {
  const { key, code } = await generateKey();
  return { key, code, check: JSON.stringify(await makeKeyCheck(key, 'code')) };
}

const options = (more: Partial<ConnectOptions> = {}): ConnectOptions => ({
  folder: F,
  encryption: 'key',
  machineId: ME,
  entered: noEntry,
  keep: () => Promise.resolve(true),
  now: 1000,
  ...more,
});

describe('onlyOwnFiles (the current folder layout)', () => {
  it('counts an empty place, the key check, settings and `_` folders as own', async () => {
    const store = new MemoryStore();
    expect(await onlyOwnFiles(store, F, ME)).toBe(true);
    await store.put(`${F}/keycheck.json`, '{}');
    await store.put(`${F}/settings.json`, '{}');
    await store.put(`${F}/_join/x/request.json`, '{}');
    await store.put(`${F}/_removed/old/state.json`, '{}');
    expect(await onlyOwnFiles(store, F, ME)).toBe(true);
  });

  it("counts this device's backups, note and old folder as own", async () => {
    const store = new MemoryStore();
    await store.put(`${F}/backups/${ME}/1.json`, 'x');
    await store.put(`${F}/devices/${ME}.json`, 'x');
    await store.put(`${F}/${ME}/state.json`, 'x');
    expect(await onlyOwnFiles(store, F, ME)).toBe(true);
  });

  it("does not count another device's backups or note", async () => {
    const backups = new MemoryStore();
    await backups.put(`${F}/backups/${ME}/1.json`, 'x');
    await backups.put(`${F}/backups/${OTHER}/1.json`, 'x');
    expect(await onlyOwnFiles(backups, F, ME)).toBe(false);
    const devices = new MemoryStore();
    await devices.put(`${F}/devices/${OTHER}.json`, 'x');
    expect(await onlyOwnFiles(devices, F, ME)).toBe(false);
  });

  it('never counts a place with lists as own, not even lists only this device wrote', async () => {
    const store = new MemoryStore();
    await store.put(`${F}/lists/L1/events/${ME}/0000000001.json`, 'x');
    expect(await onlyOwnFiles(store, F, ME)).toBe(false);
  });

  it('does not count an unknown folder, or anything without a device id', async () => {
    const store = new MemoryStore();
    await store.put(`${F}/somewhere/file.json`, 'x');
    expect(await onlyOwnFiles(store, F, ME)).toBe(false);
    const backups = new MemoryStore();
    await backups.put(`${F}/backups/${ME}/1.json`, 'x');
    expect(await onlyOwnFiles(backups, F, undefined)).toBe(false);
  });
});

describe('moveOwnAside', () => {
  it('moves everything but the key check and `_` folders into _removed', async () => {
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, 'check');
    await store.put(`${F}/settings.json`, 's');
    await store.put(`${F}/backups/${ME}/1.json`, 'b');
    await store.put(`${F}/devices/${ME}.json`, 'd');
    await store.put(`${F}/_join/x/request.json`, 'j');
    const aside = await moveOwnAside(store, F, ME, 42);
    expect(aside).toBe(`${F}/_removed/${ME}--42`);
    expect([...store.files.keys()].sort()).toEqual(
      [
        `${F}/_removed/${ME}--42/backups/${ME}/1.json`,
        `${F}/_removed/${ME}--42/devices/${ME}.json`,
        `${F}/_removed/${ME}--42/settings.json`,
        `${F}/_join/x/request.json`,
        `${F}/keycheck.json`,
      ].sort(),
    );
  });

  it('tidies up what was put aside more than 30 days ago', async () => {
    const store = new MemoryStore();
    const DAY = 24 * 60 * 60 * 1000;
    const now = 100 * DAY;
    await store.put(`${F}/settings.json`, 's');
    await store.put(`${F}/_removed/${ME}--${now - 40 * DAY}/old.json`, 'o');
    await store.put(`${F}/_removed/${ME}--${now - 5 * DAY}/recent.json`, 'r');
    await store.put(`${F}/_removed/no-time/state.json`, 'y');
    await moveOwnAside(store, F, ME, now);
    const left = [...store.files.keys()].sort();
    expect(left).toEqual(
      [
        `${F}/_removed/${ME}--${now}/settings.json`,
        `${F}/_removed/${ME}--${now - 5 * DAY}/recent.json`,
        // Without a time it is not ours to judge: it stays.
        `${F}/_removed/no-time/state.json`,
      ].sort(),
    );
  });

  it('does nothing in a place without files of its own', async () => {
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, 'check');
    expect(await moveOwnAside(store, F, ME, 1)).toBeUndefined();
    expect([...store.files.keys()]).toEqual([`${F}/keycheck.json`]);
  });
});

describe('connectTarget', () => {
  it('uses no key without encryption', async () => {
    const store = new MemoryStore();
    expect(await connectTarget(store, options({ encryption: 'none' }))).toEqual({
      status: 'plain',
    });
    expect(store.files.size).toBe(0);
  });

  // Was a bug (#186): "None" chosen on a device whose storage location others use with a key
  // was answered 'plain' without looking, and plain text was written next to their files.
  it('without encryption, a place encrypted by other devices: its key asked for, nothing written', async () => {
    for (const kind of ['code', 'passphrase'] as const) {
      const there = await newKey();
      const check =
        kind === 'code'
          ? there.check
          : JSON.stringify(
              await makeKeyCheck(
                await keyFromPassphrase('a long passphrase', new Uint8Array(16)),
                'passphrase',
                new Uint8Array(16),
              ),
            );
      const store = new MemoryStore();
      await store.put(`${F}/keycheck.json`, check);
      await store.put(`${F}/devices/${OTHER}.json`, 'note');
      const before = filesOf(store);
      const result = await connectTarget(store, options({ encryption: 'none' }));
      expect(result).toEqual({
        status: 'needs-key',
        error: `${t.options.placeEncryptedNone} ${placeKeyText('in-use', kind, true)}`,
        placeCheck: check,
        placeKind: kind,
      });
      expect(filesOf(store)).toEqual(before);
    }
  });

  it('without encryption, a key check with only this device’s files: they and it go aside', async () => {
    const old = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, old.check);
    await store.put(`${F}/backups/${ME}/1.json`, 'sealed');
    expect(await connectTarget(store, options({ encryption: 'none' }))).toEqual({
      status: 'plain',
      movedAside: `${F}/_removed/${ME}--1000`,
    });
    expect(store.files.has(`${F}/keycheck.json`)).toBe(false);
    expect(store.files.get(`${F}/_removed/${ME}--1000/keycheck.json`)).toBe(old.check);
    expect(store.files.get(`${F}/_removed/${ME}--1000/backups/${ME}/1.json`)).toBe('sealed');
  });

  it('gives an empty place the key of this computer and its check', async () => {
    const here = await newKey();
    const store = new MemoryStore();
    const result = await connectTarget(
      store,
      options({ stored: here.key, storedCheck: here.check }),
    );
    expect(result).toMatchObject({ status: 'ready', key: here.key, changed: false });
    expect(store.files.get(`${F}/keycheck.json`)).toBe(here.check);
  });

  it('makes a new key for an empty place when there is none here', async () => {
    const store = new MemoryStore();
    const result = await connectTarget(store, options());
    if (result.status !== 'ready') throw new Error(result.status);
    expect(result.changed).toBe(true);
    expect(result.newCode).toMatch(/^TBK-/);
    const check = parseKeyCheck(store.files.get(`${F}/keycheck.json`));
    expect(check && (await keyMatches(result.key, check))).toBe(true);
    expect(result.checkText).toBe(store.files.get(`${F}/keycheck.json`));
  });

  it('keeps a place whose check fits the key here as it is', async () => {
    const here = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, here.check);
    await store.put(`${F}/lists/L1/meta.json`, 'x');
    const result = await connectTarget(
      store,
      options({ stored: here.key, storedCheck: here.check }),
    );
    expect(result).toMatchObject({ status: 'ready', key: here.key, changed: false });
    expect(store.files.get(`${F}/lists/L1/meta.json`)).toBe('x');
  });

  it('asks for the key of a place with another key and lists, and offers joining', async () => {
    const here = await newKey();
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    await store.put(`${F}/lists/L1/events/${ME}/0000000001.json`, 'x');
    const result = await connectTarget(
      store,
      options({ stored: here.key, storedCheck: here.check }),
    );
    expect(result).toMatchObject({ status: 'needs-key', placeCheck: there.check });
    expect(store.files.get(`${F}/keycheck.json`)).toBe(there.check);
    expect(store.files.get(`${F}/lists/L1/events/${ME}/0000000001.json`)).toBe('x');
  });

  it("takes the key of the place when it is typed in, the place's check stays", async () => {
    const here = await newKey();
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    await store.put(`${F}/devices/${OTHER}.json`, 'x');
    const result = await connectTarget(
      store,
      options({
        stored: here.key,
        storedCheck: here.check,
        entered: { ...noEntry, code: there.code },
      }),
    );
    if (result.status !== 'ready') throw new Error(result.status);
    expect(result.changed).toBe(true);
    expect(result.checkText).toBe(there.check);
    expect(store.files.get(`${F}/keycheck.json`)).toBe(there.check);
  });

  it('takes over a place with another key that holds only own files, which go aside', async () => {
    const here = await newKey();
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    await store.put(`${F}/backups/${ME}/1.json`, 'old');
    const result = await connectTarget(
      store,
      options({ stored: here.key, storedCheck: here.check }),
    );
    expect(result).toMatchObject({
      status: 'ready',
      key: here.key,
      changed: false,
      movedAside: `${F}/_removed/${ME}--1000`,
    });
    expect(store.files.get(`${F}/keycheck.json`)).toBe(here.check);
    expect(store.files.get(`${F}/_removed/${ME}--1000/backups/${ME}/1.json`)).toBe('old');
  });

  it('says that an empty place got the key made here, not one typed in', async () => {
    const made = await connectTarget(new MemoryStore(), options());
    expect(made).toMatchObject({ status: 'ready', made: true });
    const typed = await newKey();
    const brought = await connectTarget(
      new MemoryStore(),
      options({ entered: { ...noEntry, code: typed.code } }),
    );
    expect(brought.status).toBe('ready');
    expect('made' in brought).toBe(false);
    const passphrase = await connectTarget(
      new MemoryStore(),
      options({
        encryption: 'passphrase',
        entered: { ...noEntry, passphrase: 'long enough', passphraseAgain: 'long enough' },
      }),
    );
    expect(passphrase).toMatchObject({ status: 'ready', made: true });
    expect('newCode' in passphrase).toBe(false);
  });

  /** The files of a place, to show that nothing was written. */
  const filesOf = (store: MemoryStore) => new Map(store.files);

  it('a second device without a key: asks for the key of a place in use, writes nothing', async () => {
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    await store.put(`${F}/devices/${OTHER}.json`, 'note');
    const before = filesOf(store);
    const result = await connectTarget(store, options());
    expect(result).toEqual({
      status: 'needs-key',
      error: placeKeyText('in-use', 'code', true),
      placeCheck: there.check,
      placeKind: 'code',
    });
    expect(filesOf(store)).toEqual(before);
  });

  it('in use with another key than the one here: says so, writes nothing', async () => {
    const here = await newKey();
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    await store.put(`${F}/devices/${OTHER}.json`, 'note');
    const before = filesOf(store);
    const result = await connectTarget(
      store,
      options({ stored: here.key, storedCheck: here.check }),
    );
    expect(result).toMatchObject({
      status: 'needs-key',
      error: placeKeyText('other-key', 'code', true),
    });
    expect(filesOf(store)).toEqual(before);
  });

  /** Key check files that are there but cannot be read here, the empty one too (#197). */
  const unreadableChecks = () =>
    [
      '',
      ' \n',
      '{"kind":"hardware","check":"x","iv":"y"}',
      '{ cut off',
      ...HOSTILE.filter((hostile) => !hostile.notJson).map((hostile) =>
        JSON.stringify(hostile.value),
      ),
    ].filter((text) => !parseKeyCheck(text));

  // Was a bug (#190): a key check there but not readable here counted as none, and a new key
  // check was written over the one the other devices' key belongs to. And again (#197) for an
  // empty file, which still counted as none: a new key made and written over it, or plain text
  // from a device without encryption.
  it('a key check that cannot be read, with other devices’ files: unknown, nothing written', async () => {
    const here = await newKey();
    const unreadable = unreadableChecks();
    expect(unreadable).toContain('');
    expect(unreadable.length).toBeGreaterThan(10);
    for (const text of unreadable) {
      for (const stored of [
        {},
        { stored: here.key, storedCheck: here.check },
        { encryption: 'none' as const },
        { encryption: 'passphrase' as const },
      ]) {
        const store = new MemoryStore();
        await store.put(`${F}/keycheck.json`, text);
        await store.put(`${F}/devices/${OTHER}.json`, 'note');
        await store.put(`${F}/lists/L1/events/${OTHER}/0000000001.json`, 'x');
        const before = filesOf(store);
        const result = await connectTarget(store, options(stored));
        expect(result).toEqual({ status: 'unreadable', error: t.options.placeCheckUnreadable });
        expect(filesOf(store)).toEqual(before);
      }
    }
  });

  it('a key check that cannot be read, with only this device’s files: they and it go aside', async () => {
    const here = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, '{ cut off');
    await store.put(`${F}/backups/${ME}/1.json`, 'old');
    const result = await connectTarget(
      store,
      options({ stored: here.key, storedCheck: here.check }),
    );
    expect(result).toMatchObject({ status: 'ready', key: here.key });
    expect(store.files.get(`${F}/keycheck.json`)).toBe(here.check);
    expect(store.files.get(`${F}/_removed/${ME}--1000/keycheck.json`)).toBe('{ cut off');
    expect(store.files.get(`${F}/_removed/${ME}--1000/backups/${ME}/1.json`)).toBe('old');
  });

  it('a wrong key typed: refused, with where the right one is; nothing written', async () => {
    const there = await newKey();
    const wrong = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    const before = filesOf(store);
    const result = await connectTarget(
      store,
      options({ entered: { ...noEntry, code: wrong.code } }),
    );
    expect(result).toMatchObject({
      status: 'needs-key',
      error: `${t.options.syncWrongKey} ${t.options.keyWhere}`,
    });
    // Not a key at all (a typo) is refused the same way.
    const typo = await connectTarget(store, options({ entered: { ...noEntry, code: 'TBK-1' } }));
    expect(typo).toMatchObject({ status: 'needs-key', error: expect.stringContaining('fit') });
    expect(filesOf(store)).toEqual(before);
  });

  it('the right key of a place in use: taken, its key check stays, nothing written', async () => {
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    const before = filesOf(store);
    const result = await connectTarget(
      store,
      options({ entered: { ...noEntry, code: there.code } }),
    );
    expect(result).toMatchObject({ status: 'ready', checkText: there.check, changed: true });
    expect(filesOf(store)).toEqual(before);
  });

  it('a place with a passphrase while a key is chosen: asks for its passphrase', async () => {
    const salt = new Uint8Array(16);
    const key = await keyFromPassphrase('the right one', salt);
    const check = JSON.stringify(await makeKeyCheck(key, 'passphrase', salt));
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, check);
    const before = filesOf(store);
    expect(await connectTarget(store, options())).toMatchObject({
      status: 'needs-key',
      error: placeKeyText('in-use', 'passphrase', true),
      placeKind: 'passphrase',
    });
    const passphrase = (typed: string) =>
      connectTarget(
        store,
        options({ encryption: 'passphrase', entered: { ...noEntry, passphrase: typed } }),
      );
    expect(await passphrase('')).toMatchObject({
      error: placeKeyText('in-use', 'passphrase', true),
    });
    // No key to show for a passphrase: the error says only that it does not fit.
    expect(await passphrase('a wrong one')).toMatchObject({ error: t.options.syncWrongKey });
    expect(await passphrase('the right one')).toMatchObject({ status: 'ready' });
    expect(filesOf(store)).toEqual(before);
  });

  it('says what is wrong with a typed key', async () => {
    const there = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/keycheck.json`, there.check);
    const wrong = await newKey();
    const result = await connectTarget(
      store,
      options({ entered: { ...noEntry, code: wrong.code } }),
    );
    expect(result.status).toBe('needs-key');
    expect(result.status === 'needs-key' && result.error).toBeTruthy();
  });
});

describe('a key check from a storage location', () => {
  const check = { format: 'x', version: 1, kind: 'passphrase', salt: 'AAAA', iv: 'i', check: 'c' };
  const parse = (value: unknown) => parseKeyCheck(JSON.stringify(value));

  it('what the file says: none only when it is not there; empty or not sensible is unreadable', () => {
    expect(keyCheckThere(undefined)).toBe('none');
    expect(keyCheckThere(JSON.stringify(check))).toEqual(check);
    for (const text of ['', ' ', '\n', 'null', '{}', '{ cut off']) {
      expect(keyCheckThere(text)).toBe('unreadable');
    }
  });

  it('with a sensible number of rounds and a salt', () => {
    expect(parse({ ...check, rounds: 600_000 })).toEqual({ ...check, rounds: 600_000 });
    expect(parse({ ...check, rounds: 100_000 })).toEqual({ ...check, rounds: 100_000 });
    expect(parse(check)).toEqual(check);
  });

  it('a huge number of rounds (it would hang the passphrase check) or a wrong shape is none', () => {
    // Too few rounds would make a passphrase cheap to guess.
    for (const rounds of [1e12, 10_000_001, 0, -5, 1.5, 1, 99_999, '600000', null]) {
      expect(parse({ ...check, rounds }), String(rounds)).toBeUndefined();
    }
    expect(parse({ ...check, salt: 5 })).toBeUndefined();
    expect(parse({ ...check, salt: 'A'.repeat(5000) })).toBeUndefined();
    expect(parse({ ...check, kind: 'other' })).toBeUndefined();
    expect(parse({ ...check, iv: undefined })).toBeUndefined();
    expect(parse([check])).toBeUndefined();
    expect(parseKeyCheck('{')).toBeUndefined();
    expect(parseKeyCheck(undefined)).toBeUndefined();
  });
});

describe('keyFromEntry', () => {
  it('refuses a passphrase for a place set up with a recovery code', async () => {
    const there = await newKey();
    const result = await keyFromEntry(parseKeyCheck(there.check), 'passphrase', noEntry);
    expect('error' in result).toBe(true);
  });

  it('wants a new passphrase twice and long enough', async () => {
    expect(
      'error' in
        (await keyFromEntry(undefined, 'passphrase', {
          ...noEntry,
          passphrase: 'short',
          passphraseAgain: 'short',
        })),
    ).toBe(true);
    expect(
      'error' in
        (await keyFromEntry(undefined, 'passphrase', {
          ...noEntry,
          passphrase: 'long enough',
          passphraseAgain: 'long enougj',
        })),
    ).toBe(true);
  });
});

describe('rekeyTargets and checkFromPlaces', () => {
  it('gives own places the new check and reports one with other devices and another key', async () => {
    const old = await newKey();
    const next = await newKey();
    const own = new MemoryStore();
    await own.put(`${F}/keycheck.json`, old.check);
    await own.put(`${F}/devices/${ME}.json`, 'old');
    const shared = new MemoryStore();
    await shared.put(`${F}/keycheck.json`, old.check);
    await shared.put(`${F}/devices/${OTHER}.json`, 'theirs');
    const empty = new MemoryStore();
    const fitting = new MemoryStore();
    await fitting.put(`${F}/keycheck.json`, next.check);
    await fitting.put(`${F}/lists/L1/meta.json`, 'x');
    const reported = await rekeyTargets(
      next.key,
      next.check,
      [
        { target: 'local', store: async () => own },
        { target: 'webdav', store: async () => shared },
        { target: 'empty', store: async () => empty },
        { target: 'fitting', store: async () => fitting },
        {
          target: 'gone',
          store: () => Promise.reject(new Error('not reachable')),
        },
      ],
      { folder: F, machineId: ME, now: 7 },
    );
    expect(reported).toEqual(['webdav']);
    expect(own.files.get(`${F}/keycheck.json`)).toBe(next.check);
    expect(own.files.get(`${F}/_removed/${ME}--7/devices/${ME}.json`)).toBe('old');
    expect(shared.files.get(`${F}/keycheck.json`)).toBe(old.check);
    expect(shared.files.get(`${F}/devices/${OTHER}.json`)).toBe('theirs');
    expect(empty.files.get(`${F}/keycheck.json`)).toBe(next.check);
    expect(fitting.files.get(`${F}/lists/L1/meta.json`)).toBe('x');
  });

  // An empty one too (#197): it was taken for none and written over.
  it('a key check that cannot be read: kept where others’ files are, set aside where only own ones', async () => {
    const next = await newKey();
    for (const unreadable of ['{ cut off', '']) {
      const shared = new MemoryStore();
      await shared.put(`${F}/keycheck.json`, unreadable);
      await shared.put(`${F}/devices/${OTHER}.json`, 'theirs');
      const own = new MemoryStore();
      await own.put(`${F}/keycheck.json`, unreadable);
      await own.put(`${F}/devices/${ME}.json`, 'old');
      const reported = await rekeyTargets(
        next.key,
        next.check,
        [
          { target: 'webdav', store: async () => shared },
          { target: 'local', store: async () => own },
        ],
        { folder: F, machineId: ME, now: 7 },
      );
      expect(reported).toEqual(['webdav']);
      expect(shared.files.get(`${F}/keycheck.json`)).toBe(unreadable);
      expect(own.files.get(`${F}/keycheck.json`)).toBe(next.check);
      expect(own.files.get(`${F}/_removed/${ME}--7/keycheck.json`)).toBe(unreadable);
    }
  });

  it('finds the key check of this key in another place', async () => {
    const here = await newKey();
    const other = await newKey();
    const a = new MemoryStore();
    await a.put(`${F}/keycheck.json`, other.check);
    const b = new MemoryStore();
    await b.put(`${F}/keycheck.json`, here.check);
    const places = [
      { target: 'a', store: async () => a },
      { target: 'b', store: async () => b },
    ];
    expect(await checkFromPlaces(here.key, places, F)).toBe(here.check);
    expect(await checkFromPlaces((await newKey()).key, places, F)).toBeUndefined();
  });
});

/**
 * A Tab-Bat server's files, with its rules (server/src/server.ts): a move only below one top
 * folder, no removing a top folder (a single file at the root, yes: `root-files`); its files
 * lie at its root.
 */
class FakeServer extends MemoryStore {
  override async move(from: string, to: string) {
    const root = (path: string) => path.split('/')[0];
    if (!from.includes('/') || !to.includes('/') || root(from) !== root(to)) {
      throw new Error('POST /v1/move: 400');
    }
    await super.move(from, to);
  }
  override async delete(path: string) {
    if (!path.includes('/')) {
      if (!this.files.has(path)) throw new Error(`DELETE ${path}: 400`);
      this.files.delete(path);
      return;
    }
    await super.delete(path);
  }
}

describe('what connecting with None would meet (plainConnectMeets)', () => {
  it('plain without a key check or with only own files; else the key check, or unreadable; nothing written', async () => {
    const there = await newKey();
    expect(await plainConnectMeets(new MemoryStore(), F, ME)).toBe('plain');
    const own = new MemoryStore();
    await own.put(`${F}/keycheck.json`, there.check);
    await own.put(`${F}/backups/${ME}/1.json`, 'mine');
    expect(await plainConnectMeets(own, F, ME)).toBe('plain');
    const inUse = new MemoryStore();
    await inUse.put(`${F}/keycheck.json`, there.check);
    await inUse.put(`${F}/devices/${OTHER}.json`, 'theirs');
    expect(await plainConnectMeets(inUse, F, ME)).toEqual(parseKeyCheck(there.check));
    const empty = new MemoryStore();
    await empty.put(`${F}/keycheck.json`, '');
    await empty.put(`${F}/devices/${OTHER}.json`, 'theirs');
    const before = new Map(empty.files);
    expect(await plainConnectMeets(empty, F, ME)).toBe('unreadable');
    expect(empty.files).toEqual(before);
    // As connecting would answer.
    expect(await connectTarget(empty, options({ encryption: 'none' }))).toMatchObject({
      status: 'unreadable',
    });
    expect(await connectTarget(inUse, options({ encryption: 'none' }))).toMatchObject({
      status: 'needs-key',
    });
  });
});

describe('a storage location used without encryption again (setKeyCheckAside)', () => {
  /** What 1.0.0 left: a key check no device has the key for, and plain files of two devices. */
  async function leftBy100(store: MemoryStore, folder: string) {
    const old = await newKey();
    const at = (name: string) => (folder ? `${folder}/${name}` : name);
    await store.put(at('keycheck.json'), old.check);
    await store.put(at(`devices/${ME}.json`), '{}');
    await store.put(at(`devices/${OTHER}.json`), '{}');
    await store.put(at(`lists/L1/events/${OTHER}/0000000001.json`), '{}');
    await store.put(at(`backups/${ME}/1.json`), '{}');
    return old;
  }

  it('without the step a device set to None is asked for the key; after it, only the key check went aside and it connects plain', async () => {
    for (const [store, folder] of [
      [new MemoryStore(), F],
      [new FakeServer(), ''],
    ] as const) {
      const old = await leftBy100(store, folder);
      const plain = options({ folder, encryption: 'none' });
      expect(await connectTarget(store, plain)).toMatchObject({ status: 'needs-key' });
      const before = new Map(store.files);
      const checkPath = folder ? `${folder}/keycheck.json` : 'keycheck.json';
      const aside = await setKeyCheckAside(store, folder, ME, 5);
      expect(aside).toBe(folder ? `${folder}/_removed/${ME}--5` : `_removed/${ME}--5`);
      // Only the key check moved: every list, note and backup is where it was.
      const expected = new Map(before);
      expected.delete(checkPath);
      expected.set(`${aside}/keycheck.json`, old.check);
      expect(store.files).toEqual(expected);
      expect(await connectTarget(store, plain)).toEqual({ status: 'plain' });
      // Nothing left to set aside the next time.
      expect(await setKeyCheckAside(store, folder, ME, 6)).toBeUndefined();
    }
  });

  it('an older Tab-Bat server that cannot remove a file at its root: the key check stays', async () => {
    class OlderServer extends FakeServer {
      override async delete(path: string) {
        if (!path.includes('/')) throw new Error(`DELETE ${path}: 400`);
        await super.delete(path);
      }
    }
    const server = new OlderServer();
    const old = await leftBy100(server, '');
    await expect(setKeyCheckAside(server, '', ME, 5)).rejects.toThrow('400');
    expect(server.files.get('keycheck.json')).toBe(old.check);
  });
});

describe('a new key and the Tab-Bat server', () => {
  const checks = (text: string) => ({ load: async () => text, save: async () => undefined });

  it('re-keys a server with only this device’s files; it is usable with the new key', async () => {
    const old = await newKey();
    const next = await newKey();
    const server = new FakeServer();
    await server.put('keycheck.json', old.check);
    await server.put(`backups/${ME}/1.json`, 'backup');
    await server.put(`devices/${ME}.json`, 'note');
    await server.put('_join/x/request.json', 'join');
    // Before: the round stops at the server with the new key.
    expect(await keyStillFits(server, '', next.key, checks(next.check))).toBe(false);
    const reported = await rekeyTargets(
      next.key,
      next.check,
      [{ target: 'server', folder: '', store: async () => server }],
      { folder: F, machineId: ME, now: 7 },
    );
    expect(reported).toEqual([]);
    expect(server.files.get('keycheck.json')).toBe(next.check);
    // Its old files went aside, as in a folder, not deleted.
    expect([...server.files.keys()].sort()).toEqual(
      [
        `_removed/${ME}--7/backups/${ME}/1.json`,
        `_removed/${ME}--7/devices/${ME}.json`,
        '_join/x/request.json',
        'keycheck.json',
      ].sort(),
    );
    expect(server.files.get(`_removed/${ME}--7/backups/${ME}/1.json`)).toBe('backup');
    expect(await keyStillFits(server, '', next.key, checks(next.check))).toBe(true);
    // The device's next round on it finds nothing of its own any more to set aside.
    expect(await onlyOwnFiles(server, '', ME)).toBe(true);
  });

  it('gives a server without a key check the new one', async () => {
    const next = await newKey();
    const server = new FakeServer();
    expect(
      await rekeyTargets(
        next.key,
        next.check,
        [{ target: 'server', folder: '', store: async () => server }],
        {
          folder: F,
          machineId: ME,
        },
      ),
    ).toEqual([]);
    expect(server.files.get('keycheck.json')).toBe(next.check);
  });

  it('leaves a server with lists or other devices alone and reports it', async () => {
    const old = await newKey();
    const next = await newKey();
    const withList = new FakeServer();
    await withList.put('keycheck.json', old.check);
    await withList.put('lists/L1/meta.json', 'x');
    const withOther = new FakeServer();
    await withOther.put('keycheck.json', old.check);
    await withOther.put(`backups/${OTHER}/1.json`, 'theirs');
    for (const server of [withList, withOther]) {
      const before = new Map(server.files);
      expect(
        await rekeyTargets(
          next.key,
          next.check,
          [{ target: 'server', folder: '', store: async () => server }],
          { folder: F, machineId: ME, now: 7 },
        ),
      ).toEqual(['server']);
      expect(server.files).toEqual(before);
    }
  });

  it('finds this key’s check on the server, at its root', async () => {
    const here = await newKey();
    const server = new FakeServer();
    await server.put('keycheck.json', here.check);
    expect(
      await checkFromPlaces(
        here.key,
        [{ target: 'server', folder: '', store: async () => server }],
        F,
      ),
    ).toBe(here.check);
  });
});

describe("taking the Tab-Bat server's key in its section", () => {
  async function passphraseCheck(passphrase: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await keyFromPassphrase(passphrase, salt);
    return { key, check: JSON.stringify(await makeKeyCheck(key, 'passphrase', salt)) };
  }

  it('asks for the kind of key the server uses, a passphrase too', async () => {
    const there = await passphraseCheck('their passphrase');
    const check = parseKeyCheck(there.check)!;
    const encryption = encryptionOf(check.kind);
    expect(encryption).toBe('passphrase');
    expect(encryptionOf('code')).toBe('key');
    const typed = (passphrase: string) =>
      placeKeyFromEntry(check, 'in-use', encryption, { ...noEntry, passphrase }, false);
    expect(await typed('')).toEqual({ error: placeKeyText('in-use', 'passphrase', false) });
    // No key to show for a passphrase: only that it does not fit.
    expect(await typed('not theirs at all')).toEqual({ error: t.options.syncWrongKey });
    const right = await typed('their passphrase');
    expect('key' in right && (await keyMatches(right.key, check))).toBe(true);
    // A generated key typed where the server uses a passphrase: what it is, and no key.
    const asCode = await placeKeyFromEntry(
      check,
      'other-key',
      'key',
      { ...noEntry, code: (await newKey()).code },
      false,
    );
    expect(asCode).toEqual({ error: placeKeyText('other-key', 'passphrase', false) });
  });

  it('a wrong generated key says where the right one is', async () => {
    const there = await newKey();
    const check = parseKeyCheck(there.check)!;
    const wrong = await placeKeyFromEntry(
      check,
      'other-key',
      'key',
      { ...noEntry, code: (await newKey()).code },
      false,
    );
    expect(wrong).toEqual({ error: `${t.options.syncWrongKey} ${t.options.keyWhere}` });
    const right = await placeKeyFromEntry(
      check,
      'other-key',
      'key',
      { ...noEntry, code: there.code },
      false,
    );
    expect('key' in right).toBe(true);
  });

  it('the other places follow the server key: own files aside, others keep theirs', async () => {
    const old = await newKey();
    const server = new FakeServer();
    const there = await passphraseCheck('the server passphrase');
    await server.put('keycheck.json', there.check);
    await server.put(`devices/${OTHER}.json`, 'theirs');
    const serverBefore = new Map(server.files);
    // A folder with only this device's files and its old key; WebDAV with another device's.
    const folder = new MemoryStore();
    await folder.put(`${F}/keycheck.json`, old.check);
    await folder.put(`${F}/backups/${ME}/1.json`, 'backup');
    const webdav = new MemoryStore();
    await webdav.put(`${F}/keycheck.json`, old.check);
    await webdav.put(`${F}/devices/${OTHER}.json`, 'theirs');
    const webdavBefore = new Map(webdav.files);

    const check = parseKeyCheck(server.files.get('keycheck.json'))!;
    const taken = await placeKeyFromEntry(
      check,
      'other-key',
      encryptionOf(check.kind),
      { ...noEntry, passphrase: 'the server passphrase' },
      false,
    );
    if (!('key' in taken)) throw new Error('not taken');
    const reported = await rekeyTargets(
      taken.key,
      there.check,
      [
        { target: 'local', store: async () => folder },
        { target: 'webdav', store: async () => webdav },
      ],
      { folder: F, machineId: ME, now: 7 },
    );
    expect(reported).toEqual(['webdav']);
    // The folder takes the server's key; its old files are set aside, not deleted.
    expect(folder.files.get(`${F}/keycheck.json`)).toBe(there.check);
    expect(folder.files.get(`${F}/_removed/${ME}--7/backups/${ME}/1.json`)).toBe('backup');
    const checks = (text: string) => ({ load: async () => text, save: async () => undefined });
    expect(await keyStillFits(folder, F, taken.key, checks(there.check))).toBe(true);
    // WebDAV keeps its key and its files; the server is not written to at all.
    expect(webdav.files).toEqual(webdavBefore);
    expect(server.files).toEqual(serverBefore);
  });
});

describe('encrypted files without a key check (its file is missing)', () => {
  /** A place in use by another device, encrypted, its key check lost. */
  async function without(kind: 'folder' | 'server') {
    const its = await newKey();
    const store = kind === 'folder' ? new MemoryStore() : new FakeServer();
    const folder = kind === 'folder' ? F : '';
    const at = (name: string) => (folder ? `${folder}/${name}` : name);
    await store.put(
      at(`devices/${OTHER}.json`),
      await sealText(its.key, '{}', `presence|${OTHER}`),
    );
    await store.put(at('lists/L1/meta.json'), await sealText(its.key, '{}', 'meta|L1'));
    return { its, store, folder, at, before: new Map(store.files) };
  }

  describe.each(['folder', 'server'] as const)('%s', (kind) => {
    it('not empty: no key is made, nothing is written or kept', async () => {
      const { store, folder, before } = await without(kind);
      const own = await newKey();
      const keep = vi.fn(() => Promise.resolve(true));
      for (const more of [
        {},
        { stored: own.key, storedCheck: own.check },
        { encryption: 'none' as const },
        { encryption: 'passphrase' as const, entered: { ...noEntry, passphrase: 'long enough x' } },
      ]) {
        const result = await connectTarget(store, options({ folder, keep, ...more }));
        expect(result).toEqual({ status: 'unknown', error: t.options.placeCheckMissing });
      }
      expect(keep).not.toHaveBeenCalled();
      expect(store.files).toEqual(before);
      expect(await plainConnectMeets(store, folder, ME)).toBe('unknown');
    });

    it('its key typed opens a file there: taken, and the key check is back', async () => {
      const { store, its, folder, at } = await without(kind);
      const wrong = await newKey();
      const typed = (code: string) =>
        connectTarget(store, options({ folder, entered: { ...noEntry, code } }));
      const refused = await typed(wrong.code);
      expect(refused).toMatchObject({ status: 'unknown' });
      expect('error' in refused && refused.error).toContain(t.options.syncWrongKey);
      expect(store.files.has(at('keycheck.json'))).toBe(false);
      const taken = await typed(its.code);
      expect(taken).toMatchObject({ status: 'ready', changed: true });
      expect('made' in taken).toBe(false);
      const back = parseKeyCheck(store.files.get(at('keycheck.json')))!;
      expect(await keyMatches(its.key, back)).toBe(true);
    });

    it('a device that has its key writes the key check again', async () => {
      const { store, its, folder, at } = await without(kind);
      const more = { folder, stored: its.key, storedCheck: its.check };
      expect(await connectTarget(store, options(more))).toMatchObject({ status: 'ready' });
      expect(store.files.get(at('keycheck.json'))).toBe(its.check);
    });

    it('a new key only when the user chose it; what is there stays', async () => {
      const { store, folder, at, before } = await without(kind);
      const result = await connectTarget(store, options({ folder, takeUnknown: true }));
      expect(result).toMatchObject({ status: 'ready', made: true });
      for (const [path, text] of before) expect(store.files.get(path)).toBe(text);
      expect(store.files.has(at('keycheck.json'))).toBe(true);
    });
  });

  it('used without encryption by choice: said there, so that the next round goes on', async () => {
    const { store, folder, at } = await without('folder');
    const sealed = await sealText((await newKey()).key, '{}', 'settings');
    await store.put(at('settings.json'), sealed);
    const more = { folder, encryption: 'none' as const, takeUnknown: true };
    expect(await connectTarget(store, options(more))).toEqual({ status: 'plain' });
    expect(await openText(undefined, store.files.get(at('settings.json'))!)).toBe('{}');
    expect(store.files.get(at(`_removed/${ME}--1000/settings.json`))).toBe(sealed);
    const checks = { load: () => Promise.resolve(undefined), save: () => Promise.resolve() };
    expect(await placeKeyProblem(store, folder, undefined, checks)).toBeUndefined();
  });

  it('the choice does not get past a key check that came back meanwhile', async () => {
    const { store, its, folder, at } = await without('folder');
    await store.put(at('keycheck.json'), its.check);
    const result = await connectTarget(store, options({ folder, takeUnknown: true }));
    expect(result).toMatchObject({ status: 'needs-key' });
    expect(store.files.get(at('keycheck.json'))).toBe(its.check);
  });

  it('only this device’s own files: they go aside and it is set up as before', async () => {
    const old = await newKey();
    const store = new MemoryStore();
    await store.put(`${F}/devices/${ME}.json`, await sealText(old.key, '{}', `presence|${ME}`));
    expect(await connectTarget(store, options())).toMatchObject({
      status: 'ready',
      made: true,
      movedAside: `${F}/_removed/${ME}--1000`,
    });
  });
});

describe('a key is kept here before the storage location gets it', () => {
  it('writing is tried first, then the key kept, then its key check goes there', async () => {
    const store = new MemoryStore();
    const steps: string[] = [];
    const put = store.put.bind(store);
    store.put = (path, text) => {
      steps.push(path.endsWith('keycheck.json') ? 'check' : 'try');
      return put(path, text);
    };
    const keep = (_key: CryptoKey, _check: string, made: boolean) => {
      steps.push(made ? 'keep made' : 'keep');
      return Promise.resolve(true);
    };
    await connectTarget(store, options({ keep }));
    expect(steps).toEqual(['try', 'keep made', 'check']);
    expect([...store.files.keys()]).toEqual([`${F}/keycheck.json`]);
    // Refused at the first try: no key is made or replaced.
    const closed = new MemoryStore();
    closed.put = () => Promise.reject(new Error('offline'));
    steps.length = 0;
    await expect(connectTarget(closed, options({ keep }))).rejects.toThrow('offline');
    expect(steps).toEqual([]);
    // Refused only at the end: the key is kept here, as its check may have arrived.
    const late = new MemoryStore();
    late.put = (path) =>
      path.endsWith('keycheck.json') ? Promise.reject(new Error('offline')) : Promise.resolve();
    await expect(connectTarget(late, options({ keep }))).rejects.toThrow('offline');
    expect(steps).toEqual(['keep made']);
  });

  it('the user keeps the key there is: nothing is written there', async () => {
    const its = await newKey();
    const used = new MemoryStore();
    await used.put(`${F}/keycheck.json`, its.check);
    await used.put(`${F}/devices/${OTHER}.json`, 'note');
    for (const store of [new MemoryStore(), used]) {
      const before = new Map(store.files);
      const keep = () => Promise.resolve(false);
      const entered = { ...noEntry, code: its.code };
      expect(await connectTarget(store, options({ keep, entered }))).toEqual({
        status: 'declined',
      });
      expect(store.files).toEqual(before);
    }
  });

  it('not kept (the database fails): nothing is written there', async () => {
    const store = new MemoryStore();
    const keep = () => Promise.reject(new Error('full'));
    await expect(connectTarget(store, options({ keep }))).rejects.toThrow('full');
    expect([...store.files]).toEqual([]);
  });

  it('two devices at once: the key check written first counts, the other is asked for that key', async () => {
    const store = new MemoryStore();
    const first = await newKey();
    const keep = async () => {
      await store.put(`${F}/keycheck.json`, first.check);
      return true;
    };
    const takeBack = vi.fn(() => Promise.resolve());
    expect(await connectTarget(store, options({ keep, takeBack }))).toMatchObject({
      status: 'needs-key',
      placeCheck: first.check,
    });
    // The key made here is in no storage location.
    expect(takeBack).toHaveBeenCalledOnce();
    // Both wrote at the same moment, the other one last.
    const late = new MemoryStore();
    const put = late.put.bind(late);
    late.put = (path, text) => put(path, path.endsWith('keycheck.json') ? first.check : text);
    expect(await connectTarget(late, options({ takeBack }))).toMatchObject({ status: 'needs-key' });
    expect(takeBack).toHaveBeenCalledTimes(2);
    expect(store.files.get(`${F}/keycheck.json`)).toBe(first.check);
  });

  it('a device with a key meets an empty place another one sets up right then: its check stays', async () => {
    const [here, first] = [await newKey(), await newKey()];
    const store = new MemoryStore();
    const get = store.get.bind(store);
    let looked = 0;
    store.get = async (path) => {
      if (path.endsWith('keycheck.json') && (looked += 1) === 2) await store.put(path, first.check);
      return get(path);
    };
    const more = { stored: here.key, storedCheck: here.check };
    expect(await connectTarget(store, options(more))).toMatchObject({ status: 'needs-key' });
    expect(store.files.get(`${F}/keycheck.json`)).toBe(first.check);
  });

  it('a key here without its key check: said, and none is made up', async () => {
    const { key, check } = await newKey();
    const other = await newKey();
    for (const storedCheck of [undefined, other.check]) {
      const store = new MemoryStore();
      const result = await connectTarget(store, options({ stored: key, storedCheck }));
      expect(result).toEqual({ status: 'incomplete', error: t.options.syncKeyIncomplete });
      expect([...store.files]).toEqual([]);
    }
    expect(await fittingCheck(key, [undefined, 'x', other.check, check])).toBe(check);
    expect(await fittingCheck(key, [other.check])).toBeUndefined();
  });
});

describe('a storage location follows a new key (followPlace)', () => {
  const at = { folder: F, machineId: ME, now: 5 };
  const path = `${F}/keycheck.json`;

  it('for all devices: only the key check the user knew of is replaced', async () => {
    const [old, next, newer] = [await newKey(), await newKey(), await newKey()];
    const store = new MemoryStore();
    await store.put(`${F}/devices/${OTHER}.json`, '{}');
    await store.put(path, old.check);
    const follow = () => followPlace(next.key, next.check, { was: old.check }, store, at);
    expect(await follow()).toBe('followed');
    expect(store.files.get(path)).toBe(next.check);
    // Again (the page and the background both): nothing more to do.
    expect(await follow()).toBe('followed');
    // Late, over the key another device made since: that one stays.
    await store.put(path, newer.check);
    expect(await follow()).toBe('newer');
    expect(store.files.get(path)).toBe(newer.check);
  });

  it('by the rule: encrypted files of another key without a key check keep it', async () => {
    const [next, other] = [await newKey(), await newKey()];
    const store = new MemoryStore();
    await store.put(`${F}/lists/L/meta.json`, await sealText(other.key, '{}', 'meta|L'));
    expect(await followPlace(next.key, next.check, 'rule', store, at)).toBe('kept');
    expect(store.files.has(path)).toBe(false);
  });
});
