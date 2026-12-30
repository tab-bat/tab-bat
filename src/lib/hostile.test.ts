/**
 * Every guard against every hostile value (`test/hostile.ts`): put into each field of a valid
 * sample, or given as the whole value, a guard never throws (but the error it is made to
 * throw), never hangs, and takes no value where it does not fit. The table below names the
 * guards of each module; a function a module exports that is neither in it nor named as no
 * guard (with why) fails the test, so that a new guard is tried as well.
 */
import { describe, expect, it, vi } from 'vitest';
import * as backupCheck from './backup-check';
import * as devMenu from './dev-menu';
import * as fieldChecks from './tree/field-checks';
import * as guards from './guards';
import * as eventLog from './lists/event-log';
import * as portableValues from './portable-values';
import * as portableSettings from './portable-settings';
import * as format from './sync/format';
import * as locationBackups from './sync/location-backups';
import * as split from './sync/split';
import { t } from './i18n';
import { PORTABLE_GROUP_IDS, portableKeys } from './portable-settings';
import {
  DEEP_JSON,
  fairIn,
  HOSTILE,
  withValue,
  type FieldKind,
  type Hostile,
} from './test/hostile';
import { expectInBudget, LONG_TEST_MS } from './test/large';
import { listId } from './tree/test-tree';

/** Longest a guard may take on one value (generous: the slow ones took seconds or hours). */
const TIME_BOUND_MS = 1000;

// Only a budget fails these tests, not the test timeout (see `test/large.ts`).
vi.setConfig({ testTimeout: LONG_TEST_MS });

/** One guard: how to call it, a sample it takes, and the kind of each field. */
interface Row {
  /** The valid value the hostile ones are put into. */
  sample: unknown;
  /** Field paths (`a.b`; `''` for the whole value) and their kinds. */
  fields: Record<string, readonly FieldKind[]>;
  /** Whether the guard takes this value (as it is, not cut or left out). */
  takes: (value: unknown, path: string) => boolean | Promise<boolean>;
  /** The error the guard is made to throw for what it does not take. */
  allowed?: (error: unknown) => boolean;
  /** The guard reads JSON text: hostile values are given as JSON. */
  json?: boolean;
}

const at = (n: number) => `${String(n).padStart(13, '0')}:0000:dev`;

const event = {
  node: 'n',
  hlc: at(1),
  fields: { title: 'x' },
  place: { parent: 'p', after: null },
  deleted: true,
};
const presence = {
  name: 'Laptop',
  browser: 'Chrome',
  app: '0.48.9',
  seenAt: 5,
  open: ['w'],
  lists: ['main'],
  reads: ['main'],
};
const meta = {
  id: 'work',
  name: 'Work',
  updatedAt: 5,
  archiveSize: 3,
  private: true,
  openPrivately: false,
  deletedAt: 6,
  deletedBy: 'Laptop',
  madePublicAt: 7,
};
const snapshot = { v: 1, at: 5, member: 'dev', cursor: { dev: 3, '@pos': 0 }, data: 'x' };
const sealed = { list: { id: 'l', name: 'Secret' }, nodes: [{ id: 'n', children: [] }] };
const nodes = [
  { id: 'root', type: 'root', children: ['w'] },
  { id: 'w', type: 'window', name: 'Work', children: ['t'] },
  { id: 't', type: 'tab', url: 'https://a.example/', title: 'A', note: 'n', children: [] },
];

const access = {
  sync: {
    target: 'webdav',
    connected: ['webdav'],
    webdav: true,
    url: 'https://dav.example/',
    user: 'anna',
    password: 'secret',
    folder: 'Tab-Bat',
    encryption: 'key',
    keyChangedAt: 5,
  },
  server: { url: 'https://tabbat.example/', token: 'token', enabled: true },
  key: 'AAAA',
  keyCheck: '{}',
};

/** The value at a path (`a.b`) of what a guard gave back, own fields only. */
function valueAt(value: unknown, path: string): unknown {
  let at = value;
  for (const part of path.split('.')) {
    if (!at || typeof at !== 'object' || !Object.hasOwn(at, part)) return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

const guard = (check: (value: unknown) => boolean) => (value: unknown) => check(value);
const isDamaged = (error: unknown) =>
  error instanceof Error && error.message === t.background.damaged;
const isSyncError = (error: unknown) => error instanceof format.SyncError;

const ROWS: Record<string, Record<string, Row>> = {
  guards: {
    isText: { sample: 'x', fields: { '': ['text'] }, takes: guard(guards.isText) },
    isNodeId: { sample: 'n', fields: { '': ['nodeId'] }, takes: guard(guards.isNodeId) },
    isStamp: { sample: 5, fields: { '': ['stamp'] }, takes: guard(guards.isStamp) },
    isPackNumber: { sample: 5, fields: { '': ['count'] }, takes: guard(guards.isPackNumber) },
    isDeviceId: { sample: 'dev', fields: { '': ['id'] }, takes: guard(guards.isDeviceId) },
    isVersion: { sample: '0.48.20', fields: { '': ['id'] }, takes: guard(guards.isVersion) },
    isRoomEvent: {
      sample: event,
      fields: {
        node: ['nodeId'],
        hlc: ['hlc'],
        fields: ['record', 'missing'],
        'place.parent': ['nodeId'],
        'place.after': ['nodeId', 'null'],
        deleted: ['flag', 'missing'],
      },
      takes: guard(guards.isRoomEvent),
    },
    roomEvents: {
      sample: [event],
      fields: {
        '0': [],
        '0.node': ['nodeId'],
        '0.hlc': ['hlc'],
        '0.fields': ['record', 'missing'],
      },
      takes: (value) => {
        const { events, dropped } = guards.roomEvents(value);
        return dropped === 0 && events.length > 0;
      },
    },
    isPresence: {
      sample: presence,
      fields: {
        name: ['text'],
        browser: ['text'],
        app: ['text'],
        seenAt: ['stamp'],
        open: ['list'],
        'open.0': ['nodeId'],
        lists: ['list', 'missing'],
        'lists.0': ['id'],
        reads: ['list', 'missing'],
        'reads.0': ['id'],
      },
      takes: guard(guards.isPresence),
    },
    isRemovedNote: {
      sample: { removed: 5 },
      fields: { removed: ['stamp'] },
      takes: guard(guards.isRemovedNote),
    },
    isListMeta: {
      sample: meta,
      fields: {
        id: ['id'],
        name: ['text'],
        updatedAt: ['stamp'],
        archiveSize: ['count', 'no-limit', 'missing'],
        private: ['flag', 'missing'],
        openPrivately: ['flag', 'missing'],
        deletedAt: ['stamp', 'missing'],
        deletedBy: ['text', 'missing'],
        madePublicAt: ['stamp', 'missing'],
      },
      takes: guard(guards.isListMeta),
    },
    isSealedBox: {
      sample: { v: 2, iv: 'abc', d: 'xyz' },
      fields: { v: ['count'], iv: ['text', 'missing'], d: ['data'] },
      takes: guard(guards.isSealedBox),
    },
    isSnapshotFile: {
      sample: snapshot,
      fields: {
        v: [],
        at: ['stamp'],
        member: ['id', 'missing'],
        cursor: ['record'],
        'cursor.dev': ['count', 'missing'],
        data: ['data'],
      },
      takes: guard(guards.isSnapshotFile),
    },
    isSealedContent: {
      sample: sealed,
      fields: {
        list: [],
        'list.id': ['nodeId'],
        'list.name': ['text'],
        nodes: ['list'],
        'nodes.0.id': ['nodeId'],
        'nodes.0.children': ['list'],
      },
      takes: guard(guards.isSealedContent),
    },
    parseAs: {
      sample: meta,
      json: true,
      fields: { id: ['id'], name: ['text'], updatedAt: ['stamp'], deletedAt: ['stamp'] },
      takes: (text) => guards.parseAs(text as string, guards.isListMeta) !== undefined,
    },
  },
  fieldChecks: {
    // Rows per kind of node and field: see `FIELD_KINDS` below.
    fieldFits: {
      sample: { type: 'tab', key: 'title', value: 'x' },
      fields: { value: ['text'] },
      takes: (value) => {
        const { type, key, value: field } = value as { type: string; key: string; value: unknown };
        return fieldChecks.fieldFits(type, key, field);
      },
    },
  },
  backupCheck: {
    normalizeNodes: {
      sample: nodes,
      fields: {
        '': ['list'],
        '1.name': ['text', 'missing'],
        '2.id': ['nodeId'],
        '2.url': ['text'],
        '2.title': ['text'],
        '2.note': ['text', 'missing'],
        '2.children': ['list'],
      },
      // Taken: the value comes out where it was put (cut or left out is not taken).
      takes: (value, path) => {
        const { nodes: out } = backupCheck.normalizeNodes(value, 'Found', () => 'rescue');
        if (path === '') return true;
        const [index, field] = path.split('.') as [string, string];
        if (field === 'id') return out.some((node) => node.id === current);
        const id = nodes[Number(index)]!.id;
        const node = out.find((candidate) => candidate.id === id) as unknown as Record<
          string,
          unknown
        >;
        return node !== undefined && Object.is(node[field], current);
      },
      allowed: isDamaged,
    },
  },
  portableValues: {
    checkPortable: {
      sample: { key: 'clickMode', value: 'single' },
      fields: { value: [] },
      takes: (value) => {
        const { key, value: setting } = value as { key: string; value: unknown };
        return same(portableValues.checkPortable(key, setting), setting);
      },
    },
  },
  portableSettings: {
    syncAccessOf: {
      sample: access,
      fields: {
        '': ['record'],
        sync: ['record'],
        'sync.target': [],
        'sync.connected': ['list', 'missing'],
        'sync.webdav': ['flag', 'missing'],
        'sync.url': ['text'],
        'sync.user': ['text'],
        'sync.password': ['text'],
        'sync.folder': ['text'],
        'sync.encryption': [],
        'sync.keyChangedAt': ['stamp', 'missing'],
        server: ['missing'],
        'server.url': [],
        'server.token': ['text'],
        'server.enabled': ['flag', 'missing'],
        key: ['text', 'missing'],
        keyCheck: ['text', 'missing'],
      },
      // Taken: the access fits, and the value comes out where it was put.
      takes: (value, path) => {
        const out = portableSettings.syncAccessOf(value);
        if (out === undefined) return false;
        return path === '' || same(valueAt(out, path), current);
      },
    },
  },
  format: {
    decodeEnvelope: {
      sample: undefined, // set up below: a real envelope
      json: true,
      fields: {
        version: [],
        'machine.id': ['text'],
        'machine.name': ['text'],
        'machine.browser': ['text'],
        'machine.app': ['text'],
        writtenAt: ['stamp'],
        kind: [],
        encryption: [],
        data: ['data'],
      },
      takes: async (text) => {
        await format.decodeEnvelope(text as string);
        return true;
      },
      allowed: isSyncError,
    },
    openText: {
      sample: undefined, // set up below: a real sealed text
      json: true,
      fields: { v: [], d: ['data'] },
      takes: async (text) => {
        await format.openText(undefined, text as string);
        return true;
      },
      allowed: isSyncError,
    },
    envelopeParts: {
      sample: {
        format: 'tab-bat-sync',
        version: 3,
        kind: 'backup',
        parts: ['a'.repeat(64), 'b'.repeat(64)],
      },
      json: true,
      fields: { format: [], version: [], kind: [], parts: [] },
      takes: (text) => format.envelopeParts(text as string) !== undefined,
    },
    keyFromCode: {
      sample: `TBK-${'0000-'.repeat(13).slice(0, -1)}`,
      fields: { '': [] },
      takes: async (code) =>
        typeof code === 'string' && (await format.keyFromCode(code)) !== undefined,
    },
  },
  eventLog: {
    parsePackName: {
      sample: '0000000001.json',
      fields: { '': [] },
      takes: (name) => typeof name === 'string' && eventLog.parsePackName(name) !== undefined,
    },
    listFolder: {
      sample: 'work',
      fields: { '': ['id'] },
      takes: (id) => {
        eventLog.listFolder(listId(id as string));
        return true;
      },
      allowed: (error) => error instanceof Error && error.message === 'not-a-list-id',
    },
  },
  split: {
    isPartList: {
      sample: ['a'.repeat(64), 'b'.repeat(64)],
      fields: { '': [], '0': [], '1': [] },
      takes: guard(split.isPartList),
    },
  },
  devMenu: {
    isDevMenuMessage: {
      sample: { type: 'dev-big-tree', size: 'small' },
      fields: { type: [], size: [] },
      takes: guard(devMenu.isDevMenuMessage),
    },
  },
  locationBackups: {
    isBackupFileName: {
      sample: '2026-12-01T10-20-30-123Z.json',
      fields: { '': [] },
      takes: guard(locationBackups.isBackupFileName),
    },
    backupFileTime: {
      sample: '2026-12-01T10-20-30-123Z.json',
      fields: { '': [] },
      takes: (name) => locationBackups.backupFileTime(name) !== undefined,
    },
  },
};

/**
 * Exports that are no guards of outside data, and why. A new export lands in neither list
 * and fails the test below until it is put in one.
 */
const NOT_GUARDS: Record<string, Record<string, string>> = {
  guards: {
    isRecord: 'says only whether a value is a plain object; the guards built on it check fields',
    shallow: 'a part of isRoomEvent, tried below on deep values and values that contain themselves',
    newDeviceId: 'makes an id for this device (a UUID)',
    own: 'looks up a name among own properties only (guards.test.ts)',
    setOwn: 'sets a name, refusing inherited ones (guards.test.ts)',
  },
  fieldChecks: {
    isString: 'says only whether a value is text; the bounded checks are FIELDS, via fieldFits',
  },
  portableSettings: {
    portableKeys: 'names keys of own groups; a group from outside is looked up with Object.hasOwn',
    isPortableKey: 'says whether a text is one of the known keys (a list lookup)',
    groupOf: 'finds a key among the known groups (a list lookup)',
    pickPortable: 'values from outside go through checkPortable (row above)',
    sameSetting: 'compares two values already checked',
    settingsChanges: 'compares values already checked by pickPortable',
    changeWarning: 'compares values already checked',
    accessNeeded:
      'looks a key up in its own table with Object.hasOwn; a value is compared, never stored',
    accessToAsk: 'goes through accessNeeded (row above); keys are compared with Sets',
    splitIncoming: 'sorts values already checked by checkPortable; names set with setOwn',
    makeSettingsFile: 'writes',
    SettingsFileError: 'an error class',
    parseSettingsFile:
      'reads the outer shape; its settings go through pickPortable, its access through syncAccessOf once opened',
    serverAccessOfConfig: 'reads the server set up here, through the same check as syncAccessOf',
    serverTakeover: 'compares a server already checked by syncAccessOf with the one set up here',
    openAccess: 'decrypts, then checks through syncAccessOf (row above)',
    namesFileLocation: 'looks at an access already checked by syncAccessOf',
    syncAfterTakeover: 'merges an access already checked by syncAccessOf into the setting here',
    toSetupCode: 'writes',
    isSetupCode: 'looks at the start of a text only',
    fromSetupCode: 'unpacks within MAX_CODE_BYTES, then parseSettingsFile',
    withNewer: 'merges entries already checked by reconcileSettings; names set with setOwn',
    syncedKey: 'makes a storage key from a known setting key',
    reconcileSettings: 'synced values go through checkPortable (syncedValue)',
  },
  format: {
    SyncError: 'an error class',
    gzipText: 'packs own text',
    gunzipText: 'unpacks within MAX_CODE_BYTES; its callers catch (share and setup codes)',
    toBase64: 'encodes own bytes',
    fromBase64: 'decodes; every caller with outside text catches what it throws',
    encodeEnvelope: 'writes',
    generateKey: 'makes a key',
    codeFromBytes: 'writes a code from own bytes',
    importRaw: 'takes bytes of a key that came through keyFromCode or a sealed answer',
    exportRaw: 'reads an own key',
    keyFromPassphrase: 'derives a key; the rounds are bounded where they are read',
    makeKeyCheck: 'writes',
    keyMatches: 'tries a key against a check read by isKeyCheck (connect.ts); never throws',
    sealText: 'writes',
    splitEnvelopeText: 'writes',
  },
  split: {
    utf8Length: 'counts own text',
    splitText: 'cuts own text',
    digestOf: 'hashes a text; any text',
    refusedAsTooLarge: 'looks at the status of an error a place gave',
    partChars: 'a size from a limit already checked by parseHealth',
    putFitting: 'writes',
    joinParts: 'checks each part by its digest from isPartList, bounded (split.test.ts)',
    partsByDigest: 'hashes texts already bounded by pickedParts',
    PartsUnreadable: 'an error class',
  },
  eventLog: {
    FileLog: 'reads listings: names checked by isDeviceId and parsePackName (event-log.test.ts)',
    ServerLog: 'reads pages already checked by the server client (event-log.test.ts)',
    MemoryStore: 'a store for tests',
    databaseMark: 'a number for a database id the server client already checked as a short text',
    postParts: 'cuts packs written here into parts; reads nothing from outside',
    PackTaken: 'an error a place gives for a number taken; reads nothing from outside',
  },
  devMenu: {
    versionClick: 'counts clicks on the version on this page',
    devMenuShown: 'takes only true as stored (dev-menu.test.ts)',
    countsPerList: 'counts the tree of this device',
    placeRows: 'reads the sync status this device wrote',
    bigTreeBackup: 'makes a backup here',
  },
  locationBackups: {
    listLocationBackups:
      'reads listings: names checked by isDeviceId and backupFileTime (location-backups.test.ts)',
    readLocationBackup:
      'checks the request by isDeviceId and isBackupFileName (location-backups.test.ts)',
    openLocationBackup: 'reads through readLocationBackup and openBackupEnvelope',
    openBackupToAdd: 'reads through openLocationBackup; a key check by keyCheckThere',
  },
};

const MODULES: Record<string, Record<string, unknown>> = {
  guards,
  fieldChecks,
  backupCheck,
  portableValues,
  portableSettings,
  format,
  eventLog,
  locationBackups,
  split,
  devMenu,
};

/** The hostile value put in last, to recognise it in what a guard gives back. */
let current: unknown;
/** Whether a guard gave back the value it was given (undefined is "left out"). */
function same(a: unknown, b: unknown): boolean {
  if (a === undefined) return false;
  if (Object.is(a, b)) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b) && a !== undefined;
  } catch {
    // ignore: cannot be written as JSON (it contains itself): not the same as anything.
    return false;
  }
}

/** Kinds of each field of each kind of node, for `fieldFits`; every field of FIELDS is here. */
const FIELD_KINDS: Record<string, Record<string, readonly FieldKind[]>> = {
  common: { collapsed: ['flag'], listId: ['text'] },
  root: {},
  window: {
    name: ['text'],
    favoriteAt: ['time'],
    lastFocusedAt: ['time'],
    locked: ['flag'],
    nextOnClose: [],
    createdAt: ['time'],
    bounds: ['record'],
    maximizedBounds: ['record'],
    state: [],
    archivedAt: ['time'],
    keepInList: ['flag'],
  },
  tab: {
    url: ['text'],
    title: ['text'],
    favIconUrl: ['text'],
    pinned: ['flag'],
    active: ['flag'],
    lastAccessed: ['time'],
    keptAt: ['time'],
    openAtClose: ['flag'],
    readingMark: ['flag'],
    queueOrder: ['order'],
    startTab: ['flag'],
    note: ['text'],
    favoriteAt: ['time'],
    container: [],
  },
  note: { text: ['text'] },
  separator: { text: ['text'], color: [], favoriteAt: ['time'] },
  group: { title: ['text'], color: [], favoriteAt: ['time'] },
};

/** Kinds of each portable setting, for `checkPortable`; every portable setting is here. */
const SETTING_KINDS: Record<string, readonly FieldKind[]> = {
  clickMode: [],
  quickListPopup: ['flag'],
  newTabBelow: ['flag'],
  arrangeTabStrip: ['flag'],
  linkMenu: ['flag'],
  linkMenuRecent: [],
  pageMenu: ['flag'],
  moveMenu: ['flag'],
  openWarningTabs: [],
  partialWindow: [],
  openLoad: [],
  openLoadMarked: ['flag'],
  quickSort: [],
  theme: [],
  themeColors: ['record'],
  language: [],
  motion: [],
  windowLabel: [],
  dropPreview: [],
  dropBlock: [],
  autostart: ['flag'],
  closeStartWindow: ['flag'],
  badgeSync: ['flag'],
  badgeTabs: ['flag'],
  searchMode: [],
  searchWords: ['flag'],
  searchPageText: ['flag'],
  backupInterval: [],
  backupsKept: [],
  dockMode: [],
  privateClose: [],
  privateMoveNoAsk: ['flag'],
  privateLeaveNoAsk: ['flag'],
  moveIntoSaved: [],
  cleanupInterval: [],
  cleanupAge: [],
};

/** Whether a value can go into JSON and come back as it was. */
function jsonSafe(hostile: Hostile): boolean {
  if (hostile.notJson) return false;
  const value = hostile.value;
  return typeof value !== 'number' || Number.isFinite(value);
}

/** Runs a guard on a value: what it says, and that it neither throws nor takes too long. */
async function attempt(row: Row, value: unknown, label: string, path = ''): Promise<boolean> {
  const started = performance.now();
  let taken = false;
  try {
    taken = await row.takes(value, path);
  } catch (error) {
    if (!row.allowed?.(error)) throw new Error(`${label}: threw`, { cause: error });
  }
  expectInBudget(label, TIME_BOUND_MS, performance.now() - started);
  return taken;
}

/** Every hostile value in every field of a row: refused where it is not fair. */
async function tryRow(name: string, row: Row, fields = row.fields, sample = row.sample) {
  expect(await attempt(row, row.json ? JSON.stringify(sample) : sample, `${name} sample`)).toBe(
    true,
  );
  for (const [path, kinds] of Object.entries(fields)) {
    for (const hostile of HOSTILE) {
      if (row.json && !jsonSafe(hostile)) continue;
      current = hostile.value;
      const changed = path === '' ? hostile.value : withValue(sample, path, hostile.value);
      const label = `${name}.${path || '(whole)'} = ${hostile.name}`;
      const taken = await attempt(row, row.json ? JSON.stringify(changed) : changed, label, path);
      if (!fairIn(hostile, kinds)) expect(taken, label).toBe(false);
    }
  }
}

describe('every guard against every hostile value', () => {
  it('every exported function is in the table or named as no guard', () => {
    for (const [module, exports] of Object.entries(MODULES)) {
      const functions = Object.entries(exports)
        .filter(([, value]) => typeof value === 'function')
        .map(([key]) => key)
        .sort();
      const known = [
        ...Object.keys(ROWS[module] ?? {}),
        ...Object.keys(NOT_GUARDS[module] ?? {}),
      ].sort();
      expect(functions, module).toEqual(known);
    }
  });

  it('every field of every kind of node, and every portable setting, has a kind', () => {
    for (const [type, fields] of Object.entries(fieldChecks.FIELDS)) {
      expect(Object.keys(FIELD_KINDS[type] ?? {}).sort(), type).toEqual(Object.keys(fields).sort());
    }
    expect(Object.keys(FIELD_KINDS.common!).sort()).toEqual(Object.keys(fieldChecks.COMMON).sort());
    expect(Object.keys(SETTING_KINDS).sort()).toEqual(portableKeys(PORTABLE_GROUP_IDS).sort());
  });

  for (const [module, rows] of Object.entries(ROWS)) {
    for (const [name, row] of Object.entries(rows)) {
      if (row.sample === undefined) continue;
      if (name === 'fieldFits' || name === 'checkPortable') continue;
      it(`${module}.${name}`, async () => {
        await tryRow(name, row);
        // The whole value hostile: never thrown on, never taken (unless it fits the whole).
        await tryRow(name, row, { '': row.fields[''] ?? [] });
      });
    }
  }

  it('fieldChecks.fieldFits, for every field of every kind of node', async () => {
    const row = ROWS.fieldChecks!.fieldFits!;
    for (const [type, fields] of Object.entries(FIELD_KINDS)) {
      for (const [key, kinds] of Object.entries(fields)) {
        const kind = type === 'common' ? 'tab' : type;
        for (const hostile of HOSTILE) {
          current = hostile.value;
          const label = `${kind}.${key} = ${hostile.name}`;
          const taken = await attempt(row, { type: kind, key, value: hostile.value }, label);
          if (!fairIn(hostile, kinds)) expect(taken, label).toBe(false);
        }
      }
    }
    // A name every object has is no field, whatever its value; nor is a kind.
    for (const key of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(fieldChecks.fieldFits('tab', key, 'x'), key).toBe(false);
      expect(fieldChecks.fieldFits(key, 'title', 'x'), key).toBe(true);
    }
  });

  it('portableValues.checkPortable, for every portable setting', async () => {
    const row = ROWS.portableValues!.checkPortable!;
    for (const [key, kinds] of Object.entries(SETTING_KINDS)) {
      for (const hostile of HOSTILE) {
        current = hostile.value;
        const label = `${key} = ${hostile.name}`;
        const taken = await attempt(row, { key, value: hostile.value }, label);
        if (!fairIn(hostile, kinds)) expect(taken, label).toBe(false);
      }
    }
    // A key every object has is no setting.
    for (const key of ['constructor', '__proto__', 'toString']) {
      expect(portableValues.checkPortable(key, true), key).toBeUndefined();
    }
  });

  it('format.decodeEnvelope and format.openText, on real files', async () => {
    const envelope: unknown = JSON.parse(
      await format.encodeEnvelope(
        { format: 'tab-bat-backup', version: 2, createdAt: 1, nodes: nodes as never },
        { kind: 'state', machine: { id: 'm', name: 'Laptop', browser: 'Chrome', app: '1' } },
      ),
    );
    await tryRow('decodeEnvelope', ROWS.format!.decodeEnvelope!, undefined, envelope);
    const box: unknown = JSON.parse(await format.sealText(undefined, 'hello'));
    await tryRow('openText', ROWS.format!.openText!, undefined, box);
  });

  it('text parsers, on JSON nested 10,000 deep and on text that is no JSON', async () => {
    for (const text of [DEEP_JSON, '{"a":', 'null', '"x"', '']) {
      expect(guards.parseAs(text, guards.isListMeta)).toBeUndefined();
      await expect(format.decodeEnvelope(text)).rejects.toBeInstanceOf(format.SyncError);
      await expect(format.openText(undefined, text)).rejects.toBeInstanceOf(format.SyncError);
    }
  });

  it('an event field nested deeper than a save can write is refused', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 10_000; i++) deep = [deep];
    expect(guards.isRoomEvent({ ...event, fields: { extra: deep } })).toBe(false);
    expect(guards.isRoomEvent({ ...event, fields: { extra: { a: [1, { b: 2 }] } } })).toBe(true);
    const itself: Record<string, unknown> = {};
    itself.self = itself;
    expect(guards.isRoomEvent({ ...event, fields: { extra: itself } })).toBe(false);
  });
});
