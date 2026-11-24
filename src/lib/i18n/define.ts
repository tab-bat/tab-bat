import { isMac } from '../platform';
import { withMacKeys } from './keys';
import { locale, type Locale } from './locale';

/**
 * Texts of one part of the interface in every language. English defines the keys and the
 * types; the other languages must have the same keys with the same types. A text is a
 * string, or a function for texts with numbers or names in them (plurals included).
 */
export type Messages<T> = { en: T } & { [L in Exclude<Locale, 'en'>]: NoInfer<T> };

/** The texts in the current language. Read them on use, not at module load. */
export function defineMessages<T extends Record<string, unknown>>(messages: Messages<T>): () => T {
  if (!isMac) return () => messages[locale()];
  // On a Mac the texts name its keys (⌘ instead of Ctrl); converted once per language.
  const converted = new Map<Locale, T>();
  return () => {
    const current = locale();
    if (!converted.has(current)) converted.set(current, withMacKeys(messages[current]));
    return converted.get(current)!;
  };
}
