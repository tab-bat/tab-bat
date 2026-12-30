/**
 * Settings that travel to another computer or browser: in a file, as a setup code,
 * or through Tab-Bat's storage locations. Only what is the same everywhere: nothing about this
 * computer (window places, dock widths, its sync id) and no secrets in plain text. The
 * sync access (address, login, key, the Tab-Bat server and its token) goes only into files
 * and codes, and only encrypted with a password.
 */
import { fromBase64, gunzipText, gzipText, keyFromPassphrase, toBase64 } from './sync/format';
import { checkPortable } from './portable-values';
import { isRecord, isStamp, own, setOwn } from './guards';
import { pageTextAccess, type AccessRequest } from './permissions';
import { MAX_DEVICE_NAME_LENGTH, MAX_TEXT_LENGTH } from './limits';
import { isWebUrl } from './tree/openable';
import {
  connectedTargets,
  type ServerConfig,
  type SyncSettings,
  type SyncTarget,
} from './settings';

/**
 * The settings that may travel, by the section of the settings page they belong to, in the
 * order of the page (the lists to pick from show them so).
 */
export const PORTABLE_GROUPS = {
  clicking: ['clickMode', 'partialWindow', 'openLoad', 'openLoadMarked', 'openWarningTabs'],
  newTabs: [
    'newTabBelow',
    'arrangeTabStrip',
    'moveIntoSaved',
    'linkMenu',
    'pageMenu',
    'moveMenu',
    'linkMenuRecent',
  ],
  window: [
    'autostart',
    'closeStartWindow',
    'quickListPopup',
    'badgeSync',
    'badgeTabs',
    'quickSort',
    'dockMode',
  ],
  appearance: [
    'theme',
    'themeColors',
    'language',
    'motion',
    'windowLabel',
    'dropPreview',
    'dropBlock',
  ],
  search: ['searchMode', 'searchWords', 'searchPageText'],
  cleanup: ['cleanupInterval', 'cleanupAge'],
  private: ['privateClose', 'privateMoveNoAsk', 'privateLeaveNoAsk'],
  backups: ['backupInterval', 'backupsKept'],
} as const satisfies Record<string, readonly string[]>;

export type PortableGroup = keyof typeof PORTABLE_GROUPS;
export const PORTABLE_GROUP_IDS = Object.keys(PORTABLE_GROUPS) as PortableGroup[];

/** The storage key of a setting that travels. */
export type PortableKey = (typeof PORTABLE_GROUPS)[PortableGroup][number];

/** The storage keys of some groups (all if none are given). */
export function portableKeys(groups: readonly PortableGroup[] = PORTABLE_GROUP_IDS): PortableKey[] {
  // A group this version does not know (an older or newer choice) brings no keys.
  return groups.flatMap((group) =>
    Object.hasOwn(PORTABLE_GROUPS, group) ? [...PORTABLE_GROUPS[group]] : [],
  );
}

/** Whether a key (from a file, a storage location, a change) is one of a setting that travels. */
export function isPortableKey(key: string): key is PortableKey {
  return groupOf(key) !== undefined;
}

export function groupOf(key: string): PortableGroup | undefined {
  return PORTABLE_GROUP_IDS.find((group) =>
    (PORTABLE_GROUPS[group] as readonly string[]).includes(key),
  );
}

/** Of everything stored, the settings that travel (and are set, with a value that fits). */
export function pickPortable(
  stored: Record<string, unknown>,
  groups: readonly PortableGroup[] = PORTABLE_GROUP_IDS,
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const key of portableKeys(groups)) {
    const value = stored[key] === undefined ? undefined : checkPortable(key, stored[key]);
    if (value !== undefined) picked[key] = value;
  }
  return picked;
}

/**
 * A setting from the browser's or Tab-Bat's sync, if it fits: a value that does not
 * counts as not there (the one here wins and is written back); a time ahead of this clock
 * counts as now, so that a device with its clock ahead does not win for good.
 */
function syncedValue(
  key: string,
  entry: SyncedSetting | undefined,
  now: number,
): SyncedSetting | undefined {
  if (!entry || typeof entry !== 'object' || typeof entry.t !== 'number') return undefined;
  if (!Number.isFinite(entry.t)) return undefined;
  const value = checkPortable(key, entry.v);
  if (value === undefined) return undefined;
  // The device it came from, only to name it: any text, cut to a name's length.
  const from = typeof entry.d === 'string' ? entry.d.slice(0, MAX_DEVICE_NAME_LENGTH) : undefined;
  return { v: value, t: Math.min(entry.t, now), ...(from ? { d: from } : {}) };
}

/** JSON with the keys of objects in order, so that `{a, b}` and `{b, a}` read the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  );
}

/** Whether two values of a setting are the same (objects with their keys in any order). */
export const sameSetting = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const same = sameSetting;

/** What taking over `incoming` would change, setting by setting. */
export function settingsChanges(
  current: Record<string, unknown>,
  incoming: Record<string, unknown>,
): { key: string; group: PortableGroup; from: unknown; to: unknown }[] {
  return Object.entries(incoming).flatMap(([key, to]) => {
    if (!isPortableKey(key)) return [];
    const group = groupOf(key)!;
    if (same(current[key], to)) return [];
    return [{ key, group, from: current[key], to }];
  });
}

/**
 * What taking over a change does that the user should see before: `loses` throws something
 * away (fewer backups delete the oldest; the size of the archive belongs to each list and
 * does not travel); `asks-less` drops a
 * question (private windows go without "keep its tabs?", many tabs open without asking);
 * `cleans-up-sooner` suggests deleting saved tabs where it did not, or younger ones;
 * `reads-pages` starts keeping the text of pages for the search. Settings come from files,
 * setup codes and storage locations, which someone else may have made. `from` is the value
 * in effect here (set or default).
 */
export type ChangeWarning = 'loses' | 'asks-less' | 'cleans-up-sooner' | 'reads-pages';

export function changeWarning(key: string, from: unknown, to: unknown): ChangeWarning | undefined {
  if (key === 'privateClose')
    return to === 'discard' && from !== 'discard' ? 'asks-less' : undefined;
  // Stored as "do not ask": true drops the question.
  if (key === 'privateMoveNoAsk' || key === 'privateLeaveNoAsk') {
    return to === true && from !== true ? 'asks-less' : undefined;
  }
  if (key === 'searchPageText') return to === true && from !== true ? 'reads-pages' : undefined;
  if (typeof from !== 'number' || typeof to !== 'number') return undefined;
  if (key === 'backupsKept') return to < from ? 'loses' : undefined;
  // 0: never asks.
  if (key === 'openWarningTabs') return to === 0 && from !== 0 ? 'asks-less' : undefined;
  // 0: never suggests.
  if (key === 'cleanupInterval') {
    return from === 0 && to !== 0 ? 'cleans-up-sooner' : undefined;
  }
  if (key === 'cleanupAge') return to < from ? 'cleans-up-sooner' : undefined;
  return undefined;
}

/**
 * The portable settings that need access the browser grants only when asked (an optional
 * permission of the manifest) with some value. The others that need one do not travel: the
 * containers (Firefox, `cookies`; the permission is the switch) and the backup into the
 * download folder (`downloads`) stay with each device.
 */
const SETTING_ACCESS = {
  // Switched on: all pages and `scripting`, the same in every browser.
  searchPageText: (value: unknown) => (value === true ? pageTextAccess() : undefined),
} satisfies Partial<Record<PortableKey, (value: unknown) => AccessRequest | undefined>>;

export type AccessSetting = keyof typeof SETTING_ACCESS;

const isAccessSetting = (key: string): key is AccessSetting => Object.hasOwn(SETTING_ACCESS, key);

/**
 * Of the changes taking over settings would make (or the values a file brings, as
 * `{ key, to }`), those that need access with their value, with it: asked for in the click
 * on "Take over", together with the addresses of an access.
 */
export function accessNeeded(
  changes: readonly { key: string; to: unknown }[],
): { key: AccessSetting; access: AccessRequest }[] {
  return changes.flatMap(({ key, to }) => {
    if (!isAccessSetting(key)) return [];
    const access = SETTING_ACCESS[key](to);
    return access ? [{ key, access }] : [];
  });
}

/**
 * The settings whose access is asked for in the click on "Take over": those `incoming`
 * changes that need access with their new value, and those it brings with the value they
 * already have here when the browser does not hold their access (`held`: the keys whose
 * access it holds). Without the second, a setting already on here without its access (taken
 * back in the browser, or switched on without it by an older version) would stay on with
 * nothing asked, and not work.
 */
export function accessToAsk(
  incoming: Record<string, unknown>,
  changes: readonly { key: string }[],
  held: ReadonlySet<string>,
): { key: AccessSetting; access: AccessRequest }[] {
  const changed = new Set(changes.map(({ key }) => key));
  return accessNeeded(Object.entries(incoming).map(([key, to]) => ({ key, to }))).filter(
    ({ key }) => changed.has(key) || !held.has(key),
  );
}

/**
 * The settings a storage location brings, split: `taken`, those this device takes in by
 * itself; `held`, the changes a settings file would be shown with a warning for. Nobody is
 * there to see a warning when a sync round runs, and whoever holds the storage key (or a
 * device of one's own set up otherwise on purpose) could so drop a question here or have
 * something deleted. Such a setting stays as it is on this device until the user takes it
 * over or changes it here (`settings-waiting.ts`); changes in the other direction (asking
 * again, keeping more) are taken as every other setting. `effective`: the values in effect
 * here (set or default).
 */
export function splitIncoming<T extends { v: unknown }>(
  effective: Record<string, unknown>,
  incoming: Record<string, T>,
): { taken: Record<string, T>; held: Record<string, T> } {
  const taken: Record<string, T> = {};
  const held: Record<string, T> = {};
  for (const [key, entry] of Object.entries(incoming)) {
    const warned = changeWarning(key, own(effective, key), entry.v) !== undefined;
    setOwn(warned ? held : taken, key, entry);
  }
  return { taken, held };
}

// --- Files and setup codes ----------------------------------------------------------------

export const SETTINGS_FORMAT = 'tab-bat-settings';
export const SETTINGS_VERSION = 1;
const CODE_PREFIX = 'TBS1-';

/** The Tab-Bat server as it travels: its address, its token, and whether it is switched on. */
export type ServerAccess = NonNullable<ServerConfig['server']>;

/** The sync access: the settings to reach the storage, the Tab-Bat server, and the key. */
export interface SyncAccess {
  sync: Omit<SyncSettings, 'machineName'>;
  /**
   * The Tab-Bat server, if one is set up (since 1.1.0). Optional, so that files without it
   * still read; an older version reading a file with it leaves it out (`syncAccessOf` takes
   * only the fields it knows), so the file's version stays 1.
   */
  server?: ServerAccess;
  /** The key as raw bytes (base64), if it could be read here (made since 0.29.0). */
  key?: string;
  /** Its key check (JSON text), so that the other computer can check it. */
  keyCheck?: string;
}

/** A sync access encrypted with a password (PBKDF2 and AES-GCM). */
export interface SealedAccess {
  salt: string;
  iv: string;
  data: string;
}

export interface SettingsFile {
  format: typeof SETTINGS_FORMAT;
  version: number;
  createdAt: number;
  settings: Record<string, unknown>;
  /** The sync access, encrypted with a password. Read from either field of the file. */
  access?: SealedAccess;
  /**
   * The same for an access that names no file location, only a Tab-Bat server (#178).
   * Written under its own field: 1.0.0 knows only `access` and the server not at all, so
   * there it would read as an access to no storage location and replace the key and the
   * WebDAV setup of that device by nothing. 1.0.0 takes the settings of such a file and
   * leaves its sync as it is.
   */
  serverAccess?: SealedAccess;
}

/** Whether an access names a file location (WebDAV or a folder), not only a server. */
export function namesFileLocation(access: SyncAccess): boolean {
  return connectedTargets(access.sync).length > 0;
}

export async function makeSettingsFile(
  settings: Record<string, unknown>,
  access?: { value: SyncAccess; password: string },
  now = Date.now(),
): Promise<SettingsFile> {
  const file: SettingsFile = {
    format: SETTINGS_FORMAT,
    version: SETTINGS_VERSION,
    createdAt: now,
    settings: pickPortable(settings),
  };
  if (access) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFromPassphrase(access.password, salt);
    const data = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(JSON.stringify(access.value)),
      ),
    );
    const sealed = { salt: toBase64(salt), iv: toBase64(iv), data: toBase64(data) };
    if (namesFileLocation(access.value)) file.access = sealed;
    else file.serverAccess = sealed;
  }
  return file;
}

export class SettingsFileError extends Error {
  constructor(readonly reason: 'not-settings' | 'newer' | 'wrong-password') {
    super(reason);
  }
}

/** Reads a settings file; unknown settings are left out. */
export function parseSettingsFile(text: string): SettingsFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SettingsFileError('not-settings');
  }
  if (
    !isRecord(raw) ||
    raw.format !== SETTINGS_FORMAT ||
    !Number.isSafeInteger(raw.version) ||
    Number(raw.version) < 1
  ) {
    throw new SettingsFileError('not-settings');
  }
  const version = Number(raw.version);
  if (version > SETTINGS_VERSION) throw new SettingsFileError('newer');
  // Either field, read as `access`: the server-only one differs for 1.0.0 only (#178).
  const sealed = sealedOf(raw.access) ?? sealedOf(raw.serverAccess);
  return {
    format: SETTINGS_FORMAT,
    version,
    createdAt: isStamp(raw.createdAt) ? raw.createdAt : 0,
    settings: pickPortable(isRecord(raw.settings) ? raw.settings : {}),
    ...(sealed ? { access: sealed } : {}),
  };
}

/** Only the three texts of an encrypted access; anything else is no access. */
function sealedOf(value: unknown): SealedAccess | undefined {
  return isRecord(value) &&
    typeof value.salt === 'string' &&
    typeof value.iv === 'string' &&
    typeof value.data === 'string'
    ? { salt: value.salt, iv: value.iv, data: value.data }
    : undefined;
}

const isTarget = (value: unknown): value is SyncTarget => value === 'webdav' || value === 'local';

/** Text of at most the length of a text from outside. */
const isBoundedText = (field: unknown): field is string =>
  typeof field === 'string' && field.length <= MAX_TEXT_LENGTH;

/**
 * The Tab-Bat server of an access, as a new object of its known fields: an address, a token
 * that is not empty, and maybe whether it is switched on. Undefined if it does not fit.
 */
function serverAccessOf(value: unknown): ServerAccess | undefined {
  if (!isRecord(value)) return undefined;
  const { url, token, enabled } = value;
  if (!isBoundedText(url) || !isWebUrl(url)) return undefined;
  if (!isBoundedText(token) || token === '') return undefined;
  if (enabled !== undefined && typeof enabled !== 'boolean') return undefined;
  return { url, token, ...(enabled !== undefined ? { enabled } : {}) };
}

/**
 * The sync access of a file, as a new object of the known fields only: it is spread into the
 * sync setting, so nothing else may come along. Undefined if it does not have the shape; a
 * server that does not fit makes the whole access not fit, as a field of the sync does.
 */
export function syncAccessOf(value: unknown): SyncAccess | undefined {
  if (!isRecord(value) || !isRecord(value.sync)) return undefined;
  const sync = value.sync;
  const text = isBoundedText;
  if (!text(sync.url) || !text(sync.user) || !text(sync.password) || !text(sync.folder)) {
    return undefined;
  }
  if (sync.encryption !== 'none' && sync.encryption !== 'key' && sync.encryption !== 'passphrase') {
    return undefined;
  }
  if (sync.target !== 'off' && !isTarget(sync.target)) return undefined;
  if (
    sync.connected !== undefined &&
    !(Array.isArray(sync.connected) && sync.connected.every(isTarget))
  ) {
    return undefined;
  }
  if (value.key !== undefined && !text(value.key)) return undefined;
  if (value.keyCheck !== undefined && !text(value.keyCheck)) return undefined;
  const server = value.server === undefined ? undefined : serverAccessOf(value.server);
  if (value.server !== undefined && !server) return undefined;
  const flag = (field: unknown) => (typeof field === 'boolean' ? field : undefined);
  const webdav = flag(sync.webdav);
  const local = flag(sync.local);
  const keyChangedAt = isStamp(sync.keyChangedAt) ? sync.keyChangedAt : undefined;
  return {
    sync: {
      target: sync.target as SyncAccess['sync']['target'],
      ...(sync.connected !== undefined ? { connected: [...(sync.connected as SyncTarget[])] } : {}),
      ...(webdav !== undefined ? { webdav } : {}),
      ...(local !== undefined ? { local } : {}),
      ...(keyChangedAt !== undefined ? { keyChangedAt } : {}),
      url: sync.url as string,
      user: sync.user as string,
      password: sync.password as string,
      folder: sync.folder as string,
      encryption: sync.encryption,
    },
    ...(server ? { server } : {}),
    ...(value.key !== undefined ? { key: value.key as string } : {}),
    ...(value.keyCheck !== undefined ? { keyCheck: value.keyCheck as string } : {}),
  };
}

/** The server of this device as it goes into an access: its known fields only. */
export function serverAccessOfConfig(config: ServerConfig): ServerAccess | undefined {
  return config.server ? serverAccessOf(config.server) : undefined;
}

/**
 * What taking over the server of an access does on this device: `none` when the access has
 * none, or names the same one (address and token) as is set up here and nothing to switch
 * on; `switch-on` when it is the same one, switched off here and on in the access (the
 * preview says so); `set` when none is set up here; `replace` when another one is, whose
 * address the preview names before. As with WebDAV, the access switches a storage location
 * on; it never switches off the same server here: one switched off in the access stays on
 * here (switched off where the file was made, it may still be wanted here).
 */
export type ServerTakeover =
  | { kind: 'none' }
  | { kind: 'switch-on'; server: ServerAccess }
  | { kind: 'set'; server: ServerAccess }
  | { kind: 'replace'; server: ServerAccess; from: string };

export function serverTakeover(
  own: ServerConfig,
  incoming: ServerAccess | undefined,
): ServerTakeover {
  if (!incoming) return { kind: 'none' };
  const here = own.server;
  if (!here) return { kind: 'set', server: incoming };
  if (here.url === incoming.url && here.token === incoming.token) {
    return here.enabled === false && incoming.enabled !== false
      ? { kind: 'switch-on', server: { ...here, enabled: true } }
      : { kind: 'none' };
  }
  return { kind: 'replace', server: incoming, from: here.url };
}

export async function openAccess(file: SettingsFile, password: string): Promise<SyncAccess> {
  const sealed = file.access ?? file.serverAccess;
  if (!sealed) throw new SettingsFileError('not-settings');
  let plain: ArrayBuffer;
  try {
    const key = await keyFromPassphrase(password, fromBase64(sealed.salt));
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(sealed.iv) },
      key,
      fromBase64(sealed.data),
    );
  } catch {
    throw new SettingsFileError('wrong-password');
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new SettingsFileError('not-settings');
  }
  const access = syncAccessOf(value);
  if (!access) throw new SettingsFileError('not-settings');
  return access;
}

/**
 * The sync setting of this device after taking over `access` (`own`: the one here). An access
 * naming a file location replaces the one here with its own (a local folder has to be chosen
 * again here); one with only a Tab-Bat server leaves WebDAV and the folder here as they are
 * and brings only its kind of encryption, with its key (#178).
 */
export function syncAfterTakeover(own: SyncSettings, access: SyncAccess): SyncSettings {
  if (!namesFileLocation(access)) {
    return access.key ? { ...own, encryption: access.sync.encryption } : own;
  }
  const connected = connectedTargets({ ...own, ...access.sync }).filter(
    (target) => target !== 'local',
  );
  return {
    ...access.sync,
    machineName: own.machineName,
    connected,
    target: connected[0] ?? 'off',
  };
}

/** A settings file as one line of text to copy (`TBS1-…`). */
export async function toSetupCode(file: SettingsFile): Promise<string> {
  return CODE_PREFIX + toBase64(await gzipText(JSON.stringify(file)));
}

export function isSetupCode(text: string): boolean {
  return text.trim().startsWith(CODE_PREFIX);
}

export async function fromSetupCode(code: string): Promise<SettingsFile> {
  const clean = code.trim().replace(/\s+/g, '');
  if (!clean.startsWith(CODE_PREFIX)) throw new SettingsFileError('not-settings');
  try {
    return parseSettingsFile(await gunzipText(fromBase64(clean.slice(CODE_PREFIX.length))));
  } catch (error) {
    if (error instanceof SettingsFileError) throw error;
    throw new SettingsFileError('not-settings');
  }
}

// --- Through Tab-Bat's sync ----------------------------------------------------------------

/** A synced setting: its value, when it was changed, and the name of the device that did. */
export interface SyncedSetting {
  v: unknown;
  t: number;
  /** The device's name (older versions leave it out); only shown, never used to decide. */
  d?: string;
}

/**
 * The settings of a synced copy with those of `changes` that are not older than the copy's
 * own: a setting changed elsewhere later stays as it is there. One still as it was `compared`
 * with here (`reconcileSettings`) has been decided on: its time, if from a clock ahead, would
 * else win over the one that sets it right.
 */
export function withNewer(
  copy: Record<string, SyncedSetting>,
  changes: Record<string, SyncedSetting>,
  compared: Record<string, SyncedSetting> = {},
): Record<string, SyncedSetting> {
  const next = { ...copy };
  for (const [key, entry] of Object.entries(changes)) {
    const there = own(copy, key);
    const decided = same(there, own(compared, key));
    if (there === undefined || decided || !(there.t > entry.t)) setOwn(next, key, entry);
  }
  return next;
}

/**
 * The key of a setting in the browser's sync, where older versions put it (read once more,
 * see `retireBrowserSync`); the sync area holds nothing else of Tab-Bat.
 */
export const syncedKey = (key: string) => `tb:${key}`;

/**
 * What to do to bring this browser and a synced copy together: per setting, the one
 * changed last wins. A setting this browser never changed (`times` has no entry) takes the
 * synced one; one only this browser has goes up. `times`: the times of here to set right.
 */
export function reconcileSettings(
  keys: readonly PortableKey[],
  local: Record<string, unknown>,
  times: Record<string, number>,
  synced: Record<string, SyncedSetting | undefined>,
  now = Date.now(),
  /** The time each setting had here when this device last sent it to this copy. */
  sent: Record<string, number> = {},
): {
  toLocal: Record<string, SyncedSetting>;
  toSync: Record<string, SyncedSetting>;
  times: Record<string, number>;
} {
  const toLocal: Record<string, SyncedSetting> = {};
  const toSync: Record<string, SyncedSetting> = {};
  const rightTimes: Record<string, number> = {};
  for (const key of keys) {
    const remote = syncedValue(key, synced[key], now);
    const value = local[key];
    // Changed here while this clock was ahead: as one of now.
    const changedAt = Math.min(times[key] ?? 0, now);
    if ((times[key] ?? 0) > now) rightTimes[key] = now;
    // A stamp from a clock that is ahead: counted as now, and written back as now, so that
    // it leaves the synced copy. Left there, it would count as now again in every round and
    // win over each later change here until real time caught up with it.
    const ahead = remote !== undefined && (synced[key]?.t ?? 0) > now;
    if (remote && same(remote.v, value)) {
      if (ahead) toSync[key] = remote;
      if (remote.t < changedAt) {
        // Sent with this time already: this clock is ahead, and another device set the time
        // right. Taken over, or this value would go out again over each later change there.
        if (own(sent, key) === times[key]) rightTimes[key] = remote.t;
        // Not sent yet: changed here and changed back, later than what others may have done
        // since. It goes out with its own time.
        else toSync[key] = { v: value, t: changedAt };
      }
      continue;
    }
    if (remote && remote.t > changedAt) {
      toLocal[key] = remote;
      if (ahead) toSync[key] = remote;
    } else if (value !== undefined) toSync[key] = { v: value, t: changedAt || now };
  }
  return { toLocal, toSync, times: rightTimes };
}
