/**
 * Waits until `check` holds, looking every few milliseconds; fails after `timeout`. Tests
 * wait for what they observe, not for a fixed time: a fixed pause is kept only where a test
 * asserts that something does not happen, and says so.
 */
export async function until(
  check: () => boolean | Promise<boolean>,
  timeout = 5000,
  what = 'the condition',
): Promise<void> {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((done) => setTimeout(done, 5));
  }
}

/** A fixed pause: only where a test asserts that something does not happen meanwhile. */
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
