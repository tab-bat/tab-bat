/**
 * OneTab's HTML export: a page with `#tabGroupsDiv`, in it a `.tabGroup` per group with its
 * title (`.tabGroupTitleText`), its tab count (`.tabCountInline`) and its list (`.tabList`) of
 * `.tab` rows, each with a link (`a.tabLink`). A group without a name shows its tab count as
 * its title ("5 Tabs", in the language of the browser) and has no count beside it: such a
 * group stays unnamed. Headings and notes inside a group (`.innerGroupTitleText`,
 * `.innerGroupNotes`) become notes in the window, a tab's note (`.tabNotes`) its note; a row
 * indented further than the one before it (`padding-inline-start`) goes below that tab.
 *
 * Read tag by tag, never as a page (there may be no DOM, and the file is from outside), into
 * the groups of the text export, under the same rules (`OneTabGroups`).
 */
import { attribute, decodeEntities, forwardSearch, stripTags } from '../html-entities';
import { MAX_DEPTH } from '../limits';
import { OneTabGroups, oneTabBackup, type OneTabImport } from './onetab';
import type { ImportOptions } from './own-pages';

/** Whether a file's text is OneTab's HTML export (and not a bookmark file). */
export function isOneTabHtml(text: string): boolean {
  return (
    !/<!DOCTYPE\s+NETSCAPE-Bookmark-file/i.test(text.slice(0, 2000)) &&
    text.includes('id="tabGroupsDiv"') &&
    text.includes('class="tabLink"')
  );
}

/** An opening `<div>` or `<a>`: its name, its attributes, and where its content starts. */
interface Element {
  name: 'div' | 'a';
  tag: string;
  start: number;
}

/**
 * The opening `<div>` and `<a>` tags of a text, in one pass; anything else is passed over.
 * The search for each tag's end moves forward only (`forwardSearch`), so a file of opening
 * tags without their ends is still read in one pass.
 */
function* elements(text: string): Generator<Element> {
  const nextTagEnd = forwardSearch(text, />/g);
  const open = /<(div|a)(?=[\s>])/iy;
  for (let index = text.indexOf('<'); index !== -1;) {
    open.lastIndex = index;
    const match = open.exec(text);
    let end: number | undefined;
    if (match) {
      const tagEnd = nextTagEnd(index + match[0].length);
      if (tagEnd) {
        end = tagEnd.index + 1;
        const name = match[1]!.toLowerCase() === 'a' ? 'a' : 'div';
        yield { name, tag: text.slice(index + match[0].length, tagEnd.index), start: end };
      }
    }
    index = text.indexOf('<', end ?? index + 1);
  }
}

/** A text on one line: entities decoded, runs of white space as one space. */
const oneLine = (html: string) => decodeEntities(stripTags(html)).replace(/\s+/g, ' ').trim();

/** A note as written: its lines kept, each trimmed, empty ones at the ends left out. */
const lines = (html: string) =>
  decodeEntities(stripTags(html))
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .trim();

/** The indentation of a row in pixels, from its `padding-inline-start` (or `padding-left`). */
function indentOf(tag: string): number {
  const style = decodeEntities(attribute(tag, 'style') ?? '');
  const match = /padding-(?:inline-start|left)\s*:\s*(\d+(?:\.\d+)?)px/i.exec(style);
  return match ? Number(match[1]) : 0;
}

/** A group's title that is only its tab count ("5 Tabs"): the number, and a word or two. */
const isCountTitle = (title: string, tabs: number) =>
  title.length <= 40 && (title.match(/\d+/g) ?? []).join() === String(tabs);

/** The groups of OneTab's HTML export, see the head of this file. */
export function parseOneTabHtml(text: string, options: ImportOptions = {}) {
  const groups = new OneTabGroups(options);
  const nextDivEnd = forwardSearch(text, /<\/div\s*>/gi);
  const nextLinkEnd = forwardSearch(text, /<\/a\s*>/gi);
  const nextOpening = forwardSearch(text, /<(?:div|a)(?=[\s>])/gi);
  /**
   * The content of an element up to its end tag (the first one: these hold no others), and
   * never past the next opening `<div>` or `<a>`: then the contents read do not overlap, and
   * a file of many opening tags sharing one far end tag is still read about once in all.
   */
  const content = (element: Element) => {
    const end = (element.name === 'a' ? nextLinkEnd : nextDivEnd)(element.start);
    if (!end) return '';
    const next = nextOpening(element.start);
    return text.slice(element.start, Math.min(end.index, next?.index ?? end.index));
  };

  /** The group being read: its title, whether its count stood beside it, its rows. */
  let group: { title: string; counted: boolean; rows: number } | undefined;
  /** The indentation of the rows above the current one, outermost first. */
  let indents: number[] = [];
  let depth = 0;
  /** The last entry was a heading inside the group, which its notes join. */
  let heading = false;

  /** A group's name, known at its end: its title, unless that is only its tab count. */
  const nameOf = (current: NonNullable<typeof group>) =>
    current.counted || !isCountTitle(current.title, current.rows) ? current.title : '';

  for (const element of elements(text)) {
    const classes = new Set((attribute(element.tag, 'class') ?? '').split(/\s+/));
    if (element.name === 'a') {
      if (!group || !classes.has('tabLink')) continue;
      const url = decodeEntities(attribute(element.tag, 'href') ?? '').trim();
      groups.link({
        url,
        title: oneLine(content(element)),
        ...(depth > 0 ? { depth } : {}),
      });
      depth = 0;
      heading = false;
    } else if (classes.has('tabGroup')) {
      if (group) groups.rename(nameOf(group));
      group = { title: '', counted: false, rows: 0 };
      groups.start();
      indents = [];
      depth = 0;
      heading = false;
    } else if (!group) {
      continue;
    } else if (classes.has('tabGroupTitleText')) {
      group.title = oneLine(content(element));
    } else if (classes.has('tabCountInline')) {
      group.counted = true;
    } else if (classes.has('tab')) {
      group.rows++;
      const indent = indentOf(element.tag);
      while (indents.length > 0 && indents.at(-1)! >= indent) indents.pop();
      depth = Math.min(indents.length, MAX_DEPTH - 2);
      indents.push(indent);
    } else if (classes.has('tabNotes')) {
      groups.tabNote(lines(content(element)));
      heading = false;
    } else if (classes.has('innerGroupTitleText')) {
      heading = groups.note(oneLine(content(element)));
      indents = [];
    } else if (classes.has('innerGroupNotes')) {
      const note = lines(content(element));
      if (heading) groups.joinNote(note);
      else groups.note(note);
      heading = false;
      indents = [];
    }
  }
  if (group) groups.rename(nameOf(group));
  return groups.result();
}

/** OneTab's HTML export as a backup to import: a saved window per group. */
export function convertOneTabHtml(
  text: string,
  now = Date.now(),
  options: ImportOptions = {},
): OneTabImport {
  return oneTabBackup(parseOneTabHtml(text, options), now);
}
