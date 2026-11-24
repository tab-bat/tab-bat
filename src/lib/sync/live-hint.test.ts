import { describe, expect, it } from 'vitest';
import { LIVE_FAILURES_HINT, nextLiveFailures, showLiveHint } from './live-hint';

describe('live connection hint', () => {
  it('counts refusals in a row and resets on a connection that held', () => {
    let failures = 0;
    failures = nextLiveFailures(failures, false);
    failures = nextLiveFailures(failures, false);
    expect(failures).toBe(2);
    expect(nextLiveFailures(failures, true)).toBe(0);
  });

  it('shows the hint only from the threshold on', () => {
    expect(showLiveHint(0)).toBe(false);
    expect(showLiveHint(LIVE_FAILURES_HINT - 1)).toBe(false);
    expect(showLiveHint(LIVE_FAILURES_HINT)).toBe(true);
    expect(showLiveHint(1000)).toBe(true);
  });

  it('hides the hint again after success', () => {
    let failures = 0;
    for (let i = 0; i < 5; i++) failures = nextLiveFailures(failures, false);
    expect(showLiveHint(failures)).toBe(true);
    failures = nextLiveFailures(failures, true);
    expect(showLiveHint(failures)).toBe(false);
  });
});
