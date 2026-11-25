/**
 * Search in one's own words (stage 1): a query like "der Tab, wo ich auf heise den
 * Artikel über SpaceX gelesen habe" finds the tab without every word having to be in it.
 * Filler words drop out, small typos count, and matches are ranked by how much of the
 * query they cover. Pure functions, so that the search stays testable.
 */

/** Words that say nothing about which tab is meant (German and English). */
const STOP_WORDS = new Set(
  (
    'der die das den dem des ein eine einen einem einer eines und oder aber wo wie was wer ' +
    'wann warum ich du er sie es wir ihr mir mich dir dich mein meine meinen ' +
    'hab habe hast hat haben hatte hatten bin bist ist sind war waren wurde wurden werden ' +
    'auf in im ins an am aus bei mit von vom zu zum zur über unter für um nach vor ' +
    'da dort hier dann so noch schon mal nur auch nicht kein keine ' +
    'tab tabs seite seiten fenster artikel gelesen angesehen angeschaut gesehen irgendwas ' +
    'the a an and or but where when what which who that this these those i me my you your ' +
    'he she it we they was were is are be been have has had do did of on at by with from ' +
    'for to about into over under page pages window article read looked saw seen'
  ).split(/\s+/),
);

/** The words of a query that carry meaning; all words if they are all filler. */
export function searchTerms(query: string, { smart = false } = {}): string[] {
  const words = query
    .toLocaleLowerCase()
    .split(smart ? /[\s,.;:!?„“"'()]+/ : /\s+/)
    .filter(Boolean);
  if (!smart) return words;
  // Very short words ("de" of heise.de) say little, unless they hold a number.
  const meaningful = words.filter(
    (word) => !STOP_WORDS.has(word) && (word.length >= 3 || /\d/.test(word)),
  );
  return meaningful.length > 0 ? meaningful : words;
}

/** Edit distance between two words, giving up beyond `max` (with swapped letters as one). */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [];
  for (let i = 0; i <= a.length; i++) {
    rows.push([i]);
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      if (i === 0) {
        rows[0]!.push(j);
        continue;
      }
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, rows[i - 2]![j - 2]! + 1);
      }
      rows[i]!.push(value);
      best = Math.min(best, value);
    }
    if (i > 0 && best > max) return max + 1;
  }
  return rows[a.length]![b.length]!;
}

/** How a text is checked against the query: 0 if it is no match, else a score up to 1. */
export interface Matcher {
  terms: string[];
  /**
   * `texts` are searched for the words, also with small typos; `extra` (page text) only
   * for the exact words, as it can be long.
   */
  score(texts: string[], extra?: string): number;
  /**
   * The same for texts already joined with spaces and in lower case (`toLocaleLowerCase`):
   * a search over thousands of entries lowers each text once, not on every key.
   */
  scoreLower(lower: string, extraLower?: string): number;
}

/**
 * The matcher for a query. Without `smart`, every word has to appear (the classic search,
 * score 1). With `smart`: a word found counts 1, one with a small typo 0.7; one or two words
 * all have to be found, of more words at least 60 %.
 */
export function matcher(query: string, { smart = false } = {}): Matcher {
  const terms = searchTerms(query, { smart });
  const scoreLower = smart ? smartScore(terms) : classicScore(terms);
  return {
    terms,
    scoreLower,
    score: (texts, extra) =>
      scoreLower(texts.join(' ').toLocaleLowerCase(), extra?.toLocaleLowerCase()),
  };
}

/** Every word has to appear: 1 or 0. A word holds no space, so it is never across texts. */
function classicScore(terms: string[]): Matcher['scoreLower'] {
  return (lower, extraLower) =>
    terms.every((term) => lower.includes(term) || extraLower?.includes(term)) ? 1 : 0;
}

/** Words found count 1, with a small typo 0.7 (see `matcher`). */
function smartScore(terms: string[]): Matcher['scoreLower'] {
  return (lower, extraLower) => {
    let words: string[] | undefined;
    let total = 0;
    let missing = 0;
    for (const term of terms) {
      if (lower.includes(term) || extraLower?.includes(term)) {
        total += 1;
        continue;
      }
      const max = term.length >= 9 ? 2 : term.length >= 5 ? 1 : 0;
      if (max > 0) {
        words ??= lower.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 4);
        if (words.some((word) => editDistance(term, word, max) <= max)) {
          total += 0.7;
          continue;
        }
      }
      missing++;
    }
    if (terms.length <= 2 ? missing > 0 : total / terms.length < 0.6) return 0;
    return total / terms.length;
  };
}
