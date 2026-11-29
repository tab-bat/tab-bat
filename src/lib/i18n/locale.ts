import { browser } from 'wxt/browser';

/** The languages of the interface. English is the fallback. */
export const LOCALES = ['en', 'de'] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language by its own name, so that one finds it in any language. */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', de: 'Deutsch' };

/** The interface language of the browser, as a BCP 47 tag such as `de-DE`. */
export function uiLanguage(): string {
  try {
    const language = browser.i18n?.getUILanguage?.();
    if (language) return language;
  } catch {
    // ignore: not available, for example in unit tests.
  }
  return globalThis.navigator?.language ?? 'en';
}

/** The interface language for a language tag (`de-AT` → German), otherwise English. */
export function localeFor(language: string): Locale {
  const primary = language.toLowerCase().split(/[-_]/)[0];
  return LOCALES.find((candidate) => candidate === primary) ?? 'en';
}

let current: Locale = localeFor(uiLanguage());

/** The language the interface uses. It follows the browser and does not change at runtime. */
export function locale(): Locale {
  return current;
}

/** Applies the language setting: a fixed language, or the browser's (`browser`). */
export function applyLanguageChoice(choice: string): void {
  current = (LOCALES as readonly string[]).includes(choice)
    ? (choice as Locale)
    : localeFor(uiLanguage());
}

/** For tests: switches the language. */
export function setLocale(next: Locale): void {
  current = next;
}

/** The language tag for `Intl` formats (dates, numbers, sorting). */
export function intlLocale(): string {
  return current === localeFor(uiLanguage()) ? uiLanguage() : current;
}
