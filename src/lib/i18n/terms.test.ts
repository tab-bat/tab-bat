import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * One word per thing: the texts in messages/*.ts use no word that GLOSSARY.md lists
 * under “Avoid”.
 */

type Language = 'en' | 'de';

const glossary = readFileSync('src/lib/i18n/GLOSSARY.md', 'utf8');
const messagesDir = 'src/lib/i18n/messages';

/**
 * Phrases that may contain a forbidden word, with the reason. They are blanked out before
 * the search, like the preferred words of the glossary.
 */
const EXCEPTIONS: Record<Language, string[]> = {
  de: [
    // The sync of the browser itself (Chrome, Firefox) is called that there; it is not Tab-Bat's.
    'Sync des Browsers',
    'Sync-Passphrase',
    // The sync program of a cloud (OneDrive, Dropbox …) carries the folder; not Tab-Bat's.
    'Sync-Programm',
    // Product name.
    'Syncthing',
    // Program code a javascript: or data: address can run (placeholder page).
    'Code ausführen',
  ],
  en: [
    // Program code a javascript: or data: address can run (placeholder page).
    'run code',
  ],
};

interface Term {
  language: Language;
  preferred: string[];
  forbidden: string[];
}

/** The rows of the glossary table. */
function readGlossary(): Term[] {
  const terms: Term[] = [];
  for (const line of glossary.split('\n')) {
    // ['', language, preferred, forbidden, meaning, '']
    const [, language, preferred = '', forbidden = ''] = line.split('|').map((cell) => cell.trim());
    if (language !== 'de' && language !== 'en') continue;
    const words = (cell: string) =>
      [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '').filter(Boolean);
    terms.push({ language, preferred: words(preferred), forbidden: words(forbidden) });
  }
  return terms;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A forbidden word as a pattern: a whole word, or with `*` the start of one. */
function pattern(word: string): RegExp {
  const prefix = word.endsWith('*');
  const body = escape(prefix ? word.slice(0, -1) : word).replace(/ /g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${prefix ? '' : '(?![\\p{L}\\p{N}])'}`, 'giu');
}

interface Literal {
  text: string;
  line: number;
}

/**
 * The text of every string literal in a source file (quotes and template literals, also
 * the ones inside `${…}`), without comments and code.
 */
function stringLiterals(source: string): Literal[] {
  const literals: Literal[] = [];
  let index = 0;
  const lineAt = (at: number) => source.slice(0, at).split('\n').length;

  function quoted(quote: string) {
    const start = index;
    index++;
    let text = '';
    while (index < source.length && source[index] !== quote) {
      if (source[index] === '\\') index++;
      text += source[index];
      index++;
    }
    index++;
    literals.push({ text, line: lineAt(start) });
  }

  function template() {
    const start = index;
    index++;
    let text = '';
    while (index < source.length && source[index] !== '`') {
      if (source[index] === '\\') {
        text += source[index + 1];
        index += 2;
      } else if (source[index] === '$' && source[index + 1] === '{') {
        index += 2;
        code('}');
        index++;
        text += ' ';
      } else {
        text += source[index];
        index++;
      }
    }
    index++;
    literals.push({ text, line: lineAt(start) });
  }

  /** Code up to the closing character (or the end), skipping comments. */
  function code(end?: string) {
    let depth = 0;
    while (index < source.length) {
      const char = source[index];
      if (char === end && depth === 0) return;
      if (char === '/' && source[index + 1] === '/') {
        while (index < source.length && source[index] !== '\n') index++;
      } else if (char === '/' && source[index + 1] === '*') {
        index = source.indexOf('*/', index + 2) + 2;
      } else if (char === "'" || char === '"') {
        quoted(char);
      } else if (char === '`') {
        template();
      } else {
        if (char === '{') depth++;
        if (char === '}') depth--;
        index++;
      }
    }
  }

  code();
  return literals;
}

/** The literals of a message file, by language (English comes first, then `de: {`). */
function literalsByLanguage(file: string): Record<Language, Literal[]> {
  const source = readFileSync(`${messagesDir}/${file}`, 'utf8');
  const deLine = source.split('\n').findIndex((line) => /^ {2}de: \{/.test(line)) + 1;
  const all = stringLiterals(source);
  return {
    en: all.filter((literal) => deLine === 0 || literal.line < deLine),
    de: all.filter((literal) => deLine > 0 && literal.line >= deLine),
  };
}

const terms = readGlossary();
const files = readdirSync(messagesDir).filter((file) => file.endsWith('.ts'));

describe('glossary', () => {
  it('has terms for both languages', () => {
    expect(terms.filter((term) => term.language === 'de').length).toBeGreaterThan(5);
    expect(terms.filter((term) => term.language === 'en').length).toBeGreaterThan(5);
  });

  it('finds the literals of a message file', () => {
    const found = stringLiterals("a: 'one', b: (n) => `x ${n === 1 ? 'two' : `${n} three`}` // no");
    expect(found.map((literal) => literal.text.trim())).toEqual(['one', 'two', 'three', 'x']);
  });

  it('matches whole words, and with * the start of words', () => {
    expect('Sync-Ordner'.match(pattern('Sync'))).not.toBeNull();
    expect('Syncthing'.match(pattern('Sync'))).toBeNull();
    expect('Speicherort'.match(pattern('Speicher'))).toBeNull();
    expect('des Rechners'.match(pattern('Rechner*'))).not.toBeNull();
    expect('Vergleichscode'.match(pattern('Code'))).toBeNull();
    expect('Last in  step'.match(pattern('in step'))).not.toBeNull();
  });
});

describe.each(files)('%s', (file) => {
  const literals = literalsByLanguage(file);
  it.each(['en', 'de'] as Language[])('uses the words of the glossary (%s)', (language) => {
    const own = terms.filter((term) => term.language === language);
    const allowed = [...own.flatMap((term) => term.preferred), ...EXCEPTIONS[language]]
      .sort((a, b) => b.length - a.length)
      // Whole words, plural endings included, so that “sync” does not hide “synchronize”.
      .map(
        (word) =>
          new RegExp(
            `(?<![\\p{L}\\p{N}])${escape(word).replace(/ /g, '\\s+')}(?:s|e|en|n)?(?![\\p{L}\\p{N}])`,
            'giu',
          ),
      );
    const found: string[] = [];
    for (const { text, line } of literals[language]) {
      const masked = allowed.reduce((rest, word) => rest.replace(word, ' '), text);
      for (const word of own.flatMap((term) => term.forbidden)) {
        for (const match of masked.matchAll(pattern(word))) {
          found.push(`${file}:${line}: “${match[0]}” (${word}) in “${text}”`);
        }
      }
    }
    expect(found).toEqual([]);
  });
});
