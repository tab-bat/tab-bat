/**
 * When the live connection to the Tab-Bat server is refused again and again (a proxy that
 * does not pass WebSocket upgrades, a server older than 0.43), the rounds still work and
 * only the quick updates are missing. The settings then say so.
 */

/** After this many refused connections in a row, the hint shows (and the log says so once). */
export const LIVE_FAILURES_HINT = 3;

/** The count of refused connections in a row after one more try: a connection that held resets it. */
export function nextLiveFailures(failures: number, held: boolean): number {
  return held ? 0 : failures + 1;
}

/** Whether the settings show the hint for this many refusals in a row. */
export function showLiveHint(failures: number): boolean {
  return failures >= LIVE_FAILURES_HINT;
}
