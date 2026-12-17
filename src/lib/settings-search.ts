/**
 * The search in the settings: which sections and settings hold the words typed, the best ones
 * first, and which pieces of a text to mark. Pure functions: the settings page reads its own
 * texts (`readSettings` in src/entrypoints/options/search/), shows the result and keeps none.
 */
import { joinRanges } from './help-search';

/** The texts of one section or setting, as the page shows them. */
export interface SettingTexts {
  /** The name of the section, the setting or the button. */
  label: string;
  /** Where it is, from the page inwards: "Settings", "Appearance". */
  place: readonly string[];
  /** Its hints and the names of its options, each a text of its own. */
  details: readonly string[];
}

/** Other words for what the page calls differently, in one language. */
export interface SynonymGroup {
  /** What people type. */
  typed: readonly string[];
  /** What the page says instead: a piece of a name (of a section, a setting or a button). */
  means: readonly string[];
}

export interface SettingMatch {
  /** Which of the texts given. */
  index: number;
  /** The label, cut where a word matches (for marking). */
  label: TextPiece[];
  /** The sentence of a hint, or the option, with words the label does not have. */
  detail: TextPiece[] | undefined;
}

/** A piece of a text; `hit` where a word typed is in it. */
export interface TextPiece {
  text: string;
  hit: boolean;
}

/** How much a place of a word counts; the sum over the words orders the matches. */
const RANK = { whole: 6, labelStart: 5, wordStart: 4, inLabel: 3, synonym: 2, detail: 1, place: 0 };

/** Shorter beginnings of a synonym say too little while somebody still types. */
const SYNONYM_FROM = 3;

/** How German writes its umlauts without the keys for them. */
const SPELLED_OUT: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue' };

/** A text to search in, and for each of its letters the place in the text it came from. */
interface Folded {
  text: string;
  at: number[];
}

/**
 * Without case and accents ("Größe" → "grosse"), or with umlauts spelled out ("groesse"), so
 * that both ways of typing them find the word. Letter by letter, to know the places.
 */
function fold(text: string, spelledOut: boolean): Folded {
  let folded = '';
  const at: number[] = [];
  let index = 0;
  for (const letter of text) {
    const lower = letter.toLowerCase();
    const umlaut = spelledOut && Object.hasOwn(SPELLED_OUT, lower) ? SPELLED_OUT[lower] : undefined;
    const plain =
      umlaut ??
      (lower === 'ß'
        ? 'ss'
        : lower < '\u0080'
          ? lower
          : lower.normalize('NFD').replaceAll(/\p{M}/gu, ''));
    folded += plain;
    for (let i = 0; i < plain.length; i++) at.push(index);
    index += letter.length;
  }
  at.push(text.length);
  return { text: folded, at };
}

const plainText = (text: string) => fold(text, false).text;

/** The words of what was typed, without case and accents; signs only separate them. */
export function settingWords(query: string): string[] {
  return [...new Set(plainText(query.normalize('NFC')).split(/[^\p{L}\p{N}]+/u))].filter(Boolean);
}

/** Where the words are in the text, as [start, end) pairs in order, overlaps joined. */
function wordPlaces(text: string, words: readonly string[]): [number, number][] {
  const found: [number, number][] = [];
  for (const { text: folded, at } of [fold(text, false), fold(text, true)]) {
    for (const word of words) {
      for (let i = folded.indexOf(word); i >= 0; i = folded.indexOf(word, i + 1)) {
        // To the start of the letter after the last one, so a letter is marked as a whole.
        let end = i + word.length;
        while (end < folded.length && at[end] === at[end - 1]) end++;
        found.push([at[i]!, at[end]!]);
      }
    }
  }
  return joinRanges(found);
}

/** The text in pieces, those with a word marked. */
function pieces(text: string, words: readonly string[]): TextPiece[] {
  const result: TextPiece[] = [];
  let from = 0;
  for (const [start, end] of wordPlaces(text, words)) {
    if (start > from) result.push({ text: text.slice(from, start), hit: false });
    result.push({ text: text.slice(start, end), hit: true });
    from = end;
  }
  if (from < text.length) result.push({ text: text.slice(from), hit: false });
  return result;
}

/** What the page may say instead of a word typed (also of its beginning). */
function meantBy(word: string, synonyms: readonly SynonymGroup[]): string[] {
  if (word.length < SYNONYM_FROM) return [];
  return synonyms
    .filter(({ typed }) => typed.some((other) => plainText(other).startsWith(word)))
    .flatMap(({ means }) => means.map(plainText));
}

/** A text folded both ways, as the words are looked for in it. */
const bothWays = (text: string) => [fold(text, false).text, fold(text, true).text] as const;
const holds = (text: readonly string[], word: string) => text.some((way) => way.includes(word));
const startsWord = (text: readonly string[], word: string) =>
  text.some((way) => {
    for (let i = way.indexOf(word); i >= 0; i = way.indexOf(word, i + 1)) {
      if (i === 0 || !/[\p{L}\p{N}]/u.test(way[i - 1]!)) return true;
    }
    return false;
  });

/** The sentence of a text with the most of the words: a hint can be long. */
function bestSentence(text: string, words: readonly string[]): string {
  let best = text;
  let most = 0;
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const ways = bothWays(sentence);
    const count = words.filter((word) => holds(ways, word)).length;
    if (count > most) [best, most] = [sentence, count];
  }
  return best;
}

/**
 * The sections and settings that hold every word: in their name, their hints or options, or
 * (not all of them) in the names of where they are, so that "appearance language" finds the
 * language. A synonym counts for names only. Best first: the whole name (also as a synonym means it), in the name, in a hint; those
 * alike in the order of the page. Nothing typed finds nothing.
 */
export function findSettings(
  settings: readonly SettingTexts[],
  query: string,
  synonyms: readonly SynonymGroup[] = [],
): SettingMatch[] {
  const words = settingWords(query);
  if (words.length === 0) return [];
  const typed = words.map((word) => ({ word, meant: meantBy(word, synonyms) }));
  const whole = words.join(' ');

  const found: (SettingMatch & { rank: number })[] = [];
  settings.forEach(({ label, place, details }, index) => {
    const name = bothWays(label);
    const around = bothWays(place.join(' '));
    const inside = bothWays(details.join('\n'));
    const labelWords = settingWords(label).join(' ');
    let rank = labelWords === whole ? RANK.whole : 0;
    let own = false;
    const missing: string[] = [];
    const marked: string[] = [];
    for (const { word, meant } of typed) {
      const instead = meant.filter((other) => holds(name, other));
      if (holds(name, word)) {
        rank += name.some((way) => way.startsWith(word))
          ? RANK.labelStart
          : startsWord(name, word)
            ? RANK.wordStart
            : RANK.inLabel;
        marked.push(word);
      } else if (instead.length > 0) {
        rank += instead.includes(labelWords) ? RANK.whole : RANK.synonym;
        marked.push(...instead);
      } else if (holds(inside, word)) {
        rank += RANK.detail;
        missing.push(word);
      } else if (holds(around, word)) {
        rank += RANK.place;
        continue;
      } else {
        return;
      }
      own = true;
    }
    if (!own) return;

    let detail: TextPiece[] | undefined;
    if (missing.length > 0) {
      const counts = details.map((text) => {
        const ways = bothWays(text);
        return missing.filter((word) => holds(ways, word)).length;
      });
      const text = details[counts.indexOf(Math.max(...counts))]!;
      detail = pieces(bestSentence(text, missing), missing);
    }
    found.push({ index, rank, label: pieces(label, marked), detail });
  });
  return found
    .sort((a, b) => b.rank - a.rank)
    .map(({ index, label, detail }) => ({ index, label, detail }));
}
