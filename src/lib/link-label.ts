/**
 * The label of a link for "Add link to" in Chrome, which gives no link text with the click
 * (Firefox does): read in the tab the menu was used in, from every link there with the same
 * address. A thumbnail without text often has a second link with the same address beside it
 * that names it (the title of a video next to its picture).
 */

/** How long the menu waits for the page's answer before it keeps the address as the title. */
export const LINK_LABEL_WAIT_MS = 1000;

/** One label a link of the page offers, and how much it says (lower is better). */
export interface LabelCandidate {
  rank: number;
  text: string;
}

/**
 * Runs in the page (given to `scripting.executeScript`, so it uses nothing from outside):
 * the labels of every link with exactly this address, in the page's order. Ranks: the
 * link's `title`, its visible text (first line), its `aria-label`, the `alt` of an image in
 * it; 0 to 3 for the link under the pointer, 4 to 7 for the others, 8 to 11 for related ones.
 */
export function linkLabelsInPage(url: string): LabelCandidate[] {
  const found: LabelCandidate[] = [];
  let wanted: URL | undefined;
  try {
    wanted = new URL(url);
  } catch {
    // ignore: not an address: only links with exactly this address are taken.
  }
  // Links to the same page that differ only in parameters of their own, as a video's
  // thumbnail and its title often do (`?v=1&pp=…` beside `?v=1`): same origin and path, and
  // every parameter of the one with fewer in the other, at least one. Ranked after the exact.
  const related = (href: string): boolean => {
    if (!wanted) return false;
    let other: URL;
    try {
      other = new URL(href);
    } catch {
      // ignore: not an address: not related.
      return false;
    }
    if (other.origin !== wanted.origin || other.pathname !== wanted.pathname) return false;
    const mine = [...wanted.searchParams];
    const theirs = [...other.searchParams];
    const [fewer, more] =
      mine.length <= theirs.length ? [mine, other.searchParams] : [theirs, wanted.searchParams];
    return fewer.length > 0 && fewer.every(([key, value]) => more.getAll(key).includes(value));
  };
  // The link the menu was opened on is still under the pointer (`:hover`) right after the
  // click, as a rule: it comes first. Chrome says nothing else about which one it was.
  const hovered = (link: Element): boolean => {
    try {
      return link.matches(':hover');
    } catch {
      // ignore: the page cannot tell: no link counts as the one clicked.
      return false;
    }
  };
  const links = document.querySelectorAll('a[href]');
  for (let i = 0; i < links.length && found.length < 40; i++) {
    const link = links[i] as HTMLAnchorElement;
    const exact = link.href === url;
    if (!exact && !related(link.href)) continue;
    const offset = exact && hovered(link) ? 0 : exact ? 4 : 8;
    const text = (link.innerText || '').split('\n').find((line) => line.trim() !== '') ?? '';
    const alt = link.querySelector('img[alt]')?.getAttribute('alt') ?? '';
    const labels = [link.title, text, link.getAttribute('aria-label') ?? '', alt];
    labels.forEach((label, rank) => {
      if (label.trim() !== '') found.push({ rank: rank + offset, text: label.slice(0, 1000) });
    });
  }
  return found;
}

/**
 * The best label among the candidates: the lowest rank, the first in the page among equals;
 * on one line, at most `max` characters. Undefined when none says anything, or what the
 * page gave is not a list of labels.
 */
export function chooseLinkLabel(candidates: unknown, max: number): string | undefined {
  if (!Array.isArray(candidates)) return undefined;
  let best: { rank: number; text: string } | undefined;
  for (const candidate of candidates as unknown[]) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const { rank, text } = candidate as { rank?: unknown; text?: unknown };
    if (typeof rank !== 'number' || typeof text !== 'string') continue;
    const line = text.replace(/\s+/g, ' ').trim().slice(0, max);
    // Without a letter it names nothing: a video's length on its thumbnail ("12:34"), a count.
    if (!/\p{L}/u.test(line)) continue;
    if (best === undefined || rank < best.rank) best = { rank, text: line };
  }
  return best?.text;
}
