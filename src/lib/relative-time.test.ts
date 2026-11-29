import { describe, expect, it } from 'vitest';
import { agoText } from './relative-time';

describe('how long ago', () => {
  const now = 10 * 24 * 3_600_000;
  it('minutes, hours, then days', () => {
    expect(agoText(now - 5 * 60_000, now, 'en')).toBe('5 minutes ago');
    expect(agoText(now - 3 * 3_600_000, now, 'en')).toBe('3 hours ago');
    expect(agoText(now - 3 * 24 * 3_600_000, now, 'en')).toBe('3 days ago');
    expect(agoText(now - 24 * 3_600_000, now, 'de')).toBe('vor 24 Stunden');
  });
});
