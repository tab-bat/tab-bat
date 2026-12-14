/**
 * A time limit for a browser call awaited inside the background's queue: a call the browser
 * never answers would hold up every later event, message and save (Firefox does not answer
 * `windows.create` for a window closed while it starts). Kept apart from the browser, so that
 * it can be tested with a timer of the test's own.
 */

/** Starts a timer; gives a function that stops it. */
export type Timer = (run: () => void, ms: number) => () => void;

/** The timer of the page or worker it runs in. */
export const realTimer: Timer = (run, ms) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

/** How long Tab-Bat waits for the browser to create a window before it gives up. */
export const WINDOW_CREATE_MS = 15_000;

/** A call in time (`done`, with its answer), or one given up after the time limit. */
export type InTime<T> = { done: true; value: T } | { done: false };

/**
 * Waits for `work` at most `ms`. In time, its answer (or its error); after that, not done,
 * and `late` gets the answer if it still comes, so that the caller can deal with what the
 * browser did after all (a window it made). An error that comes late is dropped: nothing was
 * made then.
 */
export function inTime<T>(
  work: Promise<T>,
  ms: number,
  { timer, late }: { timer: Timer; late: (value: T) => void },
): Promise<InTime<T>> {
  return new Promise((resolve, reject) => {
    let over = false;
    const stop = timer(() => {
      over = true;
      resolve({ done: false });
    }, ms);
    work.then(
      (value) => {
        if (over) {
          late(value);
          return;
        }
        stop();
        resolve({ done: true, value });
      },
      (error: unknown) => {
        stop();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
