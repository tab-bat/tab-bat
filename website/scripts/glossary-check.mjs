// Checks the website's words against the extension's glossary (src/lib/i18n/GLOSSARY.md of
// this repository): no page uses a word the glossary lists under "Avoid" for its language. The
// rules are those of the extension's own test (src/lib/i18n/terms.test.ts): whole words, a
// trailing * also matches longer words, case does not matter, and the preferred words and the
// exceptions are blanked out first. The exceptions are the extension's
// (src/lib/i18n/glossary-exceptions.json, both its "messages" and its "documents"), and the
// website's own below, for what occurs on the website alone.
//
// It reads the built pages (dist/en, dist/de): their text, alt texts, titles and
// descriptions. Run `npm run build` first, then `npm run glossary:check`.
// The privacy policy pages are left out: their text is the extension's (docs/PRIVACY.md,
// PRIVACY.de.md), which its own test checks.
// Exit codes: 0 clean, 1 words to change (or an own exception no page uses), 2 cannot check.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '..');
const glossaryFile = path.join(repo, 'src/lib/i18n/GLOSSARY.md');
const exceptionsFile = path.join(repo, 'src/lib/i18n/glossary-exceptions.json');

if (!existsSync(path.join(root, 'dist'))) {
  console.log('glossary-check: no dist/ yet. Run "npm run build" first.');
  process.exit(2);
}

/**
 * The website's own exceptions, each with its reason: phrases with a word to avoid that occur
 * on the website and nowhere in the extension. Empty while the extension's cover everything.
 */
const OWN_EXCEPTIONS = { en: [], de: [] };

/** The extension's exceptions of one language: those of its messages and its documents. */
function extensionExceptions(language) {
  const file = JSON.parse(readFileSync(exceptionsFile, 'utf8'));
  return [...file.messages[language], ...file.documents[language]].map((entry) => entry.text);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readGlossary() {
  const terms = [];
  for (const line of readFileSync(glossaryFile, 'utf8').split('\n')) {
    const [, language, preferred = '', forbidden = ''] = line.split('|').map((c) => c.trim());
    if (language !== 'de' && language !== 'en') continue;
    const words = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter(Boolean);
    terms.push({ language, preferred: words(preferred), forbidden: words(forbidden) });
  }
  return terms;
}

/** A forbidden word as a pattern: a whole word, or with `*` the start of one. */
function pattern(word) {
  const prefix = word.endsWith('*');
  const body = escape(prefix ? word.slice(0, -1) : word).replace(/ /g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}${prefix ? '' : '(?![\\p{L}\\p{N}])'}`, 'giu');
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text) =>
  text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, code) => {
    if (code[0] === '#') {
      const hex = code[1] === 'x' || code[1] === 'X';
      return String.fromCodePoint(parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10));
    }
    return entities[code.toLowerCase()] ?? all;
  });

/** The words a reader sees: text, alt texts, title and descriptions, one entry per piece. */
function pageTexts(html) {
  const pieces = [];
  for (const m of html.matchAll(/\b(?:alt|content|aria-label|title)="([^"]*)"/g)) {
    pieces.push(m[1]);
  }
  // Our own built pages, not a filter against hostile HTML; still case-insensitive and
  // tolerant of `</script >`, so that nothing of a script or style is read as text.
  const body = html
    .replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '\n');
  pieces.push(...body.split('\n'));
  return pieces.map((p) => decode(p).trim()).filter((p) => /\p{L}/u.test(p));
}

function pages(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...pages(full));
    else if (entry.name.endsWith('.html')) found.push(full);
  }
  return found;
}

/** Pages whose text is copied from the extension, not written here. */
const COPIED = new Set(['en/privacy/index.html', 'de/datenschutz/index.html']);

const terms = readGlossary();
const problems = [];
const used = new Set();
for (const language of ['en', 'de']) {
  const own = terms.filter((t) => t.language === language);
  const allowed = [
    ...own.flatMap((t) => t.preferred),
    ...extensionExceptions(language),
    ...OWN_EXCEPTIONS[language],
  ]
    .sort((a, b) => b.length - a.length)
    .map(
      (word) =>
        new RegExp(
          `(?<![\\p{L}\\p{N}])${escape(word).replace(/ /g, '\\s+')}(?:s|e|en|n)?(?![\\p{L}\\p{N}])`,
          'giu',
        ),
    );
  const forbidden = own.flatMap((t) => t.forbidden);
  for (const file of pages(path.join(root, 'dist', language))) {
    const page = path.relative(path.join(root, 'dist'), file).replaceAll('\\', '/');
    if (COPIED.has(page)) continue;
    const seen = new Set();
    for (const text of pageTexts(readFileSync(file, 'utf8'))) {
      if (seen.has(text)) continue;
      seen.add(text);
      for (const phrase of OWN_EXCEPTIONS[language]) {
        if (text.toLowerCase().includes(phrase.toLowerCase())) used.add(phrase);
      }
      const masked = allowed.reduce((rest, word) => rest.replace(word, ' '), text);
      for (const word of forbidden) {
        for (const match of masked.matchAll(pattern(word))) {
          problems.push(`${page}: “${match[0]}” (avoid ${word}) in “${text.slice(0, 160)}”`);
        }
      }
    }
  }
}

// An own exception no page uses any more goes, so that it cannot hide a new word to avoid.
for (const language of ['en', 'de']) {
  for (const phrase of OWN_EXCEPTIONS[language]) {
    if (!used.has(phrase))
      problems.push(`own exception “${phrase}” (${language}) is used by no page`);
  }
}

if (problems.length === 0) {
  console.log(`glossary-check: no words to avoid on the built pages (${terms.length} terms).`);
  process.exit(0);
}
console.log(`glossary-check: ${problems.length} word(s) the glossary says to avoid:\n`);
for (const problem of problems) console.log(`  ${problem}`);
process.exit(1);
