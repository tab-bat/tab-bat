/**
 * "Tab-Bat: Add link to ›" in the browser's menu on links, and "Move to ›" and "Add a copy to ›"
 * for the current tab in the popup, out of the tracker so that they can be tested: the menu
 * kept as the tree is, what a click on it does, the links that wait in Tab-Bat's small window,
 * to find a target for or to ask about first, and the tab the popup asks about. All have the
 * same targets used last; a page is added as a copy, like a link, and stays open where it is,
 * while a moved tab goes as dropping it at the end of the target does (`moveTo`, which "Move ›"
 * in the tree uses too). Which targets and what becomes of a link or page is decided in
 * `tree/link-targets.ts`.
 *
 * Never silently from private into normal: a link on a page kept private (a private window, a
 * tab of a private list), or such a page itself, goes into a list it would leave only after the
 * user's yes (the menu cannot ask); a tab moves out of a private list, or between private and
 * normal windows, only after the question a drop there asks. The question about a link shows as
 * a dialog in the open Tab-Bat window (`questionView`), else in the small window; the one about
 * the current tab in the popup it was picked in. The browser's menu offers no target of a list
 * kept private.
 */
import { addTexts, t } from '../i18n';
import { errorForLog } from '../diagnostics';
import type { AlreadyThere, LinkWaiting, ToViewMessage } from '../messages';
import { editValue, type StoredValue } from '../settings';
import { ignoreGone, tellView } from './browser-io';
import {
  MENU_ROOT,
  OLD_MENU_ROOTS,
  marksForFront,
  linkContainer,
  linkLanding,
  linkMenu,
  linkTarget,
  isAtTarget,
  menuLink,
  parseMenuId,
  rememberTarget,
  targetLabel,
  targetMoves,
  usedTargetsOf,
  type FrontWindow,
  type MenuEntry,
  type MenuKind,
  type LinkTarget,
  type MenuLink,
} from '../tree/link-targets';
import { tabWithAddress, wouldBeTwice } from '../tree/already-there';
import { tabsOf } from '../tree/labels';
import { toFollow, type Landing } from '../tree/landing';
import { listOf } from '../tree/lists';
import { moveCrossing, neverStored, privateListsLeft } from '../tree/private-list';
import { windowOf } from '../tree/rules';
import type { TreeSync } from '../tree/sync';
import { PRIVATE_LIST, type ListId, type NodeId, type TabNode } from '../tree/types';
import { digestOf } from '../sync/split';
import type { ClosingActions } from './browser-actions/closing';
import type { MoveActions, MoveAgreed } from './browser-actions/move';
import type { OpeningActions } from './browser-actions/opening';
import type { TabActions } from './browser-actions/tabs';
import type { Undoable } from './commit';
import type { Background } from './context';
import { createOlderOne } from './older-one';
import type { SessionStore } from './private-windows-controller';

/** The digest of the menu as built last, in the session's memory (see `LinkMenuDeps.session`). */
const BUILT_SESSION_KEY = 'linkMenuBuilt';

/** An entry of the browser's menu, as `contextMenus.create` (Chrome) and `menus.create` take it. */
export interface MenuItem {
  id: string;
  parentId?: string;
  title?: string;
  type?: 'normal' | 'separator';
  contexts: 'link'[];
}

/** The browser's menus as the link menu uses them. */
export interface LinkMenus {
  create(item: MenuItem): Promise<void>;
  /** Removes an entry with everything below it; one that is not there is no error. */
  remove(id: string): Promise<void>;
  /** Firefox: shows what changed while the menu is open. */
  refresh?(): void;
}

/** The browser's `contextMenus` (Chrome) or `menus` (Firefox), as far as `linkMenusOf` uses it. */
export interface BrowserMenusApi {
  create(item: MenuItem, done: () => void): unknown;
  /** Chrome calls `done`; Firefox gives a promise. */
  remove(id: string, done?: () => void): unknown;
  refresh?(): unknown;
}

/**
 * The browser's menus for the link menu. A `create` the browser refuses (a duplicate id, an
 * entry under a parent that is not there) fails, so that the build is logged and done again;
 * only a `remove` of an entry that is not there is expected and no error.
 */
export function linkMenusOf(
  api: BrowserMenusApi,
  { firefox, lastError }: { firefox: boolean; lastError: () => { message?: string } | undefined },
): LinkMenus {
  return {
    create: (item) =>
      new Promise((resolve, reject) => {
        api.create(item, () => {
          const error = lastError();
          if (error) reject(new Error(error.message ?? 'the browser refused a menu entry'));
          else resolve();
        });
      }),
    remove: (id) =>
      firefox
        ? // ignore: not there yet.
          Promise.resolve(api.remove(id)).then(
            () => undefined,
            () => undefined,
          )
        : new Promise(
            (resolve) =>
              void api.remove(id, () => {
                // ignore: an entry not there to remove; it is built anew in any case.
                void lastError();
                resolve();
              }),
          ),
    ...(api.refresh
      ? {
          // ignore: a menu that closed meanwhile; the next one is shown as built.
          refresh: () => void Promise.resolve(api.refresh?.()).catch(() => undefined),
        }
      : {}),
  };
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
  /**
   * Hands the question about what waits under this token to the open Tab-Bat window
   * (`questionView`) and brings it to the front. Gives that view, which then asks and answers
   * by the token; undefined when none is open, and the small window asks.
   */
  askInView?(token: string): Promise<unknown>;
  /**
   * Brings a browser window to the front: the one the menu was used in, once the Tab-Bat window,
   * which came to the front to ask (`askInView`), has its answer. One gone meanwhile is left.
   */
  toFront?(windowId: number): void;
  /**
   * Closes the small window that answered for this token over this port; a view that asked
   * instead stays open. Not waited for: one gone already is closed.
   */
  closeSmallWindow(port: AnswerPort, token: string): void;
  /**
   * Runs what an answer started, the small window being closed: a notice that no open view
   * shows comes up in the Tab-Bat window, which opens for it if the work failed (see
   * `unseen-notices.ts`).
   */
  showingNotices<T>(work: () => Promise<T>): Promise<T>;
  /** Whether a window is private (Chrome: `incognito`); fails for one that is gone. */
  windowIncognito(windowId: number): Promise<boolean>;
  /** The browser's "no window" in `windows.onFocusChanged`. */
  noWindow: number;
  /**
   * Chrome, which gives no link text with the click: the label of the link read in the tab
   * the menu was used in (`chooseLinkLabel`); undefined when none is found or it cannot be
   * read. Never asked for a private tab.
   */
  linkLabel?(tabId: number, url: string): Promise<string | undefined>;
  /** How long the menu waits after a change before it is built again. */
  delayMs?: number;
  /**
   * The session's memory, where the browser keeps the menu while the background sleeps
   * (Chrome): what the menu was built as is kept there as a digest, without its titles, so
   * that a woken background leaves a menu alone that is still right.
   */
  session?: SessionStore;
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
  windowId?: number;
  incognito: boolean;
}

/** What the popup asks for about the current tab (the message `tab-to-target`). */
export interface TabToTarget {
  /** The popup's own name for this request; what waits for its answer waits under it. */
  token: string;
  /** The browser's id of the tab the popup shows. */
  tabId: number;
  targetId: NodeId;
  /** A copy of its page; without it, the tab moves. */
  copy?: boolean;
}

/**
 * A link in the small window, or the popup's page or tab with a question open: from which list,
 * and the target to ask about. A tab to move is held by its entry (`nodeId`); `link` is only
 * what is shown of it.
 */
interface Waiting {
  menu: MenuKind;
  link: MenuLink;
  /** The list of the page it is on; undefined: a normal page Tab-Bat does not know. */
  source: ListId | undefined;
  /** The browser window the menu was used in. */
  from: number | undefined;
  /** Picked in the popup, which asks and picks again itself. */
  popup?: boolean;
  nodeId?: NodeId;
  /** The window of the page to copy: a copy back into it is meant. */
  ownWindowId?: NodeId;
  targetId?: NodeId;
}

/** The answer of the view that asked: the yes to its question, as far as it was asked. */
export interface LinkAnswer {
  /** Out of a private list (a link, a page or a tab). */
  leave: boolean;
  /** A tab between private and normal windows: closed and opened again in the other kind. */
  reopen?: boolean;
  /** A tab moved: the user said yes to the question of the move (also into the private windows). */
  confirmed?: boolean;
  /** It is in the target's window already: there all the same, or only the older one stays. */
  already?: 'anyway' | 'older';
}

/** The view an answer came from: the small window, or a view that asked. */
export interface AnswerPort {
  postMessage(message: ToViewMessage): void;
}

/** Links waiting at once at most; the oldest goes first (its window says it is gone). */
const MAX_WAITING = 20;

/** An open view of Tab-Bat, as far as `questionView` asks. */
export interface OpenView<P> {
  port: P;
  /** Whether its page is the tree page outside a side panel. */
  treePage: boolean;
  /** The browser window of the tab its page is in; undefined for a side panel. */
  windowId?: number;
}

/**
 * The view that asks a question from the browser's menu instead of the small window: the
 * Tab-Bat window's page (`treeWindowId`), which is brought to the front with the keyboard. A
 * side panel does not: the browser keeps the keyboard in the page beside it, so a keyboard or
 * screen-reader user would not notice the question; the small window takes the focus. Nor
 * does the tree page in a tab of its own. Of several, the one that connected last. None: the
 * small window asks.
 */
export function questionView<P>(
  views: readonly OpenView<P>[],
  treeWindowId: number | null,
): P | undefined {
  if (treeWindowId === null) return undefined;
  return views.filter((v) => v.treePage && v.windowId === treeWindowId).at(-1)?.port;
}

export function createLinkMenu(
  bg: Pick<Background, 'state' | 'commit' | 'lists' | 'log' | 'notify'>,
  actions: Pick<OpeningActions, 'openAddedTabs'> &
    Pick<MoveActions, 'moveEntry' | 'keepBrowserOpen' | 'emptiedByClosing'> &
    Pick<ClosingActions, 'saveAndClose'> &
    Pick<TabActions, 'naming' | 'namingBut' | 'settleHeldBack' | 'activate'>,
  deps: LinkMenuDeps,
) {
  const { state, commit, log, notify } = bg;
  const older = createOlderOne(bg, actions);
  /** The tree, once the start loaded it. */
  const loaded = () => state.sync as TreeSync | undefined;
  const waiting = new Map<string, Waiting>();
  /** The questions an open view asks instead of the small window: token → that view. */
  const inView = new Map<string, unknown>();

  /**
   * The question a view asked is answered: the window the menu was used in comes to the front
   * again, as the browser gives the focus back when the small window closes. Not while the same
   * view has another question to ask.
   */
  function backToPage(token: string): void {
    const view = inView.get(token);
    const from = waiting.get(token)?.from;
    if (view === undefined || from === undefined) return;
    for (const [other, asking] of inView) if (other !== token && asking === view) return;
    deps.toFront?.(from);
  }

  /** Nothing waits under a token any more, in the small window or in a view. */
  function drop(token: string): void {
    waiting.delete(token);
    inView.delete(token);
  }

  /**
   * The list of the page the menu was used on, as the tree has it: a tab of a private list is
   * in that list, also in a private window (decision 0002). A tab of a private window the tree
   * does not have in a list kept private is in the private windows; one the browser does not
   * name counts as private too, so that it asks rather than lets a link through.
   */
  function sourceOf(tab: LinkSourceTab | undefined): ListId | undefined {
    if (!tab) return PRIVATE_LIST;
    const sync = loaded();
    const node = tab.id === undefined ? undefined : sync?.nodeOfTab(tab.id);
    const list = node && sync ? listOf(sync.tree.map, node.id) : undefined;
    if (!tab.incognito) return list;
    // A private tab whose entry is in a normal list (which must not be) still counts as private.
    return list !== undefined && keptPrivate(list) ? list : PRIVATE_LIST;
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
  /** Whether this background has built the menu, or looked for what the one before it built. */
  let looked = false;
  /** Whether the menu built last marks its targets (undefined: none built yet). */
  let builtMarks: boolean | undefined;
  /** One build after another: the browser's menus are changed in several calls. */
  let building: Promise<boolean> = Promise.resolve(false);
  /** A build waits in `building` and has not started: later calls take that one. */
  let queued = false;
  /** The window in front, as the last focus said (Chrome builds the menu for it). */
  let front: FrontWindow | undefined;
  /** Firefox: the marks for the page the menu was shown on, until the focus moves. */
  let shownMarks: boolean | undefined;
  /** Counts the focus changes, so that only the latest one's answer is taken. */
  let focusCount = 0;

  /** The tree or a setting changed: the menu is built again a moment later. */
  function changed(): void {
    if (!deps.menus) return;
    clearTimeout(timer);
    timer = setTimeout(() => void build(), deps.delayMs ?? 1000);
  }

  /**
   * Builds the menu as the tree is now, if that differs from the last one; one build for any
   * number of calls before it starts. Gives whether it changed the browser's menu.
   */
  function build(): Promise<boolean> {
    if (!queued) {
      queued = true;
      building = building.then(() => {
        queued = false;
        return buildNow();
      });
    }
    return building;
  }

  /** Whether the menu marks its targets now: for the page shown on, else the window in front. */
  function marks(sync: TreeSync): boolean {
    return shownMarks ?? marksForFront(sync.tree.map, front, (id) => bg.lists.keptPrivate(id));
  }

  async function buildNow(): Promise<boolean> {
    const menus = deps.menus;
    const sync = loaded();
    if (!menus) return false;
    // A build now covers a change waiting for its own.
    clearTimeout(timer);
    /** The menu, left out while switched off. */
    let model: MenuEntry | undefined;
    let marked = false;
    try {
      const on = await deps.on();
      // Not loaded yet: the start builds it once it is.
      if (on && !sync) return false;
      if (sync) marked = marks(sync);
      if (on && sync) {
        model = linkMenu(sync.tree.map, {
          keptPrivate: (id) => bg.lists.keptPrivate(id),
          used: usedTargetsOf(await deps.used.getValue()),
          recentCount: await deps.recentCount(),
          fromPrivate: marked,
          texts: {
            root: t.linkMenu.root,
            openWindows: t.linkMenu.openWindows,
            wholeWindow: t.linkMenu.wholeWindow,
            find: t.linkMenu.find,
            unnamedGroup: t.treeItem.unnamedGroup,
            tabCount: t.linkMenu.tabCount,
          },
          ampersands: deps.ampersands,
        });
      }
    } catch (error) {
      // A setting that could not be read: the menu stays as it is, and is built at the next change.
      log('link-menu-error', { message: errorForLog(error) });
      return false;
    }
    // The name of the shape is this version's: a menu an earlier one built never counts as this.
    const shape = JSON.stringify({ links: model ?? null });
    const digest = deps.session && (await digestOf(shape));
    if (!looked) {
      looked = true;
      // ignore: unknown what the browser has: built anew.
      const kept = await deps.session?.get(BUILT_SESSION_KEY).catch(() => undefined);
      if (digest !== undefined && kept?.[BUILT_SESSION_KEY] === digest) built = shape;
    }
    if (shape === built) {
      builtMarks = marked;
      return false;
    }
    built = shape;
    try {
      // Not while it is built: a background stopped halfway leaves half a menu.
      // ignore: the session's memory is full: the menu follows the tree all the same.
      await deps.session?.set({ [BUILT_SESSION_KEY]: null }).catch(() => undefined);
      for (const id of [MENU_ROOT, ...OLD_MENU_ROOTS]) await menus.remove(id);
      if (model) await create(menus, model);
      builtMarks = marked;
      // ignore: not kept: the next background builds it once more.
      await deps.session?.set({ [BUILT_SESSION_KEY]: digest }).catch(() => undefined);
      // Firefox: a menu shown meanwhile, also one that opened halfway through this build with
      // only some of the entries, shows them all now; with none shown, nothing happens.
      menus.refresh?.();
      return true;
    } catch (error) {
      // Built again at the next change, whatever is there now.
      built = '';
      builtMarks = undefined;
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
   * Firefox: the menu is about to show on a link in this tab. A page kept private
   * marks every target (all of normal lists) with ⚠; the menu shows the change at once, as it
   * shows every build that ends while it is open (`buildNow`).
   */
  function shown(tab: LinkSourceTab | undefined): void {
    shownMarks = keptPrivate(sourceOf(tab));
    void build();
  }

  /**
   * A window came to the front (a right-click brings its window there first). Chrome builds its
   * menu ahead, the same in every window: when the window's marks differ from the menu's, it
   * is built again at once in the other variant, ⚠ on every target in a private window. Focus
   * leaving the browser changes nothing. A right-click straight after the focus may still find
   * the menu as it was; the question after the click covers that. `atStart`: the window in
   * front when the background starts, taken only if no focus came first.
   */
  function focused(windowId: number, atStart = false): void {
    if (!deps.menus || windowId === deps.noWindow || (atStart && focusCount > 0)) return;
    const count = ++focusCount;
    void deps.windowIncognito(windowId).then(
      (incognito) => {
        // A later focus came meanwhile: its answer decides.
        if (count !== focusCount) return;
        front = { windowId, incognito };
        shownMarks = undefined;
        const sync = loaded();
        // Not loaded yet: the start builds it for this window. Same marks: nothing to do.
        if (!sync || builtMarks === undefined || marks(sync) === builtMarks) return;
        void build();
      },
      // ignore: the window is gone; the next focus says which one is in front.
      () => undefined,
    );
  }

  // --- A click ---------------------------------------------------------------------------

  /** A click on one of the menu's entries; others are not this menu's. */
  function clicked(click: LinkClick, tab: LinkSourceTab | undefined): void {
    const asked = parseMenuId(click.menuItemId);
    if (!asked) return;
    // Read right away, while the click's access to the tab is fresh; awaited in the queue.
    const label =
      click.linkText === undefined &&
      typeof click.linkUrl === 'string' &&
      tab?.id !== undefined &&
      !tab.incognito
        ? // ignore: no label read: the address stays the title, as before.
          deps.linkLabel?.(tab.id, click.linkUrl).catch(() => undefined)
        : undefined;
    // In the queue: after the start (the click may wake the background), and on the tree as
    // it is then.
    commit.enqueue(async () => {
      const sync = loaded();
      if (!sync) return;
      // The page's window may not be in the tree yet: whether it is private is asked below.
      await actions.settleHeldBack();
      const link = menuLink(click.linkUrl, click.linkText ?? (await label));
      if (!link) return notify(t.linkMenu.notWeb);
      const menu = 'link';
      const source = sourceOf(tab);
      const from = tab?.windowId;
      if ('find' in asked) return wait({ menu, link, source, from });
      const target = linkTarget(sync.tree.map, asked.targetId);
      if (!target) {
        // The menu was older than the tree: another target, in the small window.
        changed();
        return wait({ menu, link, source, from });
      }
      const entry = { menu, link, source, from } as const;
      if (leaves(source, target.id) || alreadyThere(entry, target)) {
        return wait({ ...entry, targetId: target.id });
      }
      return add(menu, link, target);
    });
  }

  // --- The current tab, from the popup ----------------------------------------------------

  /** The entry of the browser's tab the popup means, once windows held back are decided. */
  async function entryOf(tabId: number): Promise<TabNode | undefined> {
    await actions.settleHeldBack();
    return loaded()?.nodeOfTab(tabId);
  }

  /**
   * "Move to ›" and "Add a copy to ›" in the popup: the tab shown there, named by the browser's
   * id as its window may not be in the tree yet, moves to the target as dropping it at the
   * target's end does, or its page is added there as a copy, like a link. In the queue, on the
   * tree as it is then. What the tree's drop would ask about (out of a private list, between
   * private and normal windows, into the private windows), and a copy of a page kept private,
   * is asked about first, in the popup itself: it then waits under the popup's `token`, and
   * counts as a no when the popup closes (`viewClosed`). With nothing to ask, or with the yes,
   * the background does it, whether the popup is still open or not.
   */
  async function tabToTarget(asked: TabToTarget, port: AnswerPort): Promise<Undoable | void> {
    const { token, tabId, targetId, copy } = asked;
    const sync = loaded();
    if (!sync) return;
    const refuse = (text: string) => {
      notify(text, { outcome: 'failed' });
      tellView(port, { type: 'link', token });
    };
    const node = await entryOf(tabId);
    if (!node) return refuse(t.linkMenu.move.notInTree);
    const map = sync.tree.map;
    const target = linkTarget(map, targetId);
    if (!target) return refuse(t.linkMenu.move.targetGone);
    const link = copy ? menuLink(node.url, node.title) : { url: node.url, title: node.title };
    if (!link) return refuse(t.linkMenu.page.notWeb);
    const windowId = windowOf(map, node.id)?.chromeWindowId ?? undefined;
    const source = copy
      ? sourceOf({
          id: tabId,
          incognito:
            windowId === undefined ||
            // ignore: the window is gone: it counts as private and asks.
            (await deps.windowIncognito(windowId).catch(() => true)),
        })
      : listOf(map, node.id);
    const entry: Waiting = {
      menu: copy ? 'page' : 'move',
      link,
      source,
      from: undefined,
      popup: true,
      ...(copy ? { ownWindowId: windowOf(map, node.id)?.id } : { nodeId: node.id }),
    };
    const asks =
      (copy ? leaves(source, target.id) : asksMove(node.id, target.id, { leave: false })) ||
      alreadyThere(entry, target) !== undefined;
    if (asks) {
      keep(token, { ...entry, targetId: target.id });
      inView.set(token, port);
      return tellView(port, view(token));
    }
    return copy
      ? settled(token, port, t.linkMenu.notAdded, () => add('page', link, target))
      : settled(token, port, t.background.movingRefused, () =>
          moveTo([node.id], target.id, agreedFor(node.id, target.id), sayMoved, {
            follow: true,
          }),
        );
  }

  /**
   * Whether "Move to ›" is asked about in the popup first: only the answer says whether the tab
   * moves at all, and so whether anything opens along with it.
   */
  async function asksFirst({ tabId, targetId, copy }: TabToTarget): Promise<boolean> {
    if (copy) return false;
    const node = await entryOf(tabId);
    const target = node && linkTarget(state.sync.tree.map, targetId);
    if (!target) return false;
    const { map } = state.sync.tree;
    const link = { url: node.url, title: node.title };
    const entry: Waiting = {
      menu: 'move',
      link,
      source: listOf(map, node.id),
      from: undefined,
      nodeId: node.id,
    };
    return (
      asksMove(node.id, target.id, { leave: false }) || alreadyThere(entry, target) !== undefined
    );
  }

  /**
   * The browser's id of the tab that moves with this answer; undefined when there is still
   * something to ask, or when nothing moves (only the older one stays).
   */
  function movesWith(token: string, targetId: NodeId, given: LinkAnswer): number | undefined {
    const entry = waiting.get(token);
    const map = loaded()?.tree.map;
    const target = map && linkTarget(map, targetId);
    const node = entry?.nodeId === undefined ? undefined : map?.get(entry.nodeId);
    if (!entry || !target || node?.type !== 'tab') return undefined;
    if (asksMove(node.id, target.id, given)) return undefined;
    if (!given.already && alreadyThere(entry, target)) return undefined;
    if (given.already === 'older') {
      const { tabs, twice } = wouldBeTwice(map!, node.id, windowOf(map!, target.id)!.id);
      if (twice.length === 0 || twice.length === tabs.length) return undefined;
    }
    return node.chromeTabId ?? undefined;
  }

  /**
   * How many saved tabs "Move to ›" would open along with the tab: those of a closed window
   * that opens with all its tabs then (the setting "Open tabs moved into a closed window").
   * The tree's question about many tabs goes by this, as the popup shows no window opening.
   */
  function opensAlong({ targetId, copy }: Pick<TabToTarget, 'targetId' | 'copy'>): number {
    const sync = loaded();
    const target = sync && linkTarget(sync.tree.map, targetId);
    if (!target || copy || state.moveIntoSaved !== 'open-all') return 0;
    const window = windowOf(sync.tree.map, target.id);
    if (!window || window.chromeWindowId !== null || sync.blockedByLock(window.id)) return 0;
    return tabsOf(sync.tree.map, window.id).filter((tab) => tab.chromeTabId === null).length;
  }

  /**
   * Whether moving an entry to a target needs a yes the answer does not give: the question a
   * drop there asks (`moveCrossing`), whatever "do not ask again" says.
   */
  function asksMove(nodeId: NodeId, targetId: NodeId, answer: LinkAnswer): boolean {
    const map = state.sync.tree.map;
    const crossing = moveCrossing(bg.lists.lists, [listOf(map, nodeId)], listOf(map, targetId));
    if (crossing.across && !answer.reopen) return true;
    if (crossing.left.length > 0 && !answer.leave) return true;
    return crossing.keptNowhere && !answer.confirmed;
  }

  /**
   * What is in the target's window already of what waits (`already-there.ts`), for the question;
   * undefined: nothing, or the setting is off. A page copied back into its own window is meant.
   */
  function alreadyThere(entry: Waiting, target: LinkTarget): AlreadyThere | undefined {
    if (!state.sayAlreadyThere) return undefined;
    const map = state.sync.tree.map;
    const windowId = windowOf(map, target.id)?.id;
    if (windowId === undefined || windowId === entry.ownWindowId) return undefined;
    const { url } = entry.link;
    if (entry.nodeId === undefined) {
      const there = tabWithAddress(map, windowId, url);
      return there && older.askTwice(windowId, there.id, { url, tabs: 1, twice: 1 });
    }
    const { tabs, twice } = wouldBeTwice(map, entry.nodeId, windowId);
    const [first] = twice;
    return (
      first &&
      older.askTwice(windowId, first.older, { url, tabs: tabs.length, twice: twice.length })
    );
  }

  /**
   * "Close this tab, keep the one there" instead of a move: what the target's window has already
   * closes, and the older one stays with what the user put on both. Tabs below it that are not
   * there yet move as they would have. One step to undo. Nothing closes if the one there is gone.
   */
  async function keepThere(nodeId: NodeId, target: LinkTarget): Promise<Undoable | void> {
    const map = state.sync.tree.map;
    const windowId = windowOf(map, target.id)!.id;
    const { tabs, twice } = wouldBeTwice(map, nodeId, windowId);
    if (twice.length === 0) return notify(t.alreadyThere.olderGone, { outcome: 'failed' });
    const agreed = agreedFor(nodeId, target.id);
    let moved: Undoable | void = undefined;
    let there = twice;
    const previous = new Map(twice.map(({ added }) => [added, map.get(added)!]));
    if (twice.length < tabs.length) {
      moved = await moveTo([nodeId], target.id, agreed, sayMoved);
      // What the browser refused to move stays where it is.
      const now = state.sync.tree.map;
      there = twice.filter(({ added }) => windowOf(now, added)?.id === windowId);
      if (!moved || there.length === 0) return moved;
      // Stored before anything closes; one step with what follows.
      moved = { ...moved, joins: crypto.randomUUID() };
      await commit.flush(moved);
      const { crossing } = commit.latest('undo') ?? {};
      if (crossing) commit.allowCrossing(crossing);
    }
    const kept = await older.keepOlder(there, { agreed, before: { ...(moved ?? {}), previous } });
    notify(kept.said, kept.all ? { transient: true } : { outcome: 'failed' });
    return kept.step;
  }

  /** What a move of an entry to a target needs said, now that it is agreed or needs nothing. */
  function agreedFor(nodeId: NodeId, targetId: NodeId): MoveAgreed {
    const map = state.sync.tree.map;
    const crossing = moveCrossing(bg.lists.lists, [listOf(map, nodeId)], listOf(map, targetId));
    return { reopen: crossing.across, leave: crossing.left.length > 0 };
  }

  /** Keeps what waits for an answer, `MAX_WAITING` at most. */
  function keep(token: string, entry: Waiting): void {
    waiting.set(token, entry);
    for (const old of waiting.keys()) {
      if (waiting.size <= MAX_WAITING) break;
      drop(old);
    }
  }

  /**
   * Keeps a link and opens the small window for it; a question about a target (`targetId`)
   * goes to the open Tab-Bat window instead, if there is one (`askInView`).
   */
  async function wait(entry: Waiting): Promise<void> {
    const token = crypto.randomUUID();
    keep(token, entry);
    if (entry.targetId !== undefined && deps.askInView) {
      try {
        const view = await deps.askInView(token);
        if (view !== undefined) {
          inView.set(token, view);
          return;
        }
      } catch (error) {
        // The small window asks instead.
        log('link-view-error', { message: errorForLog(error) });
      }
    }
    await openSmallWindow(token);
  }

  async function openSmallWindow(token: string): Promise<void> {
    try {
      await deps.openWindow(token);
    } catch (error) {
      drop(token);
      log('link-window-error', { message: errorForLog(error) });
      notify(t.linkMenu.noWindow);
    }
  }

  /**
   * A view asked about a target that is gone meanwhile: the link waits on without it, and the
   * small window opens to pick another, as it does after its own question. The popup still
   * shows the targets: there nothing waits any more, and the user picks again.
   */
  function pickAgain(token: string, entry: Waiting): void {
    if (entry.popup) {
      drop(token);
      return notify(t.linkMenu.move.targetGone, { outcome: 'failed' });
    }
    inView.delete(token);
    waiting.set(token, withoutTarget(entry));
    notify(addTexts(entry.menu).targetGone);
    void openSmallWindow(token);
  }

  /** What waits, without the target it was asked about. */
  function withoutTarget(entry: Waiting): Waiting {
    return {
      menu: entry.menu,
      link: entry.link,
      source: entry.source,
      from: entry.from,
      ...(entry.nodeId !== undefined ? { nodeId: entry.nodeId } : {}),
      ...(entry.ownWindowId !== undefined ? { ownWindowId: entry.ownWindowId } : {}),
    };
  }

  /** Keeps a target among the targets used last, if its list is not kept private. */
  function remember(targetId: NodeId): void {
    if (bg.lists.keptPrivate(listOf(state.sync.tree.map, targetId))) return;
    // Kept only once the link is in; a failure only leaves the menu's order as it was.
    void editValue(deps.used, (now) => rememberTarget(usedTargetsOf(now), targetId))
      .then(changed)
      .catch((error: unknown) => log('link-used-error', { message: errorForLog(error) }));
  }

  /**
   * Adds the link or page at the end of a target: opened in the background where `linkLanding`
   * says, else saved (the caller found the target on the tree as it is now, in the same task).
   * One step to undo. The target's name is said only if it is not kept private.
   */
  async function add(menu: MenuKind, link: MenuLink, target: LinkTarget): Promise<Undoable | void> {
    const sync = state.sync;
    const id = sync.addLink(target.id, {
      ...link,
      container: linkContainer(sync.tree.map, target),
    });
    if (id === undefined) return;
    const named = !bg.lists.keptPrivate(listOf(sync.tree.map, target.id));
    const label = named ? targetLabel(sync.tree.map, target, t.treeItem.unnamedGroup) : undefined;
    const opened =
      linkLanding(sync.tree.map, target) === 'open'
        ? await actions.openAddedTabs([id]).catch((error: unknown) => {
            // It is in the tree: saved there, or open if it got that far, and a step to undo.
            log('link-open-error', { message: errorForLog(error) });
            const tab = sync.tree.get(id);
            return tab?.type === 'tab' && tab.chromeTabId !== null ? [id] : [];
          })
        : [];
    if (named) remember(target.id);
    const text = addTexts(menu);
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
    return {
      ...actions.naming([id], (name) => t.background.withEntries(text.step, name, 0), text.step),
      ...(opened.length > 0 ? { close: opened } : {}),
    };
  }

  /** Says a move from the popup, which closes: in every view that shows notices. */
  const sayMoved = (text: string) => notify(text, { transient: true });

  /**
   * Moves tabs and tab groups to the end of a target, as dropping them there does
   * (`moveEntry` each, into the target): open ones into a closed window as "Open tabs moved
   * into a closed window" says, saved first; what is below them comes along. "Move ›" in the
   * tree and "Move to ›" in the popup. Out of a private list only with
   * `leave`, between private and normal windows only with `reopen`, as for a drop. One step to
   * undo if every part can be undone. A target the entries reached becomes one of the targets
   * used last, unless its list is kept private; `say` gets the notice that names it (for the
   * popup in every view, for the tree in the one that asked), again only if it is not
   * kept private. With `follow` (the popup, whose user goes on with that tab) the first entry
   * comes to the front where it arrived, if it is open there; undo makes it the active tab of
   * its old window again if it was that. Here in the background, as the popup is gone as soon
   * as another window has the focus.
   */
  async function moveTo(
    ids: readonly NodeId[],
    targetId: NodeId,
    agreed: MoveAgreed,
    say: (text: string) => void,
    { follow = false }: { follow?: boolean } = {},
  ): Promise<Undoable | void> {
    const before = linkTarget(state.sync.tree.map, targetId);
    if (!before) return notify(t.linkMenu.move.targetGone, { outcome: 'failed' });
    const moving = targetMoves(state.sync.tree.map, ids, before.id);
    // Already in the target's window (the popup lists that window too): put at its end, but
    // said as no move.
    const targetWindow = windowOf(state.sync.tree.map, before.id)?.id;
    const within = moving.every((id) => windowOf(state.sync.tree.map, id)?.id === targetWindow);
    // Named before the moves, by the same rule as a move in the tree.
    const names = actions.namingBut(moving, t.background.moved, t.background.move);
    const first = follow ? state.sync.tree.get(moving[0] ?? '') : undefined;
    const wasActive = first?.type === 'tab' && first.chromeTabId !== null && first.active;
    const steps: (Undoable | void)[] = [];
    const landings: Landing[] = [];
    for (const id of moving) {
      const { step, landing } = await actions.moveEntry(id, targetId, 'inside', agreed);
      steps.push(step);
      landings.push(landing);
    }
    // After the moves: the tree as it is now.
    const map = state.sync.tree.map;
    const target = linkTarget(map, targetId);
    if (!target || !moving.some((id) => isAtTarget(map, id, targetId))) return;
    // A tab that was open and is not open there was refused, which is said already: "moved"
    // would hide that. Closed on purpose (the setting), it has moved as asked.
    const wereOpen = landings.flatMap((landing) => landing.wereOpen);
    const arrived = landings
      .flatMap((landing) => landing.open)
      .filter((id) => isAtTarget(map, id, targetId));
    const asSet = landings.some(({ how, wereOpen }) => how === 'saved' && wereOpen.length > 0);
    if (asSet || wereOpen.length === 0 || arrived.length > 0) remember(targetId);
    if (!within && (asSet || arrived.length === wereOpen.length)) {
      const named = !bg.lists.keptPrivate(listOf(map, targetId));
      const text = t.linkMenu.move;
      const there = moving.filter((id) => isAtTarget(map, id, targetId));
      const what = text.movedWhat(there.length, map.get(there[0]!)?.type === 'group');
      const label = named ? targetLabel(map, target, t.treeItem.unnamedGroup) : undefined;
      // Nothing comes to the front then: said that it is closed.
      if (follow && asSet)
        say(label === undefined ? text.savedClosedHere(what) : text.savedClosed(what, label));
      else say(label === undefined ? text.movedHere(what) : text.moved(what, label));
    }
    const followed = follow ? toFollow(landings) : undefined;
    // ignore: closed meanwhile: the move stays done, and a step.
    if (followed !== undefined) await ignoreGone(actions.activate(followed));
    // A part that cannot be undone keeps the move from being a step, as in a batch.
    if (steps.length === 0 || steps.some((step) => !step)) return;
    const done = steps.filter((step): step is Undoable => Boolean(step));
    const close = done.flatMap((step) => step.close ?? []);
    const reopen = done.flatMap((step) => step.reopen ?? []);
    const moveBack = done.flatMap((step) => step.moveBack ?? []);
    return {
      ...names(moving.filter((_, i) => steps[i]?.refused)),
      ...(close.length > 0 ? { close } : {}),
      ...(reopen.length > 0 ? { reopen } : {}),
      ...(moveBack.length > 0 ? { moveBack } : {}),
      ...(wasActive && first ? { front: first.id } : {}),
      ...(done.every((step) => step.onlyInOthers) ? { onlyInOthers: true } : {}),
    };
  }

  // --- The small window ------------------------------------------------------------------

  /**
   * What waits under a token, as the small window or the Tab-Bat window's question shows it.
   * Not a plain read: for a question the Tab-Bat window asks whose target is gone, it opens
   * the small window to pick another and says so (`pickAgain`). Only for `link-ask`
   * and the answers.
   */
  function view(token: string): ToViewMessage {
    const entry = waiting.get(token);
    const sync = loaded();
    if (!entry || !sync) return { type: 'link', token };
    // A tab to move whose entry is gone: nothing waits any more.
    if (entry.nodeId !== undefined && !sync.tree.get(entry.nodeId)) {
      return tabGone(token);
    }
    const list = bg.lists.lists.find((l) => l.id === entry.source);
    const target =
      entry.targetId === undefined ? undefined : linkTarget(sync.tree.map, entry.targetId);
    // A view asks only about a target; without it, the small window picks one.
    if (inView.has(token) && !target) {
      pickAgain(token, entry);
      if (entry.popup) return { type: 'link', token };
    }
    const already = target && alreadyThere(entry, target);
    const link: LinkWaiting = {
      url: entry.link.url,
      title: entry.link.title,
      ...(entry.nodeId !== undefined ? { nodeId: entry.nodeId } : {}),
      ...(keptPrivate(entry.source)
        ? { fromPrivate: neverStored(entry.source) || !list ? {} : { list: list.name } }
        : {}),
      ...(target
        ? {
            ask: {
              targetId: target.id,
              label: targetLabel(sync.tree.map, target, t.treeItem.unnamedGroup),
              ...(entry.nodeId === undefined && leaves(entry.source, target.id)
                ? { leaves: true }
                : {}),
              ...(already ? { already } : {}),
            },
          }
        : {}),
    };
    return { type: 'link', token, link };
  }

  /**
   * The small window picked a target, or confirmed one (`answer`). A link that would leave a
   * private list without that yes, or a tab whose move the tree's drop would ask about, is
   * asked about instead: the background, not the window, decides that. In the queue, on the
   * tree as it is then. With nothing left to ask, the small window closes first and the link,
   * page or tab goes in after that (`settled`), which can take seconds.
   */
  async function answer(
    token: string,
    targetId: NodeId,
    given: LinkAnswer,
    port: AnswerPort,
  ): Promise<Undoable | void> {
    const entry = waiting.get(token);
    const sync = loaded();
    if (!entry || !sync) return tellView(port, { type: 'link', token });
    const target = linkTarget(sync.tree.map, targetId);
    if (!target) {
      if (inView.has(token)) pickAgain(token, entry);
      else {
        notify(addTexts(entry.menu).targetGone);
        waiting.set(token, withoutTarget(entry));
      }
      return tellView(port, view(token));
    }
    if (entry.nodeId !== undefined) return answerMove(token, entry.nodeId, target, given, port);
    const asksLeave = !given.leave && leaves(entry.source, target.id);
    if (asksLeave || (given.already !== 'anyway' && alreadyThere(entry, target))) {
      waiting.set(token, { ...entry, targetId: target.id });
      return tellView(port, view(token));
    }
    return settled(token, port, t.linkMenu.notAdded, () => add(entry.menu, entry.link, target));
  }

  /**
   * Every question is answered: the small window closes, then the work runs. If it breaks off,
   * `failed` is said, as the window it was started from is closed; the queue logs the error.
   */
  function settled<T>(
    token: string,
    port: AnswerPort,
    failed: string,
    work: () => Promise<T>,
  ): Promise<T> {
    backToPage(token);
    drop(token);
    tellView(port, { type: 'link', token, added: true });
    deps.closeSmallWindow(port, token);
    return deps.showingNotices(async () => {
      try {
        return await work();
      } catch (error) {
        notify(failed, { outcome: 'failed' });
        throw error;
      }
    });
  }

  /** The tab to move closed while its question was open: said, and nothing waits any more. */
  function tabGone(token: string): ToViewMessage {
    drop(token);
    notify(t.linkMenu.move.tabGone, { outcome: 'failed' });
    return { type: 'link', token };
  }

  /** The popup's answer for a tab to move (see `answer`). */
  async function answerMove(
    token: string,
    nodeId: NodeId,
    target: LinkTarget,
    given: LinkAnswer,
    port: AnswerPort,
  ): Promise<Undoable | void> {
    const entry = waiting.get(token)!;
    if (!state.sync.tree.get(nodeId)) return tellView(port, tabGone(token));
    if (asksMove(nodeId, target.id, given) || (!given.already && alreadyThere(entry, target))) {
      waiting.set(token, { ...entry, targetId: target.id });
      return tellView(port, view(token));
    }
    return settled(token, port, t.background.movingRefused, () =>
      given.already === 'older'
        ? keepThere(nodeId, target)
        : moveTo([nodeId], target.id, agreedFor(nodeId, target.id), sayMoved, { follow: true }),
    );
  }

  /** The small window closed without a target, or the user said no: nothing waits any more. */
  function cancel(token: string): void {
    backToPage(token);
    drop(token);
  }

  /**
   * A view closed (or lost its connection): its questions count as answered with no, also
   * those it had not shown yet. A yes it sent before is handled first (the queue).
   */
  function viewClosed(view: unknown): void {
    for (const [token, asking] of inView) if (asking === view) drop(token);
  }

  return {
    changed,
    build,
    shown,
    focused,
    clicked,
    entryOf,
    tabToTarget,
    asksFirst,
    movesWith,
    opensAlong,
    view,
    answer,
    cancel,
    viewClosed,
    moveTo,
  };
}

export type LinkMenu = ReturnType<typeof createLinkMenu>;
