import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_TEXT_LENGTH } from './limits';
import { PORTABLE_ITEM_KEYS } from './settings';
import { pageTextAccess } from './permissions';
import {
  accessNeeded,
  accessToAsk,
  fromSetupCode,
  makeSettingsFile,
  openAccess,
  parseSettingsFile,
  pickPortable,
  reconcileSettings,
  withNewer,
  portableKeys,
  serverAccessOfConfig,
  serverTakeover,
  settingsChanges,
  SettingsFileError,
  syncAccessOf,
  syncAfterTakeover,
  toSetupCode,
  type SyncAccess,
} from './portable-settings';

describe('portable settings', () => {
  it('lists only settings that exist, and nothing about this computer', () => {
    const source = readFileSync('src/lib/settings.ts', 'utf8');
    for (const key of portableKeys()) expect(source, key).toContain(`'local:${key}'`);
    // Each has its setting, to know its default.
    expect([...PORTABLE_ITEM_KEYS].sort()).toEqual([...portableKeys()].sort());
    for (const own of ['sync', 'machineId', 'syncStatus', 'syncLastWrite', 'dockWidths']) {
      expect(portableKeys()).not.toContain(own);
    }
  });

  it('a group it does not know (an older or newer choice) brings no keys, never a crash', () => {
    expect(portableKeys(['usage', 'appearance'] as never)).toEqual([
      ...portableKeys(['appearance']),
    ]);
    expect(pickPortable({ clickMode: 'single' }, ['startup'] as never)).toEqual({});
  });

  it('the private questions and closed-window moves travel, the private data does not', () => {
    for (const key of ['privateMoveNoAsk', 'privateLeaveNoAsk', 'moveIntoSaved']) {
      expect(portableKeys(), key).toContain(key);
    }
    expect(portableKeys()).not.toContain('defaultPrivateList');
  });

  it('picks the portable settings that are set, of the chosen groups', () => {
    const stored = { theme: 'dark', clickMode: 'single', machineId: 'x', dockWidths: { a: 1 } };
    expect(pickPortable(stored)).toEqual({ theme: 'dark', clickMode: 'single' });
    expect(pickPortable(stored, ['appearance'])).toEqual({ theme: 'dark' });
  });

  it('tells what taking over would change', () => {
    expect(
      settingsChanges(
        { theme: 'dark', clickMode: 'single' },
        { theme: 'light', clickMode: 'single' },
      ),
    ).toEqual([{ key: 'theme', group: 'appearance', from: 'dark', to: 'light' }]);
    // The same object with its fields in another order is no change.
    expect(
      settingsChanges(
        { quickSort: { by: 'tree', reversed: false, grouped: true } },
        { quickSort: { by: 'tree', grouped: true, reversed: false } },
      ),
    ).toEqual([]);
  });

  it('reads files back, leaves out what it does not know, refuses newer ones', () => {
    const text = JSON.stringify({
      format: 'tab-bat-settings',
      version: 1,
      createdAt: 5,
      settings: { theme: 'sepia', machineId: 'nope' },
    });
    expect(parseSettingsFile(text).settings).toEqual({ theme: 'sepia' });
    expect(() => parseSettingsFile('{"format":"other"}')).toThrow(SettingsFileError);
    expect(() =>
      parseSettingsFile(JSON.stringify({ format: 'tab-bat-settings', version: 99, settings: {} })),
    ).toThrow('newer');
  });

  it('carries the sync access only encrypted, and opens it with the password', async () => {
    const access: SyncAccess = {
      sync: {
        target: 'webdav',
        url: 'https://dav.example/',
        user: 'anna',
        password: 'geheim',
        folder: 'Tab-Bat',
        encryption: 'key',
      },
      key: 'AAAA',
    };
    const file = await makeSettingsFile(
      { theme: 'dark' },
      { value: access, password: 'pass-wort' },
    );
    expect(JSON.stringify(file)).not.toContain('geheim');
    expect(await openAccess(file, 'pass-wort')).toEqual(access);
    await expect(openAccess(file, 'falsch')).rejects.toThrow('wrong-password');
  });

  it('takes over only an access of the right shape, and only its known fields', async () => {
    const sync = {
      target: 'webdav',
      url: 'https://dav.example/',
      user: 'anna',
      password: 'geheim',
      folder: 'Tab-Bat',
      encryption: 'key',
    };
    expect(syncAccessOf({ sync: { ...sync, connected: ['webdav'], extra: 1 }, other: 2 })).toEqual({
      sync: { ...sync, connected: ['webdav'] },
    });
    for (const wrong of [
      null,
      'access',
      { sync: 'x' },
      { sync: { ...sync, url: 5 } },
      { sync: { ...sync, encryption: 'rot13' } },
      { sync: { ...sync, target: 'ftp' } },
      { sync: { ...sync, connected: ['webdav', 'ftp'] } },
      { sync, key: 5 },
    ]) {
      expect(syncAccessOf(wrong), JSON.stringify(wrong)).toBeUndefined();
    }
    // Sealed with the right password, but not an access: no settings, not a type error later.
    const file = await makeSettingsFile(
      {},
      { value: { sync: 'x' } as unknown as SyncAccess, password: 'pass-wort' },
    );
    await expect(openAccess(file, 'pass-wort')).rejects.toThrow('not-settings');
  });

  it('carries the Tab-Bat server inside the encrypted access, token included', async () => {
    const access: SyncAccess = {
      sync: {
        target: 'webdav',
        url: 'https://dav.example/',
        user: 'anna',
        password: 'geheim',
        folder: 'Tab-Bat',
        encryption: 'key',
      },
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
      key: 'AAAA',
    };
    const file = await makeSettingsFile({}, { value: access, password: 'pass-wort' });
    const code = await toSetupCode(file);
    // The token is a secret: nowhere outside the encrypted part, nor the server's address.
    expect(JSON.stringify(file)).not.toContain('server-test-token');
    expect(JSON.stringify(file)).not.toContain('tabbat.example');
    expect(await openAccess(await fromSetupCode(code), 'pass-wort')).toEqual(access);
  });

  // Was a bug (#178): 1.0.0 knows no server and read such an access as one to no storage
  // location: taking it over replaced its key and emptied its WebDAV setup.
  it('an access with only a server: under its own field, which 1.0.0 does not read', async () => {
    const serverOnly: SyncAccess = {
      sync: {
        target: 'off',
        url: '',
        user: '',
        password: '',
        folder: 'Tab-Bat',
        encryption: 'key',
      },
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
      key: 'AAAA',
    };
    const written = JSON.parse(
      JSON.stringify(await makeSettingsFile({}, { value: serverOnly, password: 'pass-wort' })),
    ) as Record<string, unknown>;
    // 1.0.0 reads `access` only (and the settings): nothing of the sync there.
    expect(written.access).toBeUndefined();
    expect(written.serverAccess).toBeDefined();
    // Read here, from a file or a setup code, it is the access as usual.
    const read = parseSettingsFile(JSON.stringify(written));
    expect(await openAccess(read, 'pass-wort')).toEqual(serverOnly);
    const code = await toSetupCode(read);
    expect(await openAccess(await fromSetupCode(code), 'pass-wort')).toEqual(serverOnly);
    // One that names a file location stays where every version reads it.
    const withDav = await makeSettingsFile(
      {},
      {
        value: {
          ...serverOnly,
          sync: { ...serverOnly.sync, target: 'webdav', url: 'https://dav.example/' },
        },
        password: 'pass-wort',
      },
    );
    expect(withDav.access).toBeDefined();
    expect(withDav.serverAccess).toBeUndefined();
  });

  it('taking over an access with only a server leaves WebDAV and the folder here as they are', () => {
    const own = {
      target: 'webdav' as const,
      connected: ['webdav' as const, 'local' as const],
      url: 'https://own-dav.example/',
      user: 'bert',
      password: 'dav-test-login',
      folder: 'Mine',
      machineName: 'Laptop',
      encryption: 'passphrase' as const,
    };
    const sync = { target: 'off' as const, url: '', user: '', password: '', folder: 'Tab-Bat' };
    expect(syncAfterTakeover(own, { sync: { ...sync, encryption: 'key' }, key: 'AAAA' })).toEqual({
      ...own,
      encryption: 'key',
    });
    // Without a key, not even the kind of encryption: the key here stays as it is.
    expect(syncAfterTakeover(own, { sync: { ...sync, encryption: 'none' } })).toEqual(own);
    // A file location in it replaces the one here; the folder has to be chosen again.
    expect(
      syncAfterTakeover(own, {
        sync: { ...sync, target: 'webdav', url: 'https://dav.example/', encryption: 'key' },
      }),
    ).toEqual({
      ...sync,
      url: 'https://dav.example/',
      encryption: 'key',
      machineName: 'Laptop',
      connected: ['webdav'],
      target: 'webdav',
    });
  });

  it('reads files without a server as before, and an older reader leaves the server out', async () => {
    const sync = {
      target: 'webdav',
      url: 'https://dav.example/',
      user: 'anna',
      password: 'geheim',
      folder: 'Tab-Bat',
      encryption: 'key',
    } as const;
    // A file of 1.0.0: no server, no server taken over.
    expect(syncAccessOf({ sync })).toEqual({ sync });
    expect(syncAccessOf({ sync })?.server).toBeUndefined();
    // The server of a newer file: only its known fields; one switched off stays off.
    expect(
      syncAccessOf({
        sync,
        server: { url: 'http://box.local:8080/', token: 't', enabled: false, status: 'x' },
      }),
    ).toEqual({ sync, server: { url: 'http://box.local:8080/', token: 't', enabled: false } });
    expect(syncAccessOf({ sync, server: { url: 'https://s.example/', token: 't' } })).toEqual({
      sync,
      server: { url: 'https://s.example/', token: 't' },
    });
    // A server that does not fit makes the access not fit, as a sync field does.
    for (const server of [
      null,
      'https://s.example/',
      {},
      { url: 'https://s.example/' },
      { url: 'https://s.example/', token: '' },
      { url: 'https://s.example/', token: 5 },
      { url: 'not an address', token: 't' },
      { url: 'ftp://s.example/', token: 't' },
      { url: 'javascript:alert(1)', token: 't' },
      { url: 'https://s.example/', token: 't', enabled: 'yes' },
      { url: 'https://s.example/', token: 'x'.repeat(MAX_TEXT_LENGTH + 1) },
    ]) {
      expect(syncAccessOf({ sync, server }), JSON.stringify(server)).toBeUndefined();
    }
    // Texts of the sync longer than any text from outside are refused too.
    expect(syncAccessOf({ sync: { ...sync, password: 'x'.repeat(MAX_TEXT_LENGTH + 1) } })).toBe(
      undefined,
    );
  });

  it('takes the server of this device into an access with its known fields only', () => {
    expect(serverAccessOfConfig({})).toBeUndefined();
    expect(
      serverAccessOfConfig({
        server: { url: 'https://s.example/', token: 't', enabled: false, extra: 1 } as never,
      }),
    ).toEqual({ url: 'https://s.example/', token: 't', enabled: false });
  });

  it('sets up a server, keeps the same one, and names the one it replaces', () => {
    const incoming = { url: 'https://new.example/', token: 'n' };
    expect(serverTakeover({}, undefined)).toEqual({ kind: 'none' });
    expect(
      serverTakeover({ server: { url: 'https://old.example/', token: 'o' } }, undefined),
    ).toEqual({ kind: 'none' });
    expect(serverTakeover({}, incoming)).toEqual({ kind: 'set', server: incoming });
    // The same address and token, switched off here and on in the access: switched on.
    expect(
      serverTakeover({ server: { ...incoming, enabled: false } }, { ...incoming, enabled: true }),
    ).toEqual({ kind: 'switch-on', server: { ...incoming, enabled: true } });
    expect(serverTakeover({ server: { ...incoming, enabled: false } }, incoming)).toEqual({
      kind: 'switch-on',
      server: { ...incoming, enabled: true },
    });
    // Otherwise the same one stays as it is: never switched off by an access.
    expect(serverTakeover({ server: incoming }, { ...incoming, enabled: false })).toEqual({
      kind: 'none',
    });
    expect(
      serverTakeover({ server: { ...incoming, enabled: false } }, { ...incoming, enabled: false }),
    ).toEqual({ kind: 'none' });
    expect(serverTakeover({ server: { ...incoming, enabled: true } }, incoming)).toEqual({
      kind: 'none',
    });
    expect(
      serverTakeover({ server: { url: 'https://old.example/', token: 'o' } }, incoming),
    ).toEqual({ kind: 'replace', server: incoming, from: 'https://old.example/' });
    // Another token for the same address is another access: named too.
    expect(serverTakeover({ server: { ...incoming, token: 'o' } }, incoming)).toEqual({
      kind: 'replace',
      server: incoming,
      from: incoming.url,
    });
  });

  it('turns a file into a setup code and back', async () => {
    const file = await makeSettingsFile({ theme: 'slate', clickMode: 'double' }, undefined, 7);
    const code = await toSetupCode(file);
    expect(code.startsWith('TBS1-')).toBe(true);
    expect(await fromSetupCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `)).toEqual(file);
    await expect(fromSetupCode('TBS1-kaputt')).rejects.toThrow(SettingsFileError);
  });
});

describe('the access settings need when taken over', () => {
  it('the page text search switched on needs all pages and scripting', () => {
    expect(accessNeeded([{ key: 'searchPageText', to: true }])).toEqual([
      { key: 'searchPageText', access: pageTextAccess() },
    ]);
  });

  it('switched off, another value, or another setting needs nothing', () => {
    expect(
      accessNeeded([
        { key: 'searchPageText', to: false },
        { key: 'searchPageText', to: 'true' },
        { key: 'theme', to: 'slate' },
        { key: 'searchWords', to: true },
        { key: 'unknown', to: true },
        { key: 'constructor', to: true },
      ]),
    ).toEqual([]);
  });

  it('takes the changes as settingsChanges makes them', () => {
    const changes = settingsChanges(
      { searchPageText: false, motion: 'normal' },
      { searchPageText: true, motion: 'off' },
    );
    expect(accessNeeded(changes).map(({ key }) => key)).toEqual(['searchPageText']);
  });

  it('asks for a change always, for a value already here only when its access is not held', () => {
    const on = { searchPageText: true, motion: 'off' };
    const access = [{ key: 'searchPageText', access: pageTextAccess() }];
    // Off here: a change, asked for even when held (granted at once).
    const change = settingsChanges({ searchPageText: false }, on);
    expect(accessToAsk(on, change, new Set(['searchPageText']))).toEqual(access);
    expect(accessToAsk(on, change, new Set())).toEqual(access);
    // On here already: no change; asked for only without its access.
    const same = settingsChanges({ searchPageText: true }, on);
    expect(accessToAsk(on, same, new Set())).toEqual(access);
    expect(accessToAsk(on, same, new Set(['searchPageText']))).toEqual([]);
    // Off in the file: nothing to ask for.
    expect(accessToAsk({ searchPageText: false }, [], new Set())).toEqual([]);
  });

  it('the other optional permissions belong to settings that do not travel', () => {
    // downloads: the backup into the download folder; cookies: the containers (Firefox),
    // where the permission is the switch. A new optional permission fails here: should a
    // portable setting need it, `accessNeeded` names it.
    const config = readFileSync('wxt.config.ts', 'utf8');
    // scripting is fixed in Chrome (the link's label) and optional in Firefox (the page search).
    expect(config).toContain(
      "optional_permissions: ['downloads', ...(browser === 'firefox' ? ['scripting', 'cookies'] : [])],",
    );
    expect(config).toContain("optional_host_permissions: ['<all_urls>'],");
    for (const key of ['downloadBackup', 'downloadBackupKeep', 'containers']) {
      expect(portableKeys() as string[]).not.toContain(key);
    }
  });
});

describe('reconcileSettings', () => {
  const keys = ['theme', 'clickMode', 'motion'] as const;

  it('takes the one changed last, per setting', () => {
    const plan = reconcileSettings(
      keys,
      { theme: 'dark', clickMode: 'single' },
      { theme: 100, clickMode: 300 },
      { theme: { v: 'sepia', t: 200 }, clickMode: { v: 'double', t: 200 } },
    );
    expect(plan.toLocal).toEqual({ theme: { v: 'sepia', t: 200 } });
    expect(plan.toSync).toEqual({ clickMode: { v: 'single', t: 300 } });
  });

  it('lets a new browser take what is synced, and sends up what only it has', () => {
    const plan = reconcileSettings(keys, { motion: 'off' }, {}, { theme: { v: 'slate', t: 5 } }, 9);
    expect(plan.toLocal).toEqual({ theme: { v: 'slate', t: 5 } });
    expect(plan.toSync).toEqual({ motion: { v: 'off', t: 9 } });
  });

  it('a stamp from a clock that is ahead wins once, then a later change here wins', () => {
    const day = 24 * 60 * 60 * 1000;
    // Device A, a day ahead, wrote the setting; here it is 1000.
    let synced: Record<string, { v: unknown; t: number }> = {
      clickMode: { v: 'double', t: 1000 + day },
    };
    const first = reconcileSettings(
      keys,
      { clickMode: 'single' },
      { clickMode: 500 },
      synced,
      1000,
    );
    expect(first.toLocal).toEqual({ clickMode: { v: 'double', t: 1000 } });
    // The future stamp leaves the synced copy.
    expect(first.toSync).toEqual({ clickMode: { v: 'double', t: 1000 } });
    synced = { ...synced, ...first.toSync };
    // The user changes it here at 2000; the next round at 3000 keeps that change.
    const second = reconcileSettings(
      keys,
      { clickMode: 'single' },
      { clickMode: 2000 },
      synced,
      3000,
    );
    expect(second.toLocal).toEqual({});
    expect(second.toSync).toEqual({ clickMode: { v: 'single', t: 2000 } });
  });

  it('a stamp ahead with the same value as here is written back as now', () => {
    const plan = reconcileSettings(
      keys,
      { theme: 'dark' },
      { theme: 1 },
      { theme: { v: 'dark', t: 9999 } },
      50,
    );
    expect(plan).toEqual({ toLocal: {}, toSync: { theme: { v: 'dark', t: 50 } }, times: {} });
  });

  it('times of here from a clock ahead are set right: by the place, or to now', () => {
    const plan = reconcileSettings(
      keys,
      { theme: 'dark', clickMode: 'single', motion: 'off' },
      { theme: 80, clickMode: 9999, motion: 30 },
      {
        theme: { v: 'dark', t: 40 },
        clickMode: { v: 'double', t: 45 },
        motion: { v: 'off', t: 30 },
      },
      100,
      { theme: 80 },
    );
    expect(plan).toEqual({
      toLocal: {},
      toSync: { clickMode: { v: 'single', t: 100 } },
      times: { theme: 40, clickMode: 100 },
    });
  });

  it('the same value with an earlier time, not sent since it changed here: it goes out', () => {
    const synced = { theme: { v: 'dark', t: 40 } };
    const before: Record<string, number>[] = [{}, { theme: 40 }];
    for (const sent of before) {
      const plan = reconcileSettings(keys, { theme: 'dark' }, { theme: 80 }, synced, 100, sent);
      expect(plan).toEqual({ toLocal: {}, toSync: { theme: { v: 'dark', t: 80 } }, times: {} });
    }
  });

  it('merging before the write: decided on as it was, or not older; what came since stays', () => {
    const ahead = { v: 'double', t: 9999 };
    const right = { clickMode: { v: 'double', t: 50 } };
    expect(withNewer({ clickMode: ahead }, right, { clickMode: ahead })).toEqual(right);
    const since = { clickMode: { v: 'single', t: 60 } };
    expect(withNewer(since, right, { clickMode: ahead })).toEqual(since);
  });

  it('does nothing when both agree', () => {
    const plan = reconcileSettings(
      keys,
      { theme: 'dark' },
      { theme: 1 },
      { theme: { v: 'dark', t: 9 } },
    );
    expect(plan).toEqual({ toLocal: {}, toSync: {}, times: {} });
  });
});
