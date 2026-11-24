/**
 * Whether a message or a connection comes from one of Tab-Bat's own pages (the tree, the
 * side panel, the quick list, the settings): this extension's id and an address of its own
 * origin. Nothing else may talk to the background today (no `externally_connectable`, no
 * content scripts), but a page of a website reaching it later through either would carry the
 * extension's id with the website's address, so both are checked.
 */
export function fromOwnPage(
  sender: { id?: string; url?: string } | undefined,
  ownId: string,
  ownOrigin: string,
): boolean {
  return (
    sender?.id === ownId &&
    ownOrigin !== '' &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(`${ownOrigin}/`)
  );
}
