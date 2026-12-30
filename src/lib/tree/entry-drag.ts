/**
 * The mark a drag of entries carries beside their text, so that a Tab-Bat view tells entries
 * dragged over from another view from a link out of a web page: to the view they come from
 * they are known by their ids, to any other they would look like an address dropped from
 * outside, also those of private windows and lists.
 *
 * The mark is a type of the drag's data, the only part a page can read before the drop. It
 * says nothing about the entries; its end tells the views apart, by a random text made anew
 * for each.
 */

const ENTRIES_TYPE = 'application/x-tab-bat-entries-';

/** The mark of one view's drags. In small letters, as the browser keeps the types. */
export function newEntriesType(): string {
  return ENTRIES_TYPE + crypto.randomUUID();
}

/**
 * Whose entries a drag with these types holds: this view's (`own`, its mark), those of
 * another view, or none (a link, a file, a text from outside).
 */
export function entriesIn(
  types: readonly string[] | undefined,
  own: string,
): 'here' | 'otherView' | undefined {
  if (types?.includes(own)) return 'here';
  return types?.some((type) => type.startsWith(ENTRIES_TYPE)) ? 'otherView' : undefined;
}
