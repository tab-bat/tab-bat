import { describe, expect, it } from 'vitest';
import { ERROR_CODES, explainError } from './errors';
import { setLocale, t } from './i18n';
import { DavError } from './sync/webdav';

describe('errors as the user reads them', () => {
  it('every code Tab-Bat throws has a text, in both languages', () => {
    for (const locale of ['en', 'de'] as const) {
      setLocale(locale);
      for (const code of ERROR_CODES) {
        const text = explainError(new Error(code));
        expect(text, `${locale} ${code}`).not.toBe(code);
        expect(text).not.toContain('unexpected');
        expect(text).not.toContain('Unerwartet');
        expect(text.length).toBeGreaterThan(10);
      }
    }
    setLocale('en');
  });

  it('what fetch and the servers say becomes a next step', () => {
    setLocale('de');
    expect(explainError(new TypeError('Failed to fetch'))).toBe(t.errors.unreachable);
    expect(explainError('upload: NetworkError when attempting to fetch resource.')).toBe(
      t.errors.unreachable,
    );
    expect(explainError(new DavError(401, 'PROPFIND /dav/: 401 Unauthorized'))).toBe(
      t.errors.login,
    );
    expect(explainError('GET /v1/list: 403')).toBe(t.errors.login);
    expect(explainError('PUT x: 507 Insufficient Storage')).toBe(t.errors.full);
    expect(explainError('POST /v1/rooms/a/events: 502')).toBe(t.errors.server);
    const timeout = new Error('signal timed out');
    timeout.name = 'TimeoutError';
    expect(explainError(timeout)).toBe(t.errors.timeout);
    expect(explainError(new Error('server-version 2'))).toBe(t.errors.serverVersion);
    setLocale('en');
  });

  it('a text already written for people stays; anything else says what to do', () => {
    expect(explainError(new Error('Tab-Bat may not access that address. Connect again.'))).toBe(
      'Tab-Bat may not access that address. Connect again.',
    );
    expect(explainError(new Error("Cannot read properties of undefined (reading 'x')"))).toContain(
      'diagnostic log',
    );
  });
});
