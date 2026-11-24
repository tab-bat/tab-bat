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
