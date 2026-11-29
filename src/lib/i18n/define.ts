import { isMac } from '../platform';
import { withMacKeys } from './keys';
import { locale, type Locale } from './locale';

/**
 * Texts of one part of the interface in every language. English defines the keys and the
 * types; the other languages must have the same keys with the same types. A text is a
 * string, or a function for texts with numbers or names in them (plurals included).
 */
export type Messages<T> = { en: T } & { [L in Exclude<Locale, 'en'>]: NoInfer<T> };

/** Each part's texts in every language, by the function that gives them in the current one. */
const allLanguages = new WeakMap<() => unknown, Messages<Record<string, unknown>>>();

/** The texts in the current language. Read them on use, not at module load. */
export function defineMessages<T extends Record<string, unknown>>(messages: Messages<T>): () => T {
  const get = isMac ? macTexts(messages) : () => messages[locale()];
  allLanguages.set(get, messages);
  return get;
}

/** On a Mac the texts name its keys (⌘ instead of Ctrl); converted once per language. */
function macTexts<T extends Record<string, unknown>>(messages: Messages<T>): () => T {
  const converted = new Map<Locale, T>();
  return () => {
    const current = locale();
    if (!converted.has(current)) converted.set(current, withMacKeys(messages[current]));
    return converted.get(current)!;
  };
}

/** A part's texts in a given language, not the current one (as stored, without Mac keys). */
export function textsIn<T>(part: () => T, language: Locale): T {
  return (allLanguages.get(part) as Messages<T> | undefined)?.[language] ?? part();
}
