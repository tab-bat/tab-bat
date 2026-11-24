/**
 * Key names on the Mac: the texts name Ctrl, Alt and Shift as on Windows and Linux, and
 * on a Mac they show ⌘, ⌥ and ⇧ instead, written together as Mac users know them (⌘Z).
 */

const KEYS: [RegExp, string][] = [
  // "Ctrl+click" becomes "⌘-click".
  [/\b(?:Ctrl|Strg)\+(?=click|Klick)/g, '⌘-'],
  [/\b(?:Ctrl|Strg)\b\+?/g, '⌘'],
  [/\bAlt\b\+?/g, '⌥'],
  [/\b(?:Shift|Umschalt)\b\+?/g, '⇧'],
];

/** A text with the Mac's key names. */
export function macKeyNames(text: string): string {
  return KEYS.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    text,
  );
}

/** Whether a piece of a help text is a key (`{ kbd }`). */
function isKey(part: unknown): boolean {
  return typeof part === 'object' && part !== null && 'kbd' in part;
}

/**
 * A set of texts with the Mac's key names: in strings, in what text functions return, and
 * in help texts made of pieces, where the "+" between two keys goes away.
 */
export function withMacKeys<T>(value: T): T {
  if (typeof value === 'string') return macKeyNames(value) as T;
  if (typeof value === 'function') {
    return ((...args: unknown[]) =>
      withMacKeys((value as (...a: unknown[]) => unknown)(...args))) as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((part, i) => !(part === '+' && isKey(value[i - 1]) && isKey(value[i + 1])))
      .map((part, i, parts) =>
        // "⌘+click" after a key piece becomes "⌘-click".
        typeof part === 'string' && isKey(parts[i - 1]) && /^\+\p{L}/u.test(part)
          ? macKeyNames(`-${part.slice(1)}`)
          : withMacKeys(part),
      ) as T;
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, part]) => [key, withMacKeys(part)]),
    ) as T;
  }
  return value;
}
