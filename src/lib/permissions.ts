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
