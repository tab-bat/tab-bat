import { describe, expect, it } from 'vitest';
import { isMac } from './platform';

// #179: the macOS release job ran the tests with `isMac` true, because Node's `navigator` is the
// machine's. The setup fixes it for every test; this holds the setup in place on every machine.
// The value is written out, not imported: importing src/test/machine.ts would run it here too.
const TEST_PLATFORM = 'Tab-Bat test machine';
describe('the tests do not depend on the machine', () => {
  it('see the fixed test platform, not the machine one', () => {
    expect(globalThis.navigator.platform).toBe(TEST_PLATFORM);
    expect((globalThis.navigator as { userAgentData?: unknown }).userAgentData).toBeUndefined();
  });

  it('run as on no Mac unless a test mocks it', () => {
    expect(isMac).toBe(false);
  });
});
