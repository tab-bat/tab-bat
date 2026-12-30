import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, explainError } from './errors';
import { setLocale, t } from './i18n';
import { DavError } from './sync/webdav';
import { syncErrorText } from './sync/badge';

/** Codes thrown that never reach the user as a message of their own, with the reason. */
const INTERNAL_CODES: Record<string, string> = {
  // Caught by the settings page, which asks for the comparison code instead.
  'not-ready': 'SyncSettings.svelte',
  // Guards against a caller's mistake (a folder for what is no list, a path out of its
  // folder): should one fire, "unexpected" with the code is what a bug report needs.
  'not-a-list-id': 'event-log.ts',
  'not-a-path': 'store.ts',
  // Drawing the profile's letter into an icon: only logged; the plain icon stays.
  'no-canvas': 'profile-icon.ts',
  'icon-too-slow': 'profile-icon.ts',
  // A snapshot not read whole: the caller takes it as unknown and waits (`snapshotCovers`).
  'snapshot-gone': 'event-log.ts',
  'snapshot-part-missing': 'event-log.ts',
  // A list deleted elsewhere, with a window opened here meanwhile: the round logs it and asks.
  'list-in-use': 'list-sync.ts',
  // The first list keeps its id: the sync status says so in words (`firstListNotSent`).
  'list-key-missing': 'list-sync.ts',
};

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

  it('every code thrown in the source reads as a sentence, not as "unexpected"', () => {
    const thrown = new Map<string, string>();
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
          // Test helpers throw codes of their own fakes.
          if (entry.name !== 'test') walk(path);
        } else if (/\.(ts|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
          for (const match of readFileSync(path, 'utf8').matchAll(
            /new Error\('([a-z][a-z0-9-]*)'\)/g,
          )) {
            thrown.set(match[1] ?? '', path);
          }
        }
      }
    };
    walk('src');
    expect(thrown.size).toBeGreaterThan(5);
    const readable = [...thrown].filter(([code]) => !Object.hasOwn(INTERNAL_CODES, code));
    for (const locale of ['en', 'de'] as const) {
      setLocale(locale);
      for (const [code, path] of readable) {
        // The sync status says its own codes (no access, no consent) through syncErrorText.
        const text = syncErrorText(code) ?? '';
        expect(text, `${locale} ${code} (${path})`).not.toBe(t.errors.unexpected(code));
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
