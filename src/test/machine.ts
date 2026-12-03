/**
 * The tests run as on no Mac, whatever machine runs them (#179). Node has a global `navigator`
 * whose `platform` is the machine's (`MacIntel` on macOS), and `isMac` in `@/lib/platform` reads
 * it when the module loads: without this, the macOS release job tests another keyboard than
 * Windows and Linux do. Listed first in `setupFiles`, so it runs before any module that reads it.
 *
 * Tests that mean the Mac say so with `vi.mock('@/lib/platform', ...)` (keyboard.test.ts).
 * `src/lib/platform.test.ts` holds this file in place.
 */

// No real machine's value, so that platform.test.ts sees this ran (it names the same text).
Object.defineProperty(globalThis.navigator, 'platform', {
  value: 'Tab-Bat test machine',
  configurable: true,
});
// Chromium's newer source of the same; Node has none today, a later one might.
Object.defineProperty(globalThis.navigator, 'userAgentData', {
  value: undefined,
  configurable: true,
});
