/**
 * Texts of the interface in English and German, picked by the browser's language (see
 * locale.ts). Usage: `t.tree.search`, or `t.common.tabs(3)` for texts with values.
 * Each part of the interface keeps its texts in messages/<part>.ts.
 */
import alreadyThere from './messages/alreadyThere';
import background from './messages/background';
import common from './messages/common';
import contextMenu from './messages/contextMenu';
import devMenu from './messages/devMenu';
import dialogs from './messages/dialogs';
import errors from './messages/errors';
import help from './messages/help';
import linkMenu from './messages/linkMenu';
import news from './messages/news';
import options from './messages/options';
import placeholder from './messages/placeholder';
import privateWindows from './messages/privateWindows';
import quickList from './messages/quickList';
import settingsSearch from './messages/settingsSearch';
import setup from './messages/setup';
import shortcuts from './messages/shortcuts';
import tree from './messages/tree';
import treeItem from './messages/treeItem';
import { textsIn } from './define';
import { LOCALES } from './locale';

export { intlLocale, locale, setLocale } from './locale';

const parts = {
  alreadyThere,
  background,
  common,
  contextMenu,
  devMenu,
  dialogs,
  errors,
  help,
  linkMenu,
  news,
  options,
  placeholder,
  privateWindows,
  quickList,
  settingsSearch,
  setup,
  shortcuts,
  tree,
  treeItem,
};

type Texts = { [K in keyof typeof parts]: ReturnType<(typeof parts)[K]> };

/** The texts in the current language, by part. */
export const t = Object.defineProperties(
  {},
  Object.fromEntries(Object.entries(parts).map(([name, get]) => [name, { get, enumerable: true }])),
) as Texts;

/**
 * A text in every language of the interface: to know a default value that was saved in the
 * language of then (the first list's name, given at the first start).
 */
export function inEveryLanguage<T>(pick: (texts: Texts) => T): T[] {
  return LOCALES.map((language) =>
    pick(
      Object.fromEntries(
        Object.entries(parts).map(([name, get]) => [name, textsIn<unknown>(get, language)]),
      ) as unknown as Texts,
    ),
  );
}

/**
 * The texts of what goes to a target: a link from the browser's menu (`link`), or the current
 * tab from the popup, as a copy (`page`) or by moving it (`move`), with the texts that name it
 * in place of the ones that name the link.
 */
export function addTexts(menu: 'link' | 'page' | 'move') {
  const texts = t.linkMenu;
  if (menu === 'page') return { ...texts, ...texts.page };
  return menu === 'move' ? { ...texts, ...texts.move } : texts;
}
