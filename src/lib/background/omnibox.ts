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
import { isOpen } from '../tree/types';
import type { createBrowserActions } from './browser-actions';
import type { Background } from './context';

export function startOmnibox(bg: Background, actions: ReturnType<typeof createBrowserActions>) {
  // A request an older version left on disk, perhaps typed in a private window.
  void browser.storage.local.remove(OLD_SEARCH_REQUEST_KEY).catch(() => undefined);
  const omnibox = browser.omnibox;
  if (!omnibox) return;
  const { state, lists } = bg;
  const include = (listId: string) => !lists.keptPrivate(listId);
  const labels = () => ({
    open: t.background.omniboxOpen,
    saved: t.background.omniboxSaved,
    window: t.background.omniboxWindow,
  });

  void omnibox.setDefaultSuggestion({ description: t.background.omniboxDefault });

  omnibox.onInputChanged.addListener((text, suggest) => {
    const hits = omniboxHits(state.sync.tree.map, text, include);
    suggest(hits.map((hit) => omniboxSuggestion(hit, { markup: !isFirefox, labels: labels() })));
  });

  omnibox.onInputEntered.addListener((text) => {
    const nodeId = pickedNode(text);
    const node = nodeId === undefined ? undefined : state.sync.tree.get(nodeId);
    if (!node || node.type === 'root' || !include(listOf(state.sync.tree.map, nodeId!))) {
      // Enter without a pick: the hits in the tree.
      void searchRequestSetting
        .setValue({ query: text.trim(), at: Date.now() })
        .then(() => bg.showTreeWindow());
      return;
    }
    const id = nodeId!;
    if (isOpen(node)) {
      void actions.activate(id);
      return;
    }
    // Many tabs at once, or a locked window: shown in the tree, where the user decides.
    const many = state.openWarning > 0 && state.sync.tabsToOpen(id) > state.openWarning;
    if (many || state.sync.blockedByLock(id)) {
      void bg.showTreeWindow().then(() => bg.toTreeWindow({ type: 'reveal', nodeId: id }));
      return;
    }
    bg.commit.enqueue(() => actions.restore(id));
  });
}
