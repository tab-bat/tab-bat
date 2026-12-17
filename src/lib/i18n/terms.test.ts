import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inEveryLanguage } from '@/lib/i18n';

/**
 * One word per thing: the texts in messages/*.ts use no word that GLOSSARY.md lists
 * under “Avoid”.
 */

type Language = 'en' | 'de';

const glossary = readFileSync('src/lib/i18n/GLOSSARY.md', 'utf8');
const messagesDir = 'src/lib/i18n/messages';

/**
 * Phrases that may contain a forbidden word, with the reason, in glossary-exceptions.json
 * (the website's glossary check reads the same file). They are blanked out before the
 * search, like the preferred words of the glossary: `messages` everywhere, `documents` in the
 * documents only.
 */
interface Exception {
  text: string;
  reason: string;
}
type Exceptions = Record<Language, Exception[]>;

function isExceptions(value: unknown): value is Exceptions {
  if (typeof value !== 'object' || value === null) return false;
  return (['en', 'de'] as const).every((language) => {
    const list: unknown = (value as Record<string, unknown>)[language];
    return (
      Array.isArray(list) &&
      list.every(
        (entry: unknown) =>
          typeof entry === 'object' &&
          entry !== null &&
          typeof (entry as Exception).text === 'string' &&
          (entry as Exception).text.trim() !== '' &&
          typeof (entry as Exception).reason === 'string' &&
          (entry as Exception).reason.trim() !== '',
      )
    );
  });
}

const exceptionsFile: unknown = JSON.parse(
  readFileSync('src/lib/i18n/glossary-exceptions.json', 'utf8'),
);
const { messages: messageExceptions, documents: documentExceptions } = exceptionsFile as {
  messages: unknown;
  documents: unknown;
};
if (!isExceptions(messageExceptions) || !isExceptions(documentExceptions)) {
  throw new Error('glossary-exceptions.json: "messages" and "documents" need en and de lists');
}
const texts = (list: Exception[]) => list.map((exception) => exception.text);
const EXCEPTIONS: Record<Language, string[]> = {
  en: texts(messageExceptions.en),
  de: texts(messageExceptions.de),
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

/**
 * The documents users and the stores read (the source of the store texts, the privacy
 * policy and its German version) use the words of the glossary too, the German one also
 * "du". Code in backticks is left out; the README is for developers, where "code" is code.
 */
const DOCUMENTS: [string, Language][] = [
  ['docs/FEATURES.md', 'en'],
  ['docs/PRIVACY.md', 'en'],
  ['docs/PRIVACY.de.md', 'de'],
  ['docs/store/chrome-en.md', 'en'],
  ['docs/store/chrome-de.md', 'de'],
  ['docs/store/firefox-en.md', 'en'],
  ['docs/store/firefox-de.md', 'de'],
];
const DOCUMENT_EXCEPTIONS: Record<Language, string[]> = {
  en: texts(documentExceptions.en),
  de: texts(documentExceptions.de),
};

/** The lines of a document without code spans and link targets. */
const documentLines = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.replace(/`[^`]*`/g, ' ').replace(/\]\([^)]*\)/g, '] '));

describe.each(DOCUMENTS)('%s', (file, language) => {
  it('uses the words of the glossary', () => {
    const own = terms.filter((term) => term.language === language);
    const allowed = [
      ...own.flatMap((term) => term.preferred),
      ...EXCEPTIONS[language],
      ...DOCUMENT_EXCEPTIONS[language],
    ]
      .sort((a, b) => b.length - a.length)
      .map(
        (word) =>
          new RegExp(
            `(?<![\\p{L}\\p{N}])${escape(word).replace(/ /g, '\\s+')}(?:${language === 'en' ? 's|es' : 's|e|en|n'})?(?![\\p{L}\\p{N}])`,
            'giu',
          ),
      );
    const found: string[] = [];
    documentLines(file).forEach((text, index) => {
      const masked = allowed.reduce((rest, word) => rest.replace(word, ' '), text);
      for (const word of own.flatMap((term) => term.forbidden)) {
        for (const match of masked.matchAll(pattern(word))) {
          found.push(`${file}:${index + 1}: “${match[0]}” (${word})`);
        }
      }
    });
    expect(found).toEqual([]);
  });

  it.runIf(language === 'de')('never addresses the user formally', () => {
    const found = documentLines(file).flatMap((text, index) =>
      formal(text).map((match) => `${file}:${index + 1}: “${match[0]}”`),
    );
    expect(found).toEqual([]);
  });
});

/** Whether a phrase occurs in a text, as the masking finds it (case and spaces aside). */
const occursIn = (phrase: string, text: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escape(phrase).replace(/ /g, '\\s+')}`, 'iu').test(text);

describe('the exceptions of glossary-exceptions.json', () => {
  const messageTexts = (language: Language) =>
    files.flatMap((file) => literalsByLanguage(file)[language].map((literal) => literal.text));
  const documentTexts = (language: Language) =>
    DOCUMENTS.filter(([, of]) => of === language).flatMap(([file]) => documentLines(file));

  it.each(['en', 'de'] as Language[])('are each still used by a checked text (%s)', (language) => {
    // An exception no text uses any more goes, so that it cannot hide a new word to avoid.
    const unused = [
      ...EXCEPTIONS[language].filter(
        (phrase) =>
          ![...messageTexts(language), ...documentTexts(language)].some((text) =>
            occursIn(phrase, text),
          ),
      ),
      ...DOCUMENT_EXCEPTIONS[language].filter(
        (phrase) => !documentTexts(language).some((text) => occursIn(phrase, text)),
      ),
    ];
    expect(unused).toEqual([]);
  });

  it('finds a phrase as the masking does', () => {
    expect(occursIn('run code', 'It may Run  code here')).toBe(true);
    expect(occursIn('any code', 'company code')).toBe(false);
  });
});

/**
 * German addresses the user as "du", never formally. A capital "Ihr" at the start of a
 * sentence that means "its" or "their" then reads as "your" ("Ihr Schlüssel ist nicht auf
 * diesem Gerät"): the owner is named instead ("Der Schlüssel dieser Liste").
 */
const FORMAL = /(?<![\p{L}\p{N}])(?:Sie|Ihr|Ihre|Ihrer|Ihren|Ihrem|Ihres|Ihnen)(?![\p{L}\p{N}])/gu;
/** "Sie" for things and people talked about, at the start of a text or a sentence. */
const THIRD_PERSON = /(?:^\s*|[.:;!?…)“]\s+|\(\s*)Sie(?![\p{L}\p{N}])/gu;
const formal = (text: string) => [...text.replace(THIRD_PERSON, ' ').matchAll(FORMAL)];

describe('German texts', () => {
  it('finds a formal address, not "Sie" for what was just named', () => {
    const found = (text: string) => formal(text).map((match) => match[0]);
    expect(found('Liste fehlt: Ihr Schlüssel ist nicht hier')).toEqual(['Ihr']);
    expect(found('Bitte geben Sie den Schlüssel ein')).toEqual(['Sie']);
    expect(found('Ihre offenen Fenster bleiben offen.')).toEqual(['Ihre']);
    expect(found('Die Tabs bleiben. Sie sind gespeichert; gib ihren Schlüssel ein')).toEqual([]);
  });

  it.each(files)('%s never addresses the user formally', (file) => {
    const found = literalsByLanguage(file).de.flatMap(({ text, line }) =>
      formal(text).map((match) => `${file}:${line}: “${match[0]}” in “${text}”`),
    );
    expect(found).toEqual([]);
  });
});

/**
 * A tab waits in the queue at a place (GLOSSARY.md, "queue"), in the tooltip, while dragging,
 * in the menu and in its dialog alike: no text of the queue says "position".
 */
describe('the queue', () => {
  const POSITION = /(?<![\p{L}\p{N}])position/iu;
  const QUEUE = /(?<![\p{L}\p{N}])(?:queue|warteschlange)/iu;

  it.each(['en', 'de'] as Language[])('has places, never positions (%s)', (language) => {
    const found = files.flatMap((file) => {
      const literals = literalsByLanguage(file)[language];
      return literals
        .filter(({ text }) => QUEUE.test(text) && POSITION.test(text))
        .map(({ text, line }) => `${file}:${line}: “${text.slice(0, 80)}”`);
    });
    expect(found).toEqual([]);
  });

  it('says place in the texts named after the queue, the menu entry and its dialog among them', () => {
    const named = inEveryLanguage((texts) =>
      [texts.contextMenu, texts.tree, texts.treeItem].flatMap((part) =>
        Object.entries(part)
          .filter(([key]) => key.startsWith('queue'))
          .map(([key, value]): string => {
            const text: unknown =
              typeof value === 'function' ? (value as (n: number) => unknown)(2) : value;
            return `${key}: ${String(text)}`;
          }),
      ),
    ).flat();
    expect(named.length).toBeGreaterThan(8);
    expect(named.filter((text) => POSITION.test(text))).toEqual([]);
  });
});
