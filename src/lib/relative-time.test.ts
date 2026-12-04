import { describe, expect, it } from 'vitest';
import { agoText, clockText } from './relative-time';

describe('how long ago', () => {
  const now = 10 * 24 * 3_600_000;
  it('minutes, hours, then days', () => {
    expect(agoText(now - 5 * 60_000, now, 'en')).toBe('5 minutes ago');
    expect(agoText(now - 3 * 3_600_000, now, 'en')).toBe('3 hours ago');
    expect(agoText(now - 3 * 24 * 3_600_000, now, 'en')).toBe('3 days ago');
    expect(agoText(now - 24 * 3_600_000, now, 'de')).toBe('vor 24 Stunden');
  });
});

describe('a moment as a status names it', () => {
  const now = new Date(2026, 11, 2, 10, 45).getTime();
  it('the time alone today, with the date on another day', () => {
    expect(clockText(new Date(2026, 11, 2, 0, 5).getTime(), now, 'de')).toBe('00:05');
    expect(clockText(new Date(2026, 11, 2, 10, 42).getTime(), now, 'en-GB')).toBe('10:42');
    expect(clockText(new Date(2026, 11, 1, 23, 59).getTime(), now, 'de')).toBe('01.12.26, 23:59');
  });
});
