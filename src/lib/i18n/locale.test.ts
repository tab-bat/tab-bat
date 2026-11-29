import { describe, expect, it } from 'vitest';
import { localeFor } from './locale';

describe('interface language', () => {
  it('follows the browser language, with English as the fallback', () => {
    expect(localeFor('de-DE')).toBe('de');
    expect(localeFor('de_AT')).toBe('de');
    expect(localeFor('en-GB')).toBe('en');
    expect(localeFor('fr')).toBe('en');
    expect(localeFor('')).toBe('en');
  });
});

describe('language setting', () => {
  it('uses a fixed language or the browser’s', async () => {
    const { applyLanguageChoice, locale, setLocale } = await import('./locale');
    applyLanguageChoice('de');
    expect(locale()).toBe('de');
    applyLanguageChoice('fr');
    expect(['en', 'de']).toContain(locale());
    setLocale('en');
  });
});
