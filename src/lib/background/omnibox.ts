/**
 * The search from the address bar: the browser's events, wired to the pure parts in
 * `lib/omnibox.ts`. Private windows and private lists never show up.
 */
import { browser } from 'wxt/browser';
import { t } from '../i18n';
import {
  OLD_SEARCH_REQUEST_KEY,
  omniboxHits,
  omniboxSuggestion,
  pickedNode,
  searchRequestSetting,
} from '../omnibox';
import { isFirefox } from '../platform';
import { listOf } from '../tree/lists';
import type { TreeSync } from '../tree/sync';
import { isOpen, type ListId } from '../tree/types';
import type { createBrowserActions } from './browser-actions';
import type { Background } from './context';

type Suggestion = { content: string; description: string };

/**
 * What the address bar's events do. Typing there can wake the background before the start
 * has loaded the tree (and the lists, which tell what is private): both wait for it in the
 * queue, where the start runs first, and answer with nothing if the tree did not load.
 */
export function omniboxHandlers(
  bg: Pick<Background, 'state' | 'lists' | 'commit' | 'showTreeWindow' | 'toTreeWindow'>,
  actions: Pick<ReturnType<typeof createBrowserActions>, 'activate' | 'restore'>,
  { markup }: { markup: boolean },
) {
  const { state, lists, commit } = bg;
  /** The tree, once the start loaded it; undefined before, or if it failed. */
  const loaded = () => state.sync as TreeSync | undefined;
  const include = (listId: ListId) => !lists.keptPrivate(listId);
  const labels = () => ({
    open: t.background.omniboxOpen,
    saved: t.background.omniboxSaved,
    window: t.background.omniboxWindow,
  });

  function inputChanged(text: string, suggest: (suggestions: Suggestion[]) => void): void {
    const answer = () => {
      const sync = loaded();
      const hits = sync ? omniboxHits(sync.tree.map, text, include) : [];
      suggest(hits.map((hit) => omniboxSuggestion(hit, { markup, labels: labels() })));
    };
    // Loaded: at once, so that typing stays quick; else after the start.
    if (loaded()) answer();
    else commit.enqueue(answer);
  }

  function inputEntered(text: string): void {
    // In the queue like every other action: after the start, and not in the middle of
    // another change.
    commit.enqueue(() => {
      const sync = loaded();
      const nodeId = pickedNode(text);
      const node = sync && nodeId !== undefined ? sync.tree.get(nodeId) : undefined;
      if (!sync || !node || node.type === 'root' || !include(listOf(sync.tree.map, node.id))) {
        // Enter without a pick (or the tree did not load): the hits in the tree window,
        // which also says what went wrong at the start.
        void searchRequestSetting
          .setValue({ query: text.trim(), at: Date.now() })
          .then(() => bg.showTreeWindow());
        return;
      }
      const id = node.id;
      if (isOpen(node)) return actions.activate(id);
      // Many tabs at once: shown in the tree, where the user decides. A window set to one by
      // one only opens as opening it anywhere does (or shows in the tree, saying why not).
      const many = state.openWarning > 0 && sync.tabsToOpen(id) > state.openWarning;
      if (many) {
        void bg.showTreeWindow().then(() => bg.toTreeWindow({ type: 'reveal', nodeId: id }));
        return;
      }
      return actions.restore(id);
    });
  }

  return { inputChanged, inputEntered };
}

export function startOmnibox(bg: Background, actions: ReturnType<typeof createBrowserActions>) {
  // A request an older version left on disk, perhaps typed in a private window.
  // ignore: tried again at the next start.
  void browser.storage.local.remove(OLD_SEARCH_REQUEST_KEY).catch(() => undefined);
  const omnibox = browser.omnibox;
  if (!omnibox) return;
  const handlers = omniboxHandlers(bg, actions, { markup: !isFirefox });
  void omnibox.setDefaultSuggestion({ description: t.background.omniboxDefault });
  omnibox.onInputChanged.addListener(handlers.inputChanged);
  omnibox.onInputEntered.addListener((text) => handlers.inputEntered(text));
}
