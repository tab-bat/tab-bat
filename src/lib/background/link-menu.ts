/**
 * "Tab-Bat: Add link to ›" in the browser's menu on links (out of the tracker, so that it can
 * be tested): the menu kept as the tree is, what a click on it does, and the links that wait in
 * Tab-Bat's small window, to find a target for or to ask about first. Which targets and what
 * becomes of a link is decided in `tree/link-targets.ts`.
 *
 * Never silently from private into normal: a link on a page kept private (a private window, a
 * tab of a private list) goes into a list it would leave only after the user's yes in the small
 * window (the menu cannot ask). The browser's menu offers no target of a list kept private.
 */
import { t } from '../i18n';
import { errorForLog } from '../diagnostics';
import type { LinkWaiting, ToViewMessage } from '../messages';
import { editValue, type StoredValue } from '../settings';
import {
  LINK_MENU_ROOT,
  linkContainer,
  linkLanding,
  linkMenu,
  linkTarget,
  menuLink,
  parseMenuId,
  rememberTarget,
  targetLabel,
  usedTargetsOf,
  type MenuEntry,
  type MenuLink,
} from '../tree/link-targets';
import { listOf } from '../tree/lists';
import { privateListsLeft } from '../tree/private-list';
import type { TreeSync } from '../tree/sync';
import { PRIVATE_LIST, type ListId, type NodeId } from '../tree/types';
import type { OpeningActions } from './browser-actions/opening';
import type { Undoable } from './commit';
import type { Background } from './context';

/** An entry of the browser's menu, as `contextMenus.create` (Chrome) and `menus.create` take it. */
export interface MenuItem {
  id: string;
  parentId?: string;
  title?: string;
  type?: 'normal' | 'separator';
  contexts: ['link'];
}

/** The browser's menus as the link menu uses them. */
export interface LinkMenus {
  create(item: MenuItem): Promise<void>;
  /** Removes an entry with everything below it; one that is not there is no error. */
  remove(id: string): Promise<void>;
  /** Firefox: shows what changed while the menu is open. */
  refresh?(): void;
}

export interface LinkMenuDeps {
  /** Undefined where the browser has no menus for extensions. */
  menus: LinkMenus | undefined;
  /** Firefox takes "&" as the mark of a menu key. */
  ampersands: boolean;
  /** Whether the menu is offered, and how many targets used last it shows (the settings). */
  on(): Promise<boolean>;
  recentCount(): Promise<number>;
  /** The targets used last on this device (`usedTargetsOf` reads it). */
  used: StoredValue<unknown>;
  /** Opens Tab-Bat's small window for a link waiting under this token. */
  openWindow(token: string): Promise<void>;
  /** How long the menu waits after a change before it is built again. */
  delayMs?: number;
}

/** A click on the menu, as the browser gives it (Firefox names the link's text too). */
export interface LinkClick {
  menuItemId: string | number;
  linkUrl?: string;
  linkText?: string;
}

/** The tab the menu was used in, as far as the browser says. */
export interface LinkSourceTab {
  id?: number;
  incognito: boolean;
}

/** A link in the small window: from which list, and the target to ask about. */
interface Waiting {
  link: MenuLink;
  /** The list of the page it is on; undefined: a normal page Tab-Bat does not know. */
  source: ListId | undefined;
  targetId?: NodeId;
}

/** Links waiting at once at most; the oldest goes first (its window says it is gone). */
const MAX_WAITING = 20;

export function createLinkMenu(
  bg: Pick<Background, 'state' | 'commit' | 'lists' | 'log' | 'notify'>,
  actions: Pick<OpeningActions, 'openAddedTabs'>,
  deps: LinkMenuDeps,
) {
  const { state, commit, log, notify } = bg;
  /** The tree, once the start loaded it. */
  const loaded = () => state.sync as TreeSync | undefined;
  const waiting = new Map<string, Waiting>();

  /**
   * The list of the page the menu was used on. A tab of a private window is in the private
   * windows; one the browser does not name counts as private too (decision 0002), so that it
   * asks rather than lets a link through.
   */
  function sourceOf(tab: LinkSourceTab | undefined): ListId | undefined {
    if (!tab || tab.incognito) return PRIVATE_LIST;
    const sync = loaded();
    const node = tab.id === undefined ? undefined : sync?.nodeOfTab(tab.id);
    return node && sync ? listOf(sync.tree.map, node.id) : undefined;
  }

  const keptPrivate = (source: ListId | undefined) =>
    source !== undefined && bg.lists.keptPrivate(source);

  /** Whether a link from a source would leave a private list by going to a target. */
  function leaves(source: ListId | undefined, targetId: NodeId): boolean {
    const sync = loaded();
    if (source === undefined || !sync) return false;
    return privateListsLeft(bg.lists.lists, [source], listOf(sync.tree.map, targetId)).length > 0;
  }

  // --- The menu --------------------------------------------------------------------------

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The menu as built last, to leave the browser's alone when nothing changed. */
  let built = '';
  /** One build after another: the browser's menus are changed in several calls. */
  let building: Promise<boolean> = Promise.resolve(false);

  /** The tree or a setting changed: the menu is built again a moment later. */
  function changed(): void {
    if (!deps.menus) return;
    clearTimeout(timer);
    timer = setTimeout(() => void build(), deps.delayMs ?? 1000);
  }

  /**
   * Builds the menu as the tree is now, if that differs from the last one (`fromPrivate`: for
   * a page kept private, every target marked). Gives whether it changed the browser's menu.
   */
  function build(fromPrivate = false): Promise<boolean> {
    building = building.then(() => buildNow(fromPrivate));
    return building;
  }

  async function buildNow(fromPrivate: boolean): Promise<boolean> {
    const menus = deps.menus;
    const sync = loaded();
    if (!menus) return false;
    let model: MenuEntry | undefined;
    try {
      const on = await deps.on();
      // Not loaded yet: the start builds it once it is.
      if (on && !sync) return false;
      model =
        on && sync
          ? linkMenu(sync.tree.map, {
              keptPrivate: (id) => bg.lists.keptPrivate(id),
              used: usedTargetsOf(await deps.used.getValue()),
              recentCount: await deps.recentCount(),
              fromPrivate,
              texts: {
                root: t.linkMenu.root,
                openWindows: t.linkMenu.openWindows,
                wholeWindow: t.linkMenu.wholeWindow,
                find: t.linkMenu.find,
                unnamedGroup: t.treeItem.unnamedGroup,
              },
              ampersands: deps.ampersands,
            })
          : undefined;
    } catch (error) {
      // A setting that could not be read: the menu stays as it is, and is built at the next change.
      log('link-menu-error', { message: errorForLog(error) });
      return false;
    }
    const shape = JSON.stringify(model ?? null);
    if (shape === built) return false;
    built = shape;
    try {
      await menus.remove(LINK_MENU_ROOT);
      if (model) await create(menus, model);
      return true;
    } catch (error) {
      // Built again at the next change, whatever is there now.
      built = '';
      log('link-menu-error', { message: errorForLog(error) });
      return false;
    }
  }

  async function create(menus: LinkMenus, entry: MenuEntry, parentId?: string): Promise<void> {
    await menus.create({
      id: entry.id,
      ...(parentId !== undefined ? { parentId } : {}),
      ...(entry.kind === 'separator' ? { type: 'separator' } : { title: entry.title }),
      contexts: ['link'],
    });
    if (entry.kind === 'submenu') {
      for (const child of entry.children) await create(menus, child, entry.id);
    }
  }

  /**
   * Firefox: the menu is about to show on a link of this tab. A page kept private marks every
   * target (all of normal lists) with ⚠; the menu shows the change at once.
   */
  function shown(tab: LinkSourceTab | undefined): void {
    void build(keptPrivate(sourceOf(tab))).then((rebuilt) => {
      if (rebuilt) deps.menus?.refresh?.();
    });
  }

  // --- A click ---------------------------------------------------------------------------

  /** A click on one of the menu's entries; others are not this menu's. */
  function clicked(click: LinkClick, tab: LinkSourceTab | undefined): void {
    const asked = parseMenuId(click.menuItemId);
    if (!asked) return;
    // In the queue: after the start (the click may wake the background), and on the tree as
    // it is then.
    commit.enqueue(async () => {
      const sync = loaded();
      if (!sync) return;
      const link = menuLink(click.linkUrl, click.linkText);
      if (!link) return notify(t.linkMenu.notWeb);
      const source = sourceOf(tab);
      if ('find' in asked) return wait({ link, source });
      const target = linkTarget(sync.tree.map, asked.targetId);
      if (!target) {
        // The menu was older than the tree: another target, in the small window.
        changed();
        return wait({ link, source });
      }
      if (leaves(source, target.id)) return wait({ link, source, targetId: target.id });
      return add(link, target.id);
    });
  }

  /** Keeps a link for the small window and opens that. */
  async function wait(entry: Waiting): Promise<void> {
    const token = crypto.randomUUID();
    waiting.set(token, entry);
    for (const old of waiting.keys()) {
      if (waiting.size <= MAX_WAITING) break;
      waiting.delete(old);
    }
    try {
      await deps.openWindow(token);
    } catch (error) {
      waiting.delete(token);
      log('link-window-error', { message: errorForLog(error) });
      notify(t.linkMenu.noWindow);
    }
  }

  /**
   * Adds the link at the end of a target: opened in the background where `linkLanding` says,
   * else saved. One step to undo. The target's name is said only if it is not kept private.
   */
  async function add(link: MenuLink, targetId: NodeId): Promise<Undoable | void> {
    const sync = state.sync;
    const target = linkTarget(sync.tree.map, targetId);
    if (!target) return notify(t.linkMenu.targetGone);
    const id = sync.addLink(target.id, {
      ...link,
      container: linkContainer(sync.tree.map, target),
    });
    if (id === undefined) return;
    const named = !bg.lists.keptPrivate(listOf(sync.tree.map, target.id));
    const label = named ? targetLabel(sync.tree.map, target, t.treeItem.unnamedGroup) : undefined;
    const opened =
      linkLanding(sync.tree.map, target) === 'open' ? await actions.openAddedTabs([id]) : [];
    if (named) {
      // Kept only once the link is in; a failure only leaves the menu's order as it was.
      void editValue(deps.used, (now) => rememberTarget(usedTargetsOf(now), target.id))
        .then(changed)
        .catch((error: unknown) => log('link-used-error', { message: errorForLog(error) }));
    }
    const text = t.linkMenu;
    notify(
      opened.length > 0
        ? label === undefined
          ? text.openedHere
          : text.opened(label)
        : label === undefined
          ? text.savedHere
          : text.saved(label),
      { transient: true },
    );
    return { label: text.step, ...(opened.length > 0 ? { close: opened } : {}) };
  }

  // --- The small window ------------------------------------------------------------------

  /** What waits under a token, as the small window shows it. */
  function view(token: string): ToViewMessage {
    const entry = waiting.get(token);
    const sync = loaded();
    if (!entry || !sync) return { type: 'link', token };
    const list = bg.lists.lists.find((l) => l.id === entry.source);
    const target =
      entry.targetId === undefined ? undefined : linkTarget(sync.tree.map, entry.targetId);
    const link: LinkWaiting = {
      url: entry.link.url,
      title: entry.link.title,
      ...(keptPrivate(entry.source)
        ? { fromPrivate: entry.source === PRIVATE_LIST || !list ? {} : { list: list.name } }
        : {}),
      ...(target
        ? {
            ask: {
              targetId: target.id,
              label: targetLabel(sync.tree.map, target, t.treeItem.unnamedGroup),
            },
          }
        : {}),
    };
    return { type: 'link', token, link };
  }

  /**
   * The small window picked a target, or confirmed one (`leave`). A link that would leave a
   * private list without that yes is asked about instead: the background, not the window,
   * decides that. In the queue, on the tree as it is then.
   */
  async function answer(
    token: string,
    targetId: NodeId,
    leave: boolean,
    port: { postMessage(message: ToViewMessage): void },
  ): Promise<Undoable | void> {
    const entry = waiting.get(token);
    const sync = loaded();
    if (!entry || !sync) return port.postMessage({ type: 'link', token });
    const target = linkTarget(sync.tree.map, targetId);
    if (!target) {
      notify(t.linkMenu.targetGone);
      waiting.set(token, { link: entry.link, source: entry.source });
      return port.postMessage(view(token));
    }
    if (!leave && leaves(entry.source, target.id)) {
      waiting.set(token, { ...entry, targetId: target.id });
      return port.postMessage(view(token));
    }
    waiting.delete(token);
    const step = await add(entry.link, target.id);
    port.postMessage({ type: 'link', token, added: true });
    return step;
  }

  /** The small window closed without a target: the link waits no longer. */
  function cancel(token: string): void {
    waiting.delete(token);
  }

  return { changed, build, shown, clicked, view, answer, cancel };
}

export type LinkMenu = ReturnType<typeof createLinkMenu>;
