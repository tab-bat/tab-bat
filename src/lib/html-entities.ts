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
    const name = code.toLowerCase();
    // Own names only: `&constructor;` would find what every object inherits.
    return Object.hasOwn(NAMED, name) ? NAMED[name]! : match;
  });
}

/**
 * The text without its tags (`<…>`), in one pass. A pattern such as `<[^>]*>` takes time
 * growing with the square of the length on a run of `<` without `>`, and the HTML comes
 * from outside; a `<` without a `>` after it stays, as with that pattern.
 */
export function stripTags(html: string): string {
  let text = '';
  let at = 0;
  for (;;) {
    const open = html.indexOf('<', at);
    if (open === -1) break;
    const close = html.indexOf('>', open + 1);
    if (close === -1) break;
    text += html.slice(at, open);
    at = close + 1;
  }
  return text + html.slice(at);
}

/**
 * The value of an attribute in an opening tag (the text between the tag's name and its `>`),
 * quoted or not, as written: entities are not decoded. `name` is a fixed name of the caller.
 */
export function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

/**
 * Finds a pattern (with the `g` flag) from a position on, remembering the last answer.
 * Asked from growing positions, as a reader moving through a text does, the text is scanned
 * about once in all; searching afresh for each opening tag would scan to the end each time
 * when the closing ones are missing.
 */
export function forwardSearch(
  text: string,
  pattern: RegExp,
): (from: number) => RegExpExecArray | undefined {
  let last: { from: number; found: RegExpExecArray | null } | undefined;
  return (from) => {
    if (last && from >= last.from && (last.found === null || last.found.index >= from)) {
      return last.found ?? undefined;
    }
    pattern.lastIndex = from;
    const found = pattern.exec(text);
    last = { from, found };
    return found ?? undefined;
  };
}
