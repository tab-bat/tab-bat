/**
 * Access the browser gave Tab-Bat that nothing needs any more: a WebDAV address or
 * server that changed or was switched off, the page search switched off. Given back, so
 * that Tab-Bat holds only what it uses.
 */

/** What is needed now: the storage and server addresses in use, all pages for the search. */
export function neededOrigins(
  webdav: string | undefined,
  server: string | undefined,
  pageText: boolean,
): string[] {
  const originOf = (url: string | undefined) => {
    if (!url) return [];
    try {
      return [`${new URL(url).origin}/*`];
    } catch {
      // ignore: not an address: no access asked for it.
      return [];
    }
  };
  return [...originOf(webdav), ...originOf(server), ...(pageText ? ['<all_urls>'] : [])];
}

/**
 * Of the origins granted, the ones to give back. `fixed`: those of the manifest (the
 * browser does not take them back). An origin is kept if it is needed, or if it covers
 * one that is (`*://host/*` for `https://host/*`).
 */
export function originsToDrop(
  granted: readonly string[],
  needed: readonly string[],
  fixed: readonly string[] = [],
): string[] {
  const covers = (pattern: string, origin: string) => {
    if (pattern === origin || pattern === '<all_urls>') return pattern === origin;
    const match = /^(\*|https?):\/\/([^/]+)\/\*$/.exec(pattern);
    const target = /^(https?):\/\/([^/]+)\/\*$/.exec(origin);
    return Boolean(
      match && target && (match[1] === '*' || match[1] === target[1]) && match[2] === target[2],
    );
  };
  return granted.filter(
    (origin) => !fixed.includes(origin) && !needed.some((need) => covers(origin, need)),
  );
}

export interface AccessDeps {
  /** What the settings need now (see `neededOrigins`). */
  needed(): Promise<string[]>;
  /** Everything the browser granted. */
  granted(): Promise<string[]>;
  remove(origin: string): Promise<unknown>;
  /** The origins of the manifest. */
  fixed: readonly string[];
}

/**
 * Gives back what nothing needs. Everything granted is looked at only when a browser
 * session starts: during a session, the settings page may have just been granted access
 * for an address it has not saved yet (it checks the connection first), and a background
 * that wakes up in between would take that access back. Within a session, a change of the
 * settings gives back only what was needed before it and is not now.
 */
export function accessKeeper(deps: AccessDeps) {
  let neededBefore: string[] | undefined;
  const drop = async (granted: readonly string[], needed: readonly string[]) => {
    for (const origin of originsToDrop(granted, needed, deps.fixed)) await deps.remove(origin);
  };
  return {
    /** The background started; in a new browser session it sweeps. */
    async started(newSession: boolean): Promise<void> {
      const needed = await deps.needed();
      neededBefore ??= needed;
      if (newSession) await drop(await deps.granted(), needed);
    },
    /** A setting that needs access changed. */
    async changed(): Promise<void> {
      const needed = await deps.needed();
      // Not known yet (the start has not looked): nothing to compare with.
      const before = neededBefore ?? [];
      neededBefore = needed;
      await drop(before, needed);
    },
  };
}

/**
 * Firefox: the data a WebDAV or Tab-Bat server location receives (tabs' addresses and
 * titles), declared as optional in the manifest and asked for when one is connected
 * (decision 0061). Chrome has no such consent.
 */
export const DATA_COLLECTION = ['browsingActivity'];

/** The consent among the origins the access keeper looks after (it is given back the same way). */
const CONSENT_PREFIX = 'data_collection:';

/** What `permissions.request`, `contains` and `remove` take. */
export interface AccessRequest {
  origins?: string[];
  data_collection?: string[];
}

/**
 * What connecting a place that sends the lists out asks for: its address and, in Firefox,
 * the consent to send browsing activity, in one prompt (asked for in the click).
 */
export function sendingAccess(origin: string, firefox: boolean): AccessRequest {
  return firefox ? { origins: [origin], data_collection: DATA_COLLECTION } : { origins: [origin] };
}

/** Only the consent: for checking it before data go out, and for giving it back. */
export function consentAccess(): AccessRequest {
  return { data_collection: DATA_COLLECTION };
}

/**
 * What is needed now, the consent included: as `neededOrigins`, and in Firefox the consent
 * while a WebDAV or Tab-Bat server location is in use.
 */
export function neededAccess(
  webdav: string | undefined,
  server: string | undefined,
  pageText: boolean,
  firefox: boolean,
): string[] {
  const origins = neededOrigins(webdav, server, pageText);
  const sending = firefox && Boolean(webdav || server);
  return sending ? [...origins, ...DATA_COLLECTION.map((type) => CONSENT_PREFIX + type)] : origins;
}

/** Everything granted, as the access keeper counts it: origins and consents. */
export function grantedAccess(all: AccessRequest): string[] {
  return [
    ...(all.origins ?? []),
    ...(all.data_collection ?? []).map((type) => CONSENT_PREFIX + type),
  ];
}

/** One entry of `grantedAccess` as `permissions.remove` takes it. */
export function removalOf(entry: string): AccessRequest {
  return entry.startsWith(CONSENT_PREFIX)
    ? { data_collection: [entry.slice(CONSENT_PREFIX.length)] }
    : { origins: [entry] };
}
