import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from './index';
import { LOCALES, setLocale, type Locale } from './locale';

/**
 * Texts that quote a button, menu entry or setting by its name: the name in quotes must be
 * the label as it is, in every language, so that the user finds what the text points to.
 */
const QUOTES: [string, () => string, () => string][] = [
  ['the private move setting', () => t.options.privateMoveAskHint, () => t.dialogs.acrossNoAsk],
  ['the private leave setting', () => t.options.privateLeaveAskHint, () => t.dialogs.acrossNoAsk],
  ['the import help', () => t.help.importText, () => t.dialogs.import],
  ['the import help', () => t.help.importText, () => t.dialogs.linkOpenWindows],
  ['the bookmarks help', () => t.help.bookmarksText, () => t.dialogs.import],
  ['the close-others help', () => t.help.closeOthersText, () => t.contextMenu.closeOthersKept],
  ['the close-all help', () => t.help.closeAllText, () => t.tree.closeAll],
  ['the close-all help', () => t.help.closeAllText, () => t.tree.closeAllQuit],
  ['the close-all help', () => t.help.closeAllText, () => t.tree.privateList],
  ['the close-all tooltip', () => t.tree.closeAllTitle, () => t.tree.privateList],
  ['the quit tooltip', () => t.tree.closeAllQuitTitle, () => t.tree.privateList],
  ['the search help', () => t.help.searchWordsText, () => t.options.searchWords],
  ['the search help', () => t.help.searchPageTextText, () => t.options.searchPageText],
  ['the quick list help', () => t.help.quickListIconText, () => t.options.quickListPopup],
  ['the private windows help', () => t.help.privateKeepText, () => t.options.privateAsk],
  ['the clean-up hint', () => t.dialogs.cleanupHint, () => t.dialogs.cleanupKeep(0)],
  ['the paused clean-up', () => t.dialogs.cleanupAwaySaid, () => t.dialogs.cleanupBack],
  ['where the key is', () => t.options.keyWhere, () => t.options.syncShowKey],
  ['the key made for an empty place', () => t.options.placeEmptyMade, () => t.options.syncShowKey],
  ['a place in use', () => t.options.placeInUse(false, true), () => t.options.syncShowKey],
  [
    'a place with another key',
    () => t.options.placeOtherKey(false, true),
    () => t.options.syncShowKey,
  ],
  ['a new key', () => t.options.syncNewCode, () => t.options.syncShowKey],
  ['the storage help', () => t.help.storageText, () => t.options.syncShowKey],
  ['an old key', () => t.options.syncKeyNotShown, () => t.options.syncKeyOther],
  ['forgetting all', () => t.options.forgetAllIntro, () => t.options.forgetPlace],
  ['the storage help', () => t.help.storageText, () => t.options.forgetPlace],
  ['the storage help', () => t.help.storageText, () => t.options.forgetAll],
];

/** The opening and closing quotes of each language. */
const MARKS: Record<Locale, [string, string]> = { en: ['“', '”'], de: ['„', '“'] };

/** A label as quoted: a count in brackets at its end is left out (“Keep”, not “Keep (0)”). */
const quoted = (label: string, [open, close]: [string, string]) =>
  `${open}${label.replace(/ \(\d+\)$/, '')}${close}`;

afterEach(() => setLocale('en'));

describe.each(LOCALES)('quoted labels (%s)', (language) => {
  for (const [where, text, label] of QUOTES) {
    it(`${where} quotes the label as it is`, () => {
      setLocale(language);
      expect(text()).toContain(quoted(label(), MARKS[language]));
    });
  }
});

/** What names the browser's menus of Tab-Bat, outside the messages and in them. */
const MENU_TEXTS: Record<Locale, string[]> = {
  en: ['docs/PRIVACY.md', 'docs/store/chrome-en.md', 'docs/store/firefox-en.md'],
  de: ['docs/PRIVACY.de.md', 'docs/store/chrome-de.md', 'docs/store/firefox-de.md'],
};

/** The entry in quotes, of either kind: "Tab-Bat: Add link to" or “Tab-Bat › Add this page to ›”. */
const MENU_QUOTE = /["“„](Tab-Bat(?::| ›) [^"“”„]+?)(?: ›)?["“”]/g;

describe.each(LOCALES)('the browser’s menus by their names (%s)', (language) => {
  /**
   * As the browser shows them with every menu on, the default: the one on links by its own
   * title, the two on pages below "Tab-Bat" by their short ones (`link-menu.ts`).
   */
  const shown = () => [
    t.linkMenu.root,
    `Tab-Bat › ${t.linkMenu.page.windowTitle}`,
    `Tab-Bat › ${t.linkMenu.move.windowTitle}`,
  ];
  const quotes = (text: string) => [...text.matchAll(MENU_QUOTE)].map((match) => match[1]!);

  it.each(MENU_TEXTS[language])('%s names all three as the browser shows them', (path) => {
    setLocale(language);
    expect(new Set(quotes(readFileSync(path, 'utf8')))).toEqual(new Set(shown()));
  });

  it('the help, the hints and the news name them so too', () => {
    setLocale(language);
    const texts = JSON.stringify([t.help, t.linkMenu, t.news.milestones]);
    // Without JSON's own quotes: they would take the titles themselves for a mention.
    expect(new Set(quotes(texts.replaceAll('"', '\n')))).toEqual(new Set(shown()));
  });
});
