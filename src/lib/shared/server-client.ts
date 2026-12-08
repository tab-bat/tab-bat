/**
 * The Tab-Bat server from the installation's side: files (as a `SyncStore`, so that
 * joining with a confirmation works the same as with WebDAV), events of rooms, and the
 * WebSocket address for "there is something new". See `server/src/server.ts`.
 */
import { MAX_DOWNLOAD_BYTES, REQUEST_TIMEOUT_MS, SERVER_FILE_BYTES } from '../limits';
import { isDeviceId, isPackNumber, isRecord, type DeviceId } from '../guards';
import {
  boundedJson,
  boundedText,
  isEntryName,
  pathParts,
  type StoreEntry,
  type SyncStore,
} from '../sync/store';

/** The most a short answer may be (health, a position, a number): they are a few lines. */
const SHORT_ANSWER_BYTES = 1024 * 1024;
/** The most a page of events may ever be: a text cannot be longer. */
const MAX_PAGE_BYTES = 512 * 1024 * 1024;

/**
 * The most a page of events may be. The server cuts a page at about its body limit, counted
 * in characters (up to three bytes each), and the first event always comes: four times the
 * limit it reports covers that. Never below what one file may be, so that a server which
 * reports nothing, or little, is read as before.
 */
export function pageLimit(bodyLimit: number | undefined): number {
  return Math.min(MAX_PAGE_BYTES, Math.max(MAX_DOWNLOAD_BYTES, 4 * (bodyLimit ?? 0)));
}

export class ServerError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ServerEvent {
  pos: number;
  member: DeviceId;
  seq: number;
  data: string;
}

export class TabBatServer implements SyncStore {
  private readonly base: string;

  constructor(
    url: string,
    private readonly token: string,
  ) {
    this.base = url.replace(/\/+$/, '');
  }

  private async call(path: string, init: RequestInit = {}, ok: number[] = []): Promise<Response> {
    const response = await fetch(this.base + path, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) },
      cache: 'no-store',
      credentials: 'omit',
      // The server never sends one elsewhere: a redirect (a proxy, someone in between) is
      // an error, not followed with the token.
      redirect: 'error',
    });
    if (!response.ok && !ok.includes(response.status)) {
      throw new ServerError(response.status, `${init.method ?? 'GET'} ${path}: ${response.status}`);
    }
    return response;
  }

  private static encode(path: string): string {
    return pathParts(path).filter(Boolean).map(encodeURIComponent).join('/');
  }

  /**
   * Whether the server runs and the token is right; throws otherwise. Gives what it can
   * (`features`): an older server gives none.
   */
  async check(): Promise<string[]> {
    const features = await this.features(true);
    await this.call('/v1/list');
    return features;
  }

  private known: Promise<Health> | undefined;

  /**
   * The health answer, asked once (again with `fresh`). A server that speaks another version
   * of the protocol than this installation knows is refused: what it answers may mean
   * something else.
   */
  private health(fresh = false): Promise<Health> {
    if (fresh || !this.known) {
      this.known = fetch(`${this.base}/v1/health`, {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).then(async (answer) => {
        if (!answer.ok) throw new ServerError(answer.status, 'health');
        // ignore: no readable answer: an older server, nothing assumed.
        const body: unknown = await boundedJson(answer, SHORT_ANSWER_BYTES).catch(() => ({}));
        return parseHealth(body);
      });
      // A failed answer is asked again next time.
      this.known.catch(() => (this.known = undefined));
    }
    return this.known;
  }

  /** What the server can, from its health answer; an older server gives none. */
  async features(fresh = false): Promise<string[]> {
    return (await this.health(fresh)).features;
  }

  /**
   * How many characters one request may carry, as the server says; an older server says
   * nothing (then it takes 8 MiB).
   */
  async bodyLimit(): Promise<number | undefined> {
    return (await this.health()).body;
  }

  /**
   * The largest file the server takes, in bytes, as it says; one that says nothing (an
   * older server) takes what every server takes by default.
   */
  async fileLimit(): Promise<number> {
    return (await this.health()).file ?? SERVER_FILE_BYTES;
  }

  // --- Files ------------------------------------------------------------------------------

  async get(path: string): Promise<string | undefined> {
    const response = await this.call(`/v1/files/${TabBatServer.encode(path)}`, {}, [404]);
    return response.status === 404 ? undefined : boundedText(response);
  }

  async put(path: string, text: string): Promise<void> {
    await this.call(`/v1/files/${TabBatServer.encode(path)}`, { method: 'PUT', body: text });
  }

  async delete(path: string): Promise<void> {
    await this.call(`/v1/files/${TabBatServer.encode(path)}`, { method: 'DELETE' });
  }

  /** Folders are made by the files in them. */
  async makeFolders(): Promise<void> {}

  async list(path: string): Promise<StoreEntry[]> {
    const response = await this.call(`/v1/list/${TabBatServer.encode(path)}`);
    const body: unknown = await boundedJson(response);
    const entries = isRecord(body) ? body.entries : undefined;
    // Not a listing (a login page that answers 200, say): a failure, never "an empty folder".
    if (!Array.isArray(entries)) throw new ServerError(response.status, `list ${path}: no list`);
    return entries.filter(isStoreEntry).map((entry) => ({
      name: entry.name,
      folder: entry.folder,
      ...(entry.modified !== undefined ? { modified: entry.modified } : {}),
      ...(entry.etag !== undefined ? { etag: entry.etag } : {}),
    }));
  }

  async stat(path: string): Promise<StoreEntry | undefined> {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop();
    return (await this.list(parts.join('/'))).find((entry) => entry.name === name && !entry.folder);
  }

  async move(from: string, to: string): Promise<void> {
    await this.call('/v1/move', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // --- Events -----------------------------------------------------------------------------

  async postEvents(room: string, member: DeviceId, batch: { seq: number; data: string }[]) {
    const response = await this.call(`/v1/rooms/${encodeURIComponent(room)}/events`, {
      method: 'POST',
      body: JSON.stringify({ member, batch }),
      headers: { 'Content-Type': 'application/json' },
    });
    const body: unknown = await boundedJson(response, SHORT_ANSWER_BYTES);
    const last = isRecord(body) ? body.last : undefined;
    // Without the position the events were not taken (a login page that answers 200, say).
    if (!Number.isSafeInteger(last))
      throw new ServerError(response.status, `events ${room}: no position`);
    return last as number;
  }

  async events(
    room: string,
    after: number,
  ): Promise<{ events: ServerEvent[]; last: number; db?: string }> {
    // Without a health answer nothing is known about the size of a page: the bound without
    // it holds, and what is wrong with the server shows in the call below.
    // ignore: no health answer: the bound of a server that reports nothing.
    const bodyLimit = await this.bodyLimit().catch(() => undefined);
    const response = await this.call(`/v1/rooms/${encodeURIComponent(room)}/events?after=${after}`);
    const answer: unknown = await boundedJson(response, pageLimit(bodyLimit));
    const body: Record<string, unknown> = isRecord(answer) ? answer : {};
    // Only events as they can be: one that is not is left out, never thrown, so that
    // the list goes on syncing.
    const events = (Array.isArray(body.events) ? body.events : []).filter(isServerEvent);
    const last = Number.isSafeInteger(body.last) ? (body.last as number) : after;
    // The id of its database, as a short text: another one makes the reader start again.
    const db = typeof body.db === 'string' && body.db.length <= 128 ? body.db : undefined;
    return { events, last, ...(db !== undefined ? { db } : {}) };
  }

  /**
   * Events every device has in its snapshot go; a member's newest stays. An older
   * server does not know this: nothing happens then.
   */
  async pruneEvents(room: string, upTo: Record<DeviceId, number>): Promise<void> {
    await this.call(
      `/v1/rooms/${encodeURIComponent(room)}/events`,
      {
        method: 'DELETE',
        body: JSON.stringify({ upTo }),
        headers: { 'Content-Type': 'application/json' },
      },
      [404, 405],
    );
  }

  /** The highest number a member stored in a room: a member that comes back goes on from it. */
  async lastSeq(room: string, member: DeviceId): Promise<number> {
    const response = await this.call(
      `/v1/rooms/${encodeURIComponent(room)}/seq?member=${encodeURIComponent(member)}`,
    );
    // Only a sensible number: `1e300 + 1` is `1e300`, every further pack would take
    // the same number and be dropped. Anything else counts as nothing stored.
    const answer: unknown = await boundedJson(response, SHORT_ANSWER_BYTES);
    const seq = isRecord(answer) ? answer.seq : undefined;
    return isPackNumber(seq) ? seq : 0;
  }

  /** Deletes a room: its events and files. An older server only knows the files. */
  async deleteRoom(room: string): Promise<void> {
    const response = await this.call(
      `/v1/rooms/${encodeURIComponent(room)}`,
      { method: 'DELETE' },
      [404],
    );
    if (response.status === 404) await this.delete(`rooms/${room}`);
  }

  /**
   * Where to listen for "there is something new". The token goes as the first message, not
   * in the address, where a proxy's access log would keep it.
   */
  liveUrl(): string {
    return `${this.base.replace(/^http/, 'ws')}/v1/live`;
  }

  /** The first message on the live connection: the token and the rooms. */
  liveHello(rooms: string[]): string {
    return JSON.stringify({ token: this.token, rooms });
  }

  /** What tells two connections apart (kept in memory only). */
  liveKey(): string {
    return `${this.base}|${this.token}`;
  }
}

/** The versions of the server's protocol this installation speaks. */
const SERVER_VERSIONS: ReadonlySet<string> = new Set(['1']);

/** What the health answer says, checked. */
interface Health {
  features: string[];
  /** Characters one request may carry (`limits.body`), when said. */
  body?: number;
  /** Bytes one file may have (`limits.file`), when said. */
  file?: number;
}

/** The health answer, checked; throws for a protocol version this installation does not know. */
export function parseHealth(body: unknown): Health {
  const answer = isRecord(body) ? body : {};
  if (answer.version !== undefined && !SERVER_VERSIONS.has(String(answer.version))) {
    throw new ServerError(0, `server-version ${String(answer.version).slice(0, 16)}`);
  }
  const features = Array.isArray(answer.features)
    ? answer.features.filter((item): item is string => typeof item === 'string').slice(0, 100)
    : [];
  const limits = isRecord(answer.limits) ? answer.limits : {};
  // Only a sensible size: at least 64 KiB, at most what one download may be.
  const sensible = (limit: unknown): limit is number =>
    Number.isSafeInteger(limit) && (limit as number) >= 65_536 && (limit as number) <= 2 ** 31;
  return {
    features,
    ...(sensible(limits.body) ? { body: limits.body } : {}),
    ...(sensible(limits.file) ? { file: limits.file } : {}),
  };
}

/**
 * An entry of a folder listing; one that is not is left out. Its name is checked as for every
 * kind of place (`isEntryName`): paths are built from it.
 */
function isStoreEntry(value: unknown): value is StoreEntry {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    isEntryName(value.name) &&
    typeof value.folder === 'boolean' &&
    (value.modified === undefined || Number.isFinite(value.modified)) &&
    (value.etag === undefined || typeof value.etag === 'string')
  );
}

function isServerEvent(value: unknown): value is ServerEvent {
  if (typeof value !== 'object' || value === null) return false;
  const event = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(event.pos) &&
    isDeviceId(event.member) &&
    isPackNumber(event.seq) &&
    event.seq >= 1 &&
    typeof event.data === 'string'
  );
}
