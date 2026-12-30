/**
 * The sync with the storage locations: when rounds run (a change, an alarm,
 * the live connection to the server), and what a round does (`sync-round.ts`). The lists
 * go through `list-sync.ts`; what lies in a place:
 *
 *     <folder>/keycheck.json              when encrypted (see format.ts)
 *     <folder>/lists/<list id>/…          the lists: description, events, snapshots
 *     <folder>/devices/<device id>.json   each device's note
 *     <folder>/backups/<device id>/…      each device's daily backup
 *     <folder>/_removed/<device>--<time>/ own files put aside after a new key
 *
 * The places are WebDAV, a local folder and the Tab-Bat server, side by side, with
 * the same key.
 */
import { errorForLog } from '../diagnostics';
import { addressAccess, consentAccess } from '../permissions';
import { isFirefox } from '../platform';
import { browser } from 'wxt/browser';
import { settingsTimes, syncSettingsFile } from './settings-sync';
import type { BackupData } from '../backup';
import { t } from '../i18n';
import {
  editValue,
  machineIdSetting,
  serverSetting,
  syncSetting,
  syncStatusSetting,
  syncTargets,
  type SyncSettings,
  type SyncStatus,
  type SyncTarget,
} from '../settings';
import { followPlace, keyCheckThere, parseKeyCheck } from '../sync/connect';
import { keyMatches, type MachineInfo } from '../sync/format';
import {
  keyFollowed,
  loadKeptKey,
  loadKeyCheck,
  loadSyncFolder,
  loadSyncKey,
  saveKeyCheck,
} from '../sync/keystore';
import { isUnknown, sealedThere } from '../sync/place-sealed';
import { isJoinRequest, JOIN_FOLDER, joinExpired } from '../sync/join';
import { isDeviceId, isRecord, newDeviceId, parseAs, type DeviceId } from '../guards';
import { UNKNOWN, unknownOnError } from '../unknown';
import { folderAccess, LocalFolder } from '../sync/local-folder';
import { browserName, defaultMachineName } from '../sync/machine-label';
import { within, type SyncStore } from '../sync/store';
import { onThisComputer } from '../sync/insecure';
import {
  openBackupToAdd,
  type BackupRequest,
  type BackupToAdd,
  type LocationKind,
  type OpenedLocation,
} from '../sync/location-backups';
import { hostOf } from '../backup-overview';
import { LIVE_FAILURES_HINT, nextLiveFailures, showLiveHint } from '../sync/live-hint';
import { ServerLog } from '../lists/event-log';
import { placeIdOf } from '../lists/replica';
import { placesSetUp, withoutPlaces, type ForgetPlace } from '../sync/forget';
import { TabBatServer } from '../shared/server-client';
import type { ListPlace, ListSync } from './list-sync';
import { syncRound, type RoundDeps } from './sync-round';
import {
  addCounts,
  cleanLocationBackups,
  NOTHING_COUNTED,
  laterRun,
  runCleanupJobs,
  type BackupCleanup,
  type CleanupCount,
  type CleanupRunDeps,
} from './backup-cleanup';
import { WebDav } from '../sync/webdav';
import type { ListId, TreeNode } from '../tree/types';

const ALARM = 'tab-bat-sync';
/** Shortly after a change: sooner than the next round, but not for every single change. */
const SOON_ALARM = 'tab-bat-sync-soon';
const SOON_MS = 30_000;
/** With the server: a change goes out this soon, news from it is read this soon. */
const QUICK_MS = 800;
const LIVE_MS = 150;
/** A message this often keeps the connection, and Chrome's background, awake. */
const KEEP_ALIVE_MS = 20_000;
const RECONNECT_MS = 5_000;
/** How often it looks anyway: uploads a changed tree, reads the others. */
const PERIOD_MINUTES = 2;
/** A live connection open at least this long held; a shorter one counts as refused. */
const LIVE_HELD_MS = 30_000;

/**
 * How long to wait before connecting live again: 5 seconds after a connection that held,
 * then twice as long after each refused one, up to the period of the rounds (which look
 * anyway). A proxy that never passes the connection on then costs a try every two minutes,
 * not every five seconds.
 */
export function reconnectDelay(failures: number): number {
  return Math.min(RECONNECT_MS * 2 ** Math.max(0, failures - 1), PERIOD_MINUTES * 60_000);
}

/** Whether a live connection held: it opened, and stayed open a while. */
export function liveLasted(openedAt: number | undefined, closedAt: number): boolean {
  return openedAt !== undefined && closedAt - openedAt >= LIVE_HELD_MS;
}

/**
 * News from the server starts a quick round at most this often: a server (or a participant
 * writing all the time) that sends message after message gets one round every few seconds,
 * not one per message.
 */
const LIVE_EVERY_MS = 2_000;

/** How long until the quick round for news from the server, after the last one at `last`. */
export function liveDelay(now: number, last: number): number {
  return Math.max(LIVE_MS, last + LIVE_EVERY_MS - now);
}

/** Looking again when Tab-Bat comes to the front, at most this often. */
const REFRESH_MS = 20_000;

/** Another computer's tree, as shown in the tree window. */
export interface RemoteTree {
  /** Its folder in the target (its machine id, unless the file is damaged). */
  folder?: string;
  machine: MachineInfo;
  writtenAt: number;
  nodes: TreeNode[];
  /** Why it could not be read (newer Tab-Bat, wrong key …); then `nodes` is empty. */
  error?: string;
}

export interface SyncEngine {
  /** The tree changed; it goes up at the next round. */
  changed(): void;
  /** An alarm went off (registered at the worker's start). */
  alarm(name: string): void;
  /** A round right now (the "sync now" button, a view that opened). */
  now(): Promise<void>;
  /** The browser is online again: the live connection to the server, at once. */
  online(): void;
  /** The other computers as last read. */
  remotes(): RemoteTree[];
  /** Tab-Bat came to the front: read the others again, unless that was just now. */
  refresh(): void;
  /**
   * The developer menu (decision 0021): the next round fails at this place as an unreachable
   * one does, before anything is read or written there; a round starts now.
   */
  failOnce(place: SyncTarget | 'server'): void;
  /**
   * Storage locations are being forgotten (#172), called before their settings go: a round
   * running now no longer writes them into the status, and the live connection to a forgotten
   * server closes. Until one of them is set up again.
   */
  forgetting(places: readonly ForgetPlace[]): void;
  /**
   * Their settings are gone: once the round running now ended, what the lists' records know
   * of them is forgotten, before the next round starts; then a round, without them.
   */
  forgotten(places: readonly ForgetPlace[]): Promise<void>;
  /**
   * The lists to be taken out of older backups (`backup-cleanup.ts`), between rounds: this
   * device's automatic backups and its daily backups in the storage locations that still wait.
   * With `only`, that list's job alone. Gives what each list's run did. Each storage
   * location's part also runs by itself as soon as its part of a round worked, and what still
   * waits after every full round.
   */
  cleanBackups(only?: ListId): Promise<Map<ListId, BackupCleanup>>;
  /**
   * What every cleanup run since the engine started did for a list, added up (in memory only,
   * counts only): a caller takes it before and after its cleanup, so that a run of a round that
   * did the work meanwhile counts too (`cleanedBy`).
   */
  cleaned(listId: ListId): CleanupCount;
}

/** What a place made to fail says: the browser's words for no network. */
function simulatedFailure(): Error {
  return new TypeError('Failed to fetch');
}

/** A target as set in the settings, or why it cannot be used right now. */
async function openStore(
  settings: SyncSettings,
  target: SyncTarget,
): Promise<{ store: SyncStore; folder: string } | { error: string }> {
  const folder = settings.folder.replace(/^\/+|\/+$/g, '') || 'Tab-Bat';
  if (target === 'local') {
    const handle = await loadSyncFolder();
    if (!handle) return { error: 'no-folder' };
    // ignore: unknown access counts as none: said as such, nothing is synced there.
    if ((await folderAccess(handle).catch(() => 'denied')) !== 'granted') {
      return { error: 'folder-access' };
    }
    return { store: new LocalFolder(handle), folder };
  }
  // Unknown access counts as none: said as such, nothing is synced there.
  const missing = await addressAccess(settings.url, isFirefox, (access) =>
    browser.permissions.contains(access),
  );
  if (missing) return { error: missing };
  if (!(await mayCarryOut())) return { error: 'no-consent' };
  return { store: new WebDav(settings.url, settings.user, settings.password), folder };
}

/**
 * The Tab-Bat server set up and switched on, to talk to: undefined when there is none.
 * Throws when it may not be used now (no access to its address, or in Firefox no consent).
 */
async function openServer(): Promise<TabBatServer | undefined> {
  const server = (await serverSetting.getValue()).server;
  if (!server || server.enabled === false) return undefined;
  // Unknown access counts as none: the server is left out, said as such.
  const missing = await addressAccess(server.url, isFirefox, (access) =>
    browser.permissions.contains(access),
  );
  if (missing) throw new Error(missing);
  if (!(await mayCarryOut())) throw new Error('no-consent');
  return new TabBatServer(server.url, server.token);
}

/** The storage locations a full round goes to: those set up and switched on, the server last. */
async function placesOn(settings: SyncSettings): Promise<LocationKind[]> {
  const server = (await serverSetting.getValue()).server;
  return [
    ...syncTargets(settings),
    ...(server && server.enabled !== false ? (['server'] as const) : []),
  ];
}

/** The storage locations set up now, switched on or not. */
export async function locationsSetUp(): Promise<LocationKind[]> {
  return placesSetUp(await syncSetting.getValue(), await serverSetting.getValue());
}

/**
 * Every storage location this device syncs with, opened to read its daily backups (⋯ →
 * "Backup from a storage location …"), or why it cannot be read now. Each one on its own:
 * one that fails leaves the others.
 */
export async function openLocations(): Promise<OpenedLocation[]> {
  const settings = await syncSetting.getValue();
  const opened: OpenedLocation[] = [];
  for (const target of syncTargets(settings)) {
    // ignore: a folder not readable now: shown without its name.
    const handle = target === 'local' ? await loadSyncFolder().catch(() => undefined) : undefined;
    const name = target === 'webdav' ? hostOf(settings.url) : handle?.name;
    const head = { place: target, ...(name ? { name } : {}) };
    const store = await openStore(settings, target).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : String(error),
    }));
    opened.push(
      'store' in store
        ? { ...head, store: within(store.store, store.folder) }
        : { ...head, error: store.error },
    );
  }
  const url = (await serverSetting.getValue()).server?.url;
  const head = { place: 'server' as const, ...(url ? { name: hostOf(url) } : {}) };
  try {
    const server = await openServer();
    if (server) opened.push({ ...head, store: server });
  } catch (error) {
    opened.push({ ...head, error: error instanceof Error ? error.message : String(error) });
  }
  return opened;
}

/**
 * One of these backups opened to be added, with this device's key and settings: with
 * encryption set here, one that is not encrypted is said to be so, whatever lies there.
 */
export async function openBackupHere(request: BackupRequest, code: unknown): Promise<BackupToAdd> {
  const encryptedHere = (await syncSetting.getValue()).encryption !== 'none';
  return openBackupToAdd(await openLocations(), request, code, loadSyncKey, encryptedHere);
}

/**
 * Firefox: whether the lists may go out to a WebDAV or Tab-Bat server location, the consent
 * to send browsing activity (decision 0015). Taken back in the add-ons manager, the sync
 * there pauses with a message; nothing is deleted. Chrome has no such consent.
 */
async function mayCarryOut(): Promise<boolean> {
  if (!isFirefox) return true;
  // ignore: unknown counts as not given: nothing is sent, said as such.
  return browser.permissions.contains(consentAccess()).catch(() => false);
}

export function startSyncEngine({
  backup: makeBackup,
  lists,
  onRemotes,
  onNotice,
  log,
  cleanups,
}: {
  /** A backup of everything, private lists sealed. */
  backup: () => Promise<BackupData>;
  /**
   * The lists to be taken out of older backups: the stored jobs, the lists, and the browser's
   * automatic backups. Without it, nothing is cleaned.
   */
  cleanups?: Pick<CleanupRunDeps, 'jobs' | 'editJobs' | 'lists' | 'browser'>;
  /** The lists in the places: what each round brings together. */
  lists: ListSync;
  onRemotes: (remotes: RemoteTree[]) => void;
  onNotice: (text: string) => void;
  log: (kind: string, data?: Record<string, unknown>) => void;
}): SyncEngine {
  let lastRound = 0;
  let soonPending = false;
  let running: Promise<void> | undefined;
  /**
   * A round asked for while another runs: it starts once that one ended, and what is asked
   * for meanwhile joins it (it has not started yet, so it reads everything as it is then).
   * Several wishes while a round runs (a settings change, "Sync now") make one round after
   * it, not one each.
   */
  let queued: { quick: boolean; done: Promise<void> } | undefined;
  let remotes: RemoteTree[] = [];
  /**
   * Storage locations forgotten here (#172) and not set up again since: nothing the rounds
   * write about them reaches the status, also from a round that started before.
   */
  const forgotten = new Set<ForgetPlace>();
  /** The storage locations the round running now goes to (a quick one: the server). */
  let roundGoesTo: readonly ForgetPlace[] = [];
  /** While a round runs: the storage locations whose own part of it has worked. */
  let readyInRound: Set<LocationKind> | undefined;
  /** The cleanup run going on, or the last one: the next one starts after it. */
  let cleaning: Promise<unknown> = Promise.resolve();
  /** What the cleanup runs did per list, added up (`cleaned`). */
  const cleanedSoFar = new Map<ListId, CleanupCount>();

  /** The status changed as it is when the change runs: the live hint may write meanwhile. */
  async function status(change: Partial<SyncStatus>): Promise<void> {
    // Every storage location the round went to was forgotten meanwhile ("Forget all"): its
    // times, the lists' problem and the heading were of them alone, and a storage location
    // connected later would show them as its own.
    if (roundGoesTo.length > 0 && roundGoesTo.every((place) => forgotten.has(place))) return;
    await editValue(syncStatusSetting, (current) => ({
      ...current,
      ...withoutPlaces(change, forgotten),
    }));
  }

  /** The round marked as running is over (or never was): the mark goes. */
  async function notSyncing(): Promise<void> {
    await editValue(syncStatusSetting, (current) => {
      if (current.syncing === undefined) return current;
      const next = { ...current };
      delete next.syncing;
      return next;
    });
  }

  /**
   * The places a full round goes to, for the status to show them as syncing. Quick rounds
   * (the server, after each change) are not marked: they take a moment and follow every
   * change, so the status would blink with each one.
   */
  const roundPlaces = placesOn;

  async function machineId(): Promise<DeviceId> {
    const stored = await machineIdSetting.getValue();
    // Stored by an older version: taken only as the id it must be (a path segment, a key).
    if (isDeviceId(stored)) return stored;
    const id = newDeviceId();
    await machineIdSetting.setValue(id);
    return id;
  }

  /** Where the round is, so that a problem says which step and place it was (0.37.1). */
  const progress = { stage: '' };

  /** Places the developer menu made fail in the next round that opens them. */
  const failing = new Set<SyncTarget | 'server'>();

  const roundDeps: RoundDeps = {
    serverPlace: () =>
      failing.delete('server') ? Promise.reject(simulatedFailure()) : serverPlace(),
    live,
    loadKey: loadSyncKey,
    checks: { load: loadKeyCheck, save: saveKeyCheck },
    followKey: async (place, store, folder) => {
      const { key, check, follow } = await loadKeptKey();
      const how = follow[place];
      if (!how || !key || !check) return;
      const machine = { folder, machineId: await machineId(), now: Date.now() };
      const result = await followPlace(key, check, how, store, machine);
      await keyFollowed(place, check);
      log('sync-key-followed', { place, result });
    },
    openStore: (settings, target) =>
      failing.delete(target) ? Promise.reject(simulatedFailure()) : openStore(settings, target),
    machine: async (settings) => {
      const id = await machineId();
      return {
        id,
        // Already written for the shared trees to come: one per computer for now.
        session: id,
        name:
          settings.machineName ||
          defaultMachineName(
            // ignore: unknown system: a name without it.
            (await browser.runtime.getPlatformInfo().catch(() => undefined))?.os,
            browserName(),
          ),
        browser: browserName(),
        app: browser.runtime.getManifest().version,
      };
    },
    status: () => syncStatusSetting.getValue(),
    // The round writes places as it read them; the live state may have changed meanwhile.
    // Only for a server in what it writes, or with the hint to show: none is added otherwise.
    setStatus: (change) =>
      status(
        change.places &&
          (change.places.server || showLiveHint(liveFailures)) &&
          change.places.server?.liveRefused !== showLiveHint(liveFailures)
          ? {
              ...change,
              places: {
                ...change.places,
                server: { ...change.places.server, liveRefused: showLiveHint(liveFailures) },
              },
            }
          : change,
      ),
    backup: makeBackup,
    noticeJoinRequests,
    syncSettings: syncSettingsFile,
    lists,
    onRemotes: (found) => {
      remotes = found;
      onRemotes(remotes);
    },
    log,
    now: Date.now,
    // A storage location's own part of the round worked: its part of the cleanup jobs now,
    // not held back by a place that is slow or away (it waits on its own).
    placeReady: (place) => {
      readyInRound?.add(place);
      return runCleanups(undefined, [place]).then(
        () => undefined,
        (error: unknown) => log('backups-clean-error', { message: errorForLog(error) }),
      );
    },
  };

  async function round(settings: SyncSettings, quick = false): Promise<void> {
    const result = await syncRound(roundDeps, settings, quick, progress);
    // Switched off: the other computers are no longer shown.
    if (result === 'off' && remotes.length > 0) {
      remotes = [];
      onRemotes(remotes);
    }
  }

  /**
   * The Tab-Bat server as a place for the lists, when one is connected: its files and
   * its events. A key check is put there by the first device.
   */
  async function serverPlace(): Promise<ListPlace | undefined> {
    // Not allowed: left out this round, and said; the other places go on.
    const api = await openServer();
    if (!api) return undefined;
    const { key, check } = await loadKeptKey();
    const parsed = parseKeyCheck(check);
    // Without encryption here, a check left from an earlier key would mark the server as
    // encrypted, and this device would then write nothing there.
    if (key && check && parsed && (await syncSetting.getValue()).encryption !== 'none') {
      // Only where the server surely has none: one not read now may be another key's check,
      // and one there but not readable (an empty file too) is unknown, not none.
      const there = await unknownOnError(api.get('keycheck.json'));
      if (
        there !== UNKNOWN &&
        keyCheckThere(there) === 'none' &&
        (await keyMatches(key, parsed)) &&
        // Encrypted files of another key, their check missing: the round says so. Looking
        // around takes a while: the check may have come back meanwhile.
        !isUnknown(await sealedThere(api, '', key, { machineId: await machineId() })) &&
        (await api.get('keycheck.json')) === undefined
      ) {
        await api.put('keycheck.json', check);
      }
    }
    return { id: placeIdOf('server'), store: api, log: new ServerLog(api) };
  }

  /** Requests to join: a notice once each; old ones are cleared away. */
  const noticedJoins = new Set<string>();
  void browser.storage.session
    ?.get('noticedJoins')
    .then((stored) => {
      for (const id of (stored.noticedJoins as string[] | undefined) ?? []) noticedJoins.add(id);
    })
    // ignore: not readable: a request may be told about once more.
    .catch(() => undefined);
  async function noticeJoinRequests(store: SyncStore, folder: string): Promise<void> {
    for (const entry of await store.list(`${folder}/${JOIN_FOLDER}`)) {
      if (!entry.folder) continue;
      const path = `${folder}/${JOIN_FOLDER}/${entry.name}`;
      const text = await store.get(`${path}/request.json`);
      // Only a request of its shape; anything else goes once it is known to be old.
      const request = text ? parseAs(text, isJoinRequest) : undefined;
      const now = Date.now();
      if (!request || joinExpired(request, now)) {
        const modified = request
          ? undefined
          : (entry.modified ??
            // ignore: age unknown: not taken as expired, nothing deleted.
            (await store.stat(`${path}/request.json`).catch(() => undefined))?.modified);
        if (joinExpired(request ?? { modified }, now)) await store.delete(path);
        continue;
      }
      if (noticedJoins.has(entry.name) || (await store.stat(`${path}/answer.json`))) continue;
      noticedJoins.add(entry.name);
      // ignore: kept in memory only: a request may be told about once more after a sleep.
      void browser.storage.session?.set({ noticedJoins: [...noticedJoins] }).catch(() => undefined);
      onNotice(t.background.syncJoinRequest(request.name || request.browser));
    }
  }

  // --- Live with the server -------------------------------------------------------

  let socket: WebSocket | undefined;
  let socketFor = '';
  let quickTimer: ReturnType<typeof setTimeout> | undefined;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  /** Live connections in a row that did not hold. */
  let liveFailures = 0;

  /** Sets the count and tells the settings when the hint appears or goes. */
  function setLiveFailures(count: number) {
    const before = showLiveHint(liveFailures);
    liveFailures = count;
    if (showLiveHint(count) === before) return;
    void editValue(syncStatusSetting, (current) =>
      // A server forgotten, or gone from the status: the hint going adds nothing back.
      forgotten.has('server') || (!current.places?.server && !showLiveHint(count))
        ? current
        : {
            ...current,
            places: {
              ...current.places,
              server: { ...current.places?.server, liveRefused: showLiveHint(count) },
            },
          },
    )
      // ignore: the hint is not written now.
      .catch(() => undefined); // The hint is only a hint; the next change writes it again.
  }

  /** When the quick round asked for starts, while one is asked for. */
  let quickAt: number | undefined;
  /** When the last quick round for news from the server was set to start. */
  let liveAt = -Infinity;

  /** A quick round with the server only, shortly; several wishes make one round. */
  function quickSoon(delay = QUICK_MS) {
    clearTimeout(quickTimer);
    quickAt = Date.now() + delay;
    quickTimer = setTimeout(() => {
      quickAt = undefined;
      void now(true);
    }, delay);
  }

  /**
   * News from the server: a quick round soon, unless one is coming anyway (it reads this
   * news too). Never put off by the next message, and at most one per `LIVE_EVERY_MS`.
   */
  function newsSoon() {
    if (quickAt !== undefined) return;
    const delay = liveDelay(Date.now(), liveAt);
    liveAt = Date.now() + delay;
    quickSoon(delay);
  }

  /**
   * Keeps a WebSocket to the server open while it is a place: it says when another device
   * wrote to a list, and its traffic keeps Chrome's background awake.
   */
  function live(place: ListPlace | undefined) {
    const api = place?.store instanceof TabBatServer ? place.store : undefined;
    const rooms = lists.ids();
    const key = api ? `${api.liveKey()}|${rooms.join(',')}` : '';
    if (socketFor === key && socket && socket.readyState <= WebSocket.OPEN) return;
    closeSocket();
    if (!api) {
      setLiveFailures(0);
      return;
    }
    // Offline for sure: a connection could only fail, and the browser logs every failed one
    // as an error of the extension, which no code can catch. Coming online connects
    // (`online`). A server on this computer is reached without a network.
    if (navigator.onLine === false && !onThisComputer(api.liveUrl())) return;
    socketFor = key;
    open(api, rooms);
  }

  /** The connection itself; the token goes as the first message. */
  function open(api: TabBatServer, rooms: string[]) {
    const ws = new WebSocket(api.liveUrl());
    socket = ws;
    let openedAt: number | undefined;
    let heldTimer: ReturnType<typeof setTimeout> | undefined;
    ws.onopen = () => {
      openedAt = Date.now();
      // Open for a while: it works, also when it never closes.
      heldTimer = setTimeout(() => setLiveFailures(0), LIVE_HELD_MS);
      ws.send(api.liveHello(rooms));
      clearInterval(keepAlive);
      keepAlive = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"alive":1}');
      }, KEEP_ALIVE_MS);
    };
    ws.onmessage = (message) => {
      try {
        const data: unknown = JSON.parse(String(message.data));
        if (isRecord(data) && (data.file || typeof data.last === 'number')) newsSoon();
      } catch {
        // ignore: not for Tab-Bat.
      }
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = undefined;
      clearInterval(keepAlive);
      // A connection that held counts as working; one refused or closed at once (a proxy
      // that does not pass it on, a server older than 0.43) as a failure in a row.
      clearTimeout(heldTimer);
      setLiveFailures(nextLiveFailures(liveFailures, liveLasted(openedAt, Date.now())));
      if (liveFailures === LIVE_FAILURES_HINT) log('live-failing', { tries: liveFailures });
      setTimeout(() => void now(true), reconnectDelay(liveFailures));
    };
  }

  function closeSocket() {
    const ws = socket;
    socket = undefined;
    socketFor = '';
    clearInterval(keepAlive);
    ws?.close();
  }

  async function now(quick = false): Promise<void> {
    lastRound = Date.now();
    if (queued) {
      // A full round covers a quick one.
      if (!quick) queued.quick = false;
      return queued.done;
    }
    if (running === undefined) return start(quick);
    const wish: { quick: boolean; done: Promise<void> } = { quick, done: Promise.resolve() };
    queued = wish;
    wish.done = (async () => {
      while (running !== undefined) await running;
      queued = undefined;
      await start(wish.quick);
    })();
    return wish.done;
  }

  /** A round now; none runs. */
  function start(quick: boolean): Promise<void> {
    running = (async () => {
      // A cleanup run not tied to a round (one the user started while a quick round ran, see
      // `cleanBackups`) ends first: this round's backup and that run's removal of left-over
      // parts never work on the parts of the same backup at once. `cleaning` never rejects.
      await cleaning;
      const ready = new Set<LocationKind>();
      readyInRound = ready;
      try {
        const settings = await syncSetting.getValue();
        const places = quick ? [] : await roundPlaces(settings);
        roundGoesTo = quick ? ['server'] : places;
        // Shown while it runs: also an old error is then said to be tried again.
        if (places.length > 0) await status({ syncing: { since: Date.now(), places } });
        await round(settings, quick);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const stage = progress.stage;
        log('sync-error', { message: errorForLog(error), stage });
        await status({ error: stage ? `${stage}: ${message}` : message, failedAt: Date.now() });
      } finally {
        // ignore: a mark left behind is not believed after a while (`SYNCING_STALE_MS`).
        await notSyncing().catch(() => undefined);
        roundGoesTo = [];
        readyInRound = undefined;
      }
      // Lists to be taken out of older backups: what still waits, after each full round and
      // before the next one starts, in the storage locations whose own part of this round
      // worked (opened, the key here and fitting the place's): the round wrote nothing into
      // the others, and neither does this. One exception: a place whose key was changed
      // elsewhere counts as ready (`placeReady`), as this device's own backups there are
      // still sealed with the key here and are cleaned with it. The browser's backups in any
      // case. A failure waits for the next round.
      if (!quick) {
        await runCleanups(undefined, [...ready]).catch((error: unknown) => {
          log('backups-clean-error', { message: errorForLog(error) });
        });
      }
    })().finally(() => (running = undefined));
    return running;
  }

  // Every few minutes, also while no view is open; and right away when switched on.
  void browser.alarms?.create(ALARM, { periodInMinutes: PERIOD_MINUTES });
  // The listener itself is registered when the worker starts (it may be what woke it):
  // see `alarm` below.
  // A setting changed here: it goes out with a round soon.
  settingsTimes.watch(() => {
    if (soonPending) return;
    soonPending = true;
    void browser.alarms?.create(SOON_ALARM, { when: Date.now() + 5000 });
  });
  // A storage location's settings changed (address, token, key, a switch): a round at
  // once, whose result replaces the old message.
  syncSetting.watch((settings) => {
    // A storage location connected again is no longer forgotten.
    for (const place of placesSetUp(settings, {})) forgotten.delete(place);
    void now();
  });
  serverSetting.watch((config) => {
    if (config.server) forgotten.delete('server');
    void now();
  });
  void now();

  /**
   * The cleanup jobs that wait (all, or `only` that list's; in every storage location, or
   * `at` those), as `runCleanupJobs` runs them.
   */
  function runCleanups(
    only?: ListId,
    at?: readonly LocationKind[],
  ): Promise<Map<ListId, BackupCleanup>> {
    // One run after the other: two never write the same backup at once.
    const run = cleaning.then(async () => {
      const done = await cleanupRun(only, at);
      for (const [listId, result] of done) {
        cleanedSoFar.set(listId, addCounts(cleanedSoFar.get(listId), result));
      }
      return done;
    });
    // ignore: the caller gets the failure; the next run starts all the same.
    cleaning = run.catch(() => undefined);
    return run;
  }

  async function cleanupRun(
    only?: ListId,
    at?: readonly LocationKind[],
  ): Promise<Map<ListId, BackupCleanup>> {
    if (!cleanups) return new Map();
    const settings = await syncSetting.getValue();
    return runCleanupJobs({
      ...cleanups,
      places: await placesOn(settings),
      setUp: placesSetUp(settings, await serverSetting.getValue()),
      ...(only !== undefined ? { only } : {}),
      ...(at !== undefined ? { at } : {}),
      log,
      locations: async (edit, places) =>
        cleanLocationBackups({
          locations: await openLocations(),
          only: places,
          self: await machineId(),
          key: settings.encryption === 'none' ? undefined : await loadSyncKey(),
          encrypted: settings.encryption !== 'none',
          machine: await roundDeps.machine(settings),
          edit,
        }),
    });
  }

  /** Runs `work` between rounds: after the one running, before the next one starts. */
  async function betweenRounds<T>(work: () => Promise<T>): Promise<T> {
    while (running !== undefined) await running;
    // As a round: one asked for meanwhile waits for it (`now`), and it never fails that one.
    const done = work();
    running = done
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => (running = undefined));
    return done;
  }

  return {
    alarm: (name) => {
      if (name === SOON_ALARM) soonPending = false;
      if (name === ALARM || name === SOON_ALARM) void now();
    },
    changed: () => {
      // With the server: out within a second or so; the others at the next full round.
      if (socket) quickSoon();
      // An alarm rather than a timer: the background may sleep in between.
      if (soonPending) return;
      soonPending = true;
      void browser.alarms?.create(SOON_ALARM, { when: Date.now() + SOON_MS });
    },
    now,
    online: () => {
      // No live connection (none tried while offline): a quick round connects; it does
      // nothing without a server.
      if (!socket) void now(true);
    },
    remotes: () => remotes,
    refresh: () => {
      if (Date.now() - lastRound >= REFRESH_MS) void now();
    },
    failOnce: (place) => {
      failing.add(place);
      void now();
    },
    forgetting: (places) => {
      for (const place of places) forgotten.add(place);
      // The next round would close it too; one running now would not.
      if (places.includes('server')) closeSocket();
    },
    forgotten: async (places) => {
      await betweenRounds(() => lists.forgetPlaces(places.map(placeIdOf))).catch(
        (error: unknown) => {
          // ignore: logged; what was not forgotten only makes a storage location connected
          // again read from where this device was there before.
          log('sync-forget-error', { message: errorForLog(error) });
        },
      );
      void now();
    },
    cleanBackups: async (only) => {
      // A round runs: the storage locations whose own part of it worked are cleaned now; the
      // round wrote its backup there already. The others after their part of it, or between
      // rounds: until then, the round may still write a backup made before the list became
      // private; the next one makes its backup with the list sealed.
      const early = readyInRound ? await runCleanups(only, [...readyInRound]) : new Map();
      const later = await betweenRounds(() => runCleanups(only));
      return laterRun(early, later);
    },
    cleaned: (listId) => cleanedSoFar.get(listId) ?? NOTHING_COUNTED,
  };
}
