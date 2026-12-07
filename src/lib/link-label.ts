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
 * link's `title`, its visible text (first line), its `aria-label`, the `alt` of an image in it.
 */
export function linkLabelsInPage(url: string): LabelCandidate[] {
  const found: LabelCandidate[] = [];
  const links = document.querySelectorAll('a[href]');
  for (let i = 0; i < links.length && found.length < 40; i++) {
    const link = links[i] as HTMLAnchorElement;
    if (link.href !== url) continue;
    const text = (link.innerText || '').split('\n').find((line) => line.trim() !== '') ?? '';
    const alt = link.querySelector('img[alt]')?.getAttribute('alt') ?? '';
    const labels = [link.title, text, link.getAttribute('aria-label') ?? '', alt];
    labels.forEach((label, rank) => {
      if (label.trim() !== '') found.push({ rank, text: label.slice(0, 1000) });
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
    if (line === '') continue;
    if (best === undefined || rank < best.rank) best = { rank, text: line };
  }
  return best?.text;
}
