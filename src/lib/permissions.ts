/**
 * Access the browser gave Tab-Bat that nothing needs any more: a WebDAV address or
 * server that changed or was switched off, the page search switched off. Given back, so
 * that Tab-Bat holds only what it uses.
 */

/**
 * What the browser is asked for to reach an address (a WebDAV or Tab-Bat server location):
 * its scheme and host, without a port. Firefox grants a pattern with a port and lists it, but
 * lets no request through with it; a pattern without one matches every port of that host, in
 * both browsers. Throws for what is not an address, and for any scheme but `http:` and
 * `https:` (a `file:` or `ftp:` pattern is nothing a storage location needs).
 */
export function accessOriginOf(url: string): string {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new TypeError(`Not a web address: ${protocol}`);
  }
  return `${protocol}//${hostname}/*`;
}

/**
 * The forms in which the browser may hold an address's access: as asked for now, and with the
 * port, as earlier versions asked for it (still held where they did; Chrome lets requests
 * through with it). One form for an address without a port of its own. Throws as
 * `accessOriginOf`.
 */
export function accessFormsOf(url: string): string[] {
  return [...new Set([accessOriginOf(url), withPortOf(url)])];
}

/** The address's origin with its port (none when it has the scheme's own), as a pattern. */
function withPortOf(url: string): string {
  return `${new URL(url).origin}/*`;
}

/**
 * Whether Tab-Bat may send requests to this address now, as `permissions.contains` answers
 * (an error counts as not held): undefined when it may; `no-access` when not; in Firefox
 * `no-access-port` when only the form with the port is held, which Firefox lists as granted but
 * does not let through. Chrome is asked for the address with its port, which either form
 * covers there; Firefox answers no for that one while only the form without the port is held.
 * Throws as `accessOriginOf`.
 */
export async function addressAccess(
  url: string,
  firefox: boolean,
  contains: (access: AccessRequest) => Promise<boolean>,
): Promise<'no-access' | 'no-access-port' | undefined> {
  const asked = accessOriginOf(url);
  const withPort = withPortOf(url);
  const holds = (origin: string) => holdsQuietly(contains, { origins: [origin] });
  if (!firefox) return (await holds(withPort)) ? undefined : 'no-access';
  if (await holds(asked)) return undefined;
  return withPort !== asked && (await holds(withPort)) ? 'no-access-port' : 'no-access';
}

/**
 * What is needed now: the storage and server addresses in use (both forms of `accessFormsOf`,
 * so that access held with the port from an earlier version is not taken away), all pages for
 * the search.
 */
export function neededOrigins(
  webdav: string | undefined,
  server: string | undefined,
  pageText: boolean,
): string[] {
  const originOf = (url: string | undefined) => {
    if (!url) return [];
    try {
      return accessFormsOf(url);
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
 * (decision 0015). Chrome has no such consent.
 */
export const DATA_COLLECTION = ['browsingActivity'];

/** The consent among the origins the access keeper looks after (it is given back the same way). */
const CONSENT_PREFIX = 'data_collection:';

/** API permissions among the entries the access keeper looks after. */
const PERMISSION_PREFIX = 'permission:';

/**
 * The optional API permissions the keeper looks after; the other optional ones (downloads,
 * cookies) are given back by their own switches.
 */
const KEPT_PERMISSIONS = ['scripting'] as const;
type KeptPermission = (typeof KEPT_PERMISSIONS)[number];

/** What `permissions.request`, `contains` and `remove` take. */
export interface AccessRequest {
  origins?: string[];
  permissions?: KeptPermission[];
  data_collection?: string[];
}

/**
 * Asks for access that is wanted but not required, never throwing: nothing to ask for makes
 * no call; a refusal, a rejected call and one that throws at once all count as not granted.
 * The browser gets plain copies of the lists: Chrome refuses anything else, a Svelte state
 * proxy included, by throwing before it returns a promise. The caller saves before it
 * awaits this, as a question may stay open.
 */
export async function requestQuietly(
  request: (access: AccessRequest) => Promise<boolean>,
  access: AccessRequest,
): Promise<boolean> {
  const plain: AccessRequest = {};
  if (access.origins?.length) plain.origins = [...access.origins];
  if (access.permissions?.length) plain.permissions = [...access.permissions];
  if (access.data_collection?.length) plain.data_collection = [...access.data_collection];
  if (Object.keys(plain).length === 0) return true;
  try {
    return await request(plain);
  } catch {
    // ignore: not granted: the sync checks its access before each round and says what is missing.
    return false;
  }
}

/**
 * What "Also search the text of pages" needs, asked for in one prompt when it is switched
 * on and given back when it is switched off: access to all pages and `scripting` to read
 * them (decision 0015). Both are checked before a page is read. `scripting` is left out
 * where the manifest holds it (`fixed`, Chrome: for the link's label): a fixed permission
 * cannot be given back, and asking to would keep the access to all pages too.
 */
export function pageTextAccess(fixed: readonly string[] = []): AccessRequest {
  const permissions = (['scripting'] as const).filter((name) => !fixed.includes(name));
  return permissions.length > 0
    ? { origins: ['<all_urls>'], permissions }
    : { origins: ['<all_urls>'] };
}

/**
 * What connecting a place that sends the lists out asks for: its address and, in Firefox,
 * the consent to send browsing activity, in one prompt (asked for in the click). Several
 * places taken over at once (a setup code with WebDAV and a server) are asked for together.
 */
export function sendingAccess(origin: string | readonly string[], firefox: boolean): AccessRequest {
  const origins = [...new Set(typeof origin === 'string' ? [origin] : origin)];
  return firefox ? { origins, data_collection: DATA_COLLECTION } : { origins };
}

/** Only the consent: for checking it before data go out, and for giving it back. */
export function consentAccess(): AccessRequest {
  return { data_collection: DATA_COLLECTION };
}

/**
 * What is needed now, the consent included: as `neededOrigins`, `scripting` with the page
 * text, and in Firefox the consent while a WebDAV or Tab-Bat server location is in use.
 */
export function neededAccess(
  webdav: string | undefined,
  server: string | undefined,
  pageText: boolean,
  firefox: boolean,
): string[] {
  const needed = neededOrigins(webdav, server, pageText);
  if (pageText) {
    needed.push(...(pageTextAccess().permissions ?? []).map((name) => PERMISSION_PREFIX + name));
  }
  if (firefox && Boolean(webdav || server)) {
    needed.push(...DATA_COLLECTION.map((type) => CONSENT_PREFIX + type));
  }
  return needed;
}

/**
 * Everything granted, as the access keeper counts it: origins, the optional permissions it
 * looks after (`scripting`; never the fixed ones of the manifest, `fixed`) and consents.
 */
export function grantedAccess(
  all: {
    origins?: string[];
    permissions?: readonly string[];
    data_collection?: string[];
  },
  fixed: readonly string[] = [],
): string[] {
  const kept = KEPT_PERMISSIONS.filter((name) => !fixed.includes(name)) as readonly string[];
  return [
    ...(all.origins ?? []),
    ...(all.permissions ?? [])
      .filter((name) => kept.includes(name))
      .map((name) => PERMISSION_PREFIX + name),
    ...(all.data_collection ?? []).map((type) => CONSENT_PREFIX + type),
  ];
}

/**
 * What to give back when storage locations are forgotten (#172), as entries of
 * `grantedAccess`: the access to their addresses (`forgotten`, as `neededOrigins` gives them)
 * and, in Firefox, the data consent, each only if granted and if nothing still needs it
 * (`needed`, as `neededAccess` gives it after forgetting: another storage location at the
 * same address, one still sending out). Access to all pages and `scripting` belong to the
 * page search and are never given back here, nor is what the manifest holds (`fixed`).
 */
export function accessToGiveBack(
  forgotten: readonly string[],
  granted: readonly string[],
  needed: readonly string[],
  firefox: boolean,
  fixed: readonly string[] = [],
): string[] {
  const candidates = new Set([
    ...forgotten.filter((origin) => origin !== '<all_urls>'),
    ...(firefox ? DATA_COLLECTION.map((type) => CONSENT_PREFIX + type) : []),
  ]);
  return originsToDrop(
    granted.filter((entry) => candidates.has(entry)),
    needed,
    fixed,
  );
}

/** One entry of `grantedAccess` as `permissions.remove` takes it. */
export function removalOf(entry: string): AccessRequest {
  if (entry.startsWith(CONSENT_PREFIX)) {
    return { data_collection: [entry.slice(CONSENT_PREFIX.length)] };
  }
  if (entry.startsWith(PERMISSION_PREFIX)) {
    return { permissions: [entry.slice(PERMISSION_PREFIX.length) as KeptPermission] };
  }
  return { origins: [entry] };
}

/**
 * Several requests as one, each name once: the browser asks for them all in one prompt, and
 * only one prompt fits into a click (Firefox allows a request only right in it).
 */
export function joinAccess(requests: readonly AccessRequest[]): AccessRequest {
  const join = <T>(lists: readonly (readonly T[] | undefined)[]) => [
    ...new Set(lists.flatMap((list) => list ?? [])),
  ];
  const origins = join(requests.map((request) => request.origins));
  const permissions = join(requests.map((request) => request.permissions));
  const consent = join(requests.map((request) => request.data_collection));
  return {
    ...(origins.length > 0 ? { origins } : {}),
    ...(permissions.length > 0 ? { permissions } : {}),
    ...(consent.length > 0 ? { data_collection: consent } : {}),
  };
}

/** What `permissions.contains` answers, never throwing: an error counts as not held. */
export async function holdsQuietly(
  contains: (access: AccessRequest) => Promise<boolean>,
  access: AccessRequest,
): Promise<boolean> {
  try {
    return await contains(access);
  } catch {
    // ignore: not known counts as not held: what needs it stays as it is.
    return false;
  }
}

/**
 * The keys whose access the browser holds, each looked up: also after a request it answered
 * as granted, as that answer is not proof (Firefox was seen to leave out part of a joint
 * request and still grant the rest), and after a refused one, as access granted before stays.
 */
export async function keysWithAccess(
  needed: readonly { key: string; access: AccessRequest }[],
  contains: (access: AccessRequest) => Promise<boolean>,
): Promise<Set<string>> {
  const allowed = new Set<string>();
  for (const { key, access } of needed) {
    if (await holdsQuietly(contains, access)) allowed.add(key);
  }
  return allowed;
}
