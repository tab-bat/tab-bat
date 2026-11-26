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

/** Whether a sender is one of Tab-Bat's own pages (see `fromOwnPage`). */
type IsOwn<S> = (sender: S | undefined) => boolean;

/**
 * A listener for single messages that hears only Tab-Bat's own pages: for any other sender
 * `handle` does not run and there is no answer (undefined, as for a message not meant for
 * this listener). The background's message listeners are all made with it.
 */
export function ownMessagesOnly<M, S, R>(
  isOwn: IsOwn<S>,
  handle: (message: M, sender: S | undefined) => R,
): (message: M, sender: S | undefined) => R | undefined {
  return (message, sender) => (isOwn(sender) ? handle(message, sender) : undefined);
}

/**
 * A listener for connections that takes only those named `name` from Tab-Bat's own pages:
 * any other port is not accepted (no view, no messages heard, nothing sent to it).
 */
export function ownPortsOnly<S, P extends { name: string; sender?: S }>(
  name: string,
  isOwn: IsOwn<S>,
  accept: (port: P) => void,
): (port: P) => void {
  return (port) => {
    if (port.name !== name || !isOwn(port.sender)) return;
    accept(port);
  };
}
