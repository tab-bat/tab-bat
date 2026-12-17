/**
 * Keeps which windows closed lately (`Reopened`) where that outlives the background going to
 * sleep, until the browser session ends: ids and times only, none of private lists.
 */
import type { Reopened } from '../tree/reopened';
import type { SessionStore } from './private-windows-controller';

const CLOSED_SESSION_KEY = 'closedLately';

/**
 * Wires the store to `reopened`. Nothing waits for what was kept before: it is read long
 * before the tree is, which every event waits for.
 */
export function keepReopened(reopened: Reopened, session: SessionStore | undefined): void {
  const known = (session?.get(CLOSED_SESSION_KEY) ?? Promise.resolve<Record<string, unknown>>({}))
    .then((stored) => reopened.restore(stored[CLOSED_SESSION_KEY]))
    // ignore: not readable: a window closed before the background slept comes back as a new one.
    .catch(() => undefined);
  reopened.keep = () =>
    void known
      .then(() => session?.set({ [CLOSED_SESSION_KEY]: reopened.closedLately() }))
      // ignore: in memory only: after a sleep such a window comes back as a new one.
      .catch(() => undefined);
}
