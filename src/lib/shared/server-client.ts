/**
 * The Tab-Bat server from the installation's side: files (as a `SyncStore`, so that
 * joining with a confirmation works the same as with WebDAV), events of rooms, and the
 * WebSocket address for "there is something new". See `server/src/server.ts`.
 */
import { isRecord } from '../guards';
import { pathParts, type StoreEntry, type SyncStore } from '../sync/store';
import { SAFE_NAME } from '../tree/types';

/** How long one request may take before the server counts as not answering. */
const REQUEST_TIMEOUT_MS = 30_000;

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
  member: string;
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

  /** The origin to ask the browser for access to. */
  static originOf(url: string): string {
    return `${new URL(url).origin}/*`;
  }

  private async call(path: string, init: RequestInit = {}, ok: number[] = []): Promise<Response> {
    const response = await fetch(this.base + path, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) },
      cache: 'no-store',
      credentials: 'omit',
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

  private known: Promise<string[]> | undefined;

  /** What the server can, from its health answer; asked once (again with `fresh`). */
  features(fresh = false): Promise<string[]> {
    if (fresh || !this.known) {
      this.known = fetch(`${this.base}/v1/health`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).then(async (health) => {
        if (!health.ok) throw new ServerError(health.status, 'health');
        // ignore: no list of features: an older server, none assumed.
        const body = (await health.json().catch(() => ({}))) as { features?: unknown };
        return Array.isArray(body.features)
          ? body.features.filter((item): item is string => typeof item === 'string')
          : [];
      });
      // A failed answer is asked again next time.
      this.known.catch(() => (this.known = undefined));
    }
    return this.known;
  }

  // --- Files ------------------------------------------------------------------------------

  async get(path: string): Promise<string | undefined> {
    const response = await this.call(`/v1/files/${TabBatServer.encode(path)}`, {}, [404]);
    return response.status === 404 ? undefined : response.text();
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
    const body: unknown = await response.json();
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

  async postEvents(room: string, member: string, batch: { seq: number; data: string }[]) {
    const response = await this.call(`/v1/rooms/${encodeURIComponent(room)}/events`, {
      method: 'POST',
      body: JSON.stringify({ member, batch }),
      headers: { 'Content-Type': 'application/json' },
    });
    const body: unknown = await response.json();
    const last = isRecord(body) ? body.last : undefined;
    // Without the position the events were not taken (a login page that answers 200, say).
    if (!Number.isSafeInteger(last))
      throw new ServerError(response.status, `events ${room}: no position`);
    return last as number;
  }

  async events(room: string, after: number): Promise<{ events: ServerEvent[]; last: number }> {
    const response = await this.call(`/v1/rooms/${encodeURIComponent(room)}/events?after=${after}`);
    const body = (await response.json()) as { events?: unknown; last?: unknown };
    // Only events as they can be: one that is not is left out, never thrown, so that
    // the list goes on syncing.
    const events = (Array.isArray(body.events) ? body.events : []).filter(isServerEvent);
    const last = Number.isSafeInteger(body.last) ? (body.last as number) : after;
    return { events, last };
  }

  /**
   * Events every device has in its snapshot go; a member's newest stays. An older
   * server does not know this: nothing happens then.
   */
  async pruneEvents(room: string, upTo: Record<string, number>): Promise<void> {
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
  async lastSeq(room: string, member: string): Promise<number> {
    const response = await this.call(
      `/v1/rooms/${encodeURIComponent(room)}/seq?member=${encodeURIComponent(member)}`,
    );
    // Only a sensible number: `1e300 + 1` is `1e300`, every further pack would take
    // the same number and be dropped. Anything else counts as nothing stored.
    const seq = ((await response.json()) as { seq?: unknown }).seq;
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

/** A pack number as it can be: a whole number from 0 to 2^31. */
export function isPackNumber(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 2 ** 31;
}

/** An entry of a folder listing; one that is not is left out. */
function isStoreEntry(value: unknown): value is StoreEntry {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    value.name !== '' &&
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
    typeof event.member === 'string' &&
    SAFE_NAME.test(event.member) &&
    isPackNumber(event.seq) &&
    event.seq >= 1 &&
    typeof event.data === 'string'
  );
}
