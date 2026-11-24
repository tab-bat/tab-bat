/**
 * Character references in HTML from outside (bookmark files, dragged links): decoded where
 * they are valid, left as they are where not, never thrown on.
 */

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** `&amp;`, `&#38;` and `&#x26;` as the character; unknown names and code points beyond Unicode stay. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith('#')) {
      const hex = code[1] === 'x' || code[1] === 'X';
      const value = hex ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      // `String.fromCodePoint` throws beyond U+10FFFF, and one bad reference in a file or a
      // drop must not lose the rest.
      return Number.isInteger(value) && value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value)
        : match;
    }
    return NAMED[code.toLowerCase()] ?? match;
  });
}
