/**
 * The browser actions that bring entries in from outside: a backup file (its private lists
 * opened in open-private-lists.ts, its notice made in import-notice.ts), and tabs of another
 * computer or of a list read only here.
 */
import { browser, type Browser } from 'wxt/browser';
import {
  createBackup,
  importBackup,
  soundBackup,
  type BackupData,
  type ImportResult,
} from '../../backup';
import { errorForLog, errorKind } from '../../diagnostics';
import { t } from '../../i18n';
import { openedForChoosing, openPrivateLists as openLists } from '../../lists/open-private-lists';
import { notOpenedReason, ownOrigin, placeholderUrl } from '../../placeholder';
import { codeFromBytes, exportRaw } from '../../sync/format';
import { openInNormalWindow } from '../../normal-window';
import { loadListKey } from '../../sync/keystore';
import { openableUrl } from '../../tree/openable';
import { remoteCopy } from '../../tree/remote-copy';
import { isListId, MAIN_LIST, ROOT_ID, type ListId } from '../../tree/types';
import { canOpenPrivately, ignoreGone } from '../browser-io';
import type { Undoable } from '../commit';
import type { Background } from '../context';
import type { ImportTarget } from '../lists-controller';
import type { ClosingActions } from './closing';
import { importNotice } from './import-notice';
import type { OpeningActions } from './opening';
import type { TabActions } from './tabs';

/** A tab of another computer or of a list read only here, as the view sends it to open. */
type RemoteTab = { url: string; title: string; pinned?: boolean };

export function createImportActions(
  bg: Background,
  {
    clearAll,
    putBack,
    windowsForClearing,
    createWindowAt,
    tellStaySaved,
    windowInTime,
    syncWindowById,
  }: Pick<ClosingActions, 'clearAll' | 'putBack' | 'windowsForClearing'> &
    Pick<OpeningActions, 'createWindowAt' | 'tellStaySaved' | 'windowInTime'> &
    Pick<TabActions, 'syncWindowById'>,
) {
  const { state, lists: listsCtl, log, notify } = bg;

  /**
   * Whether a tree shown read only is a private list (also one that only private windows
   * open): `list:<id>` for the lists read only here.
   */
  function privateRemote(machineId: string): boolean {
    const listId = /^list:(.+)$/.exec(machineId)?.[1];
    return isListId(listId) && listsCtl.keptPrivate(listId);
  }

  /**
   * The tabs of another computer or of a list read only here that open when asked for: those of
   * a private list only the web pages, each address once.
   */
  function remoteTabsToOpen(machineId: string, tabs: readonly RemoteTab[]): readonly RemoteTab[] {
    if (!privateRemote(machineId)) return tabs;
    return tabs.filter(
      (tab, index) =>
        canOpenPrivately(tab.url) && tabs.findIndex((other) => other.url === tab.url) === index,
    );
  }

  /**
   * Opens tabs of another computer or of a list read only here: as a new window, or each
   * as a tab in the last used normal window that is not private (else a new normal window),
   * saying so for those that could not open. Those of a private list open only in a new private
   * window, and only web pages: in a normal window, the tabs would become entries of a
   * normal list. Addresses Tab-Bat does not open by itself open as the placeholder page. In a
   * new window, tabs marked `pinned` are pinned and the tab at `front` comes to the front (a
   * one-by-one window's start tabs and next tab).
   */
  async function openFromRemote(
    machineId: string,
    tabs: readonly RemoteTab[],
    asWindow: boolean,
    front?: number,
  ): Promise<void> {
    if (tabs.length === 0) return;
    const frontTab = front === undefined ? undefined : tabs[front];
    if (privateRemote(machineId)) {
      const opening = remoteTabsToOpen(machineId, tabs);
      if (opening.length === 0) return notify(t.background.privateNothing);
      let created: Browser.windows.Window | undefined;
      try {
        created = await createWindowAt(undefined, {
          incognito: true,
          url: opening.map((tab) => tab.url),
        });
      } catch (error) {
        console.warn('Tab-Bat: private window refused', errorForLog(error));
        return notify(t.background.privateNotAllowed);
      }
      const inFront = opening.findIndex((tab) => tab.url === frontTab?.url);
      await pinAndFront(created, opening, inFront);
      const left = tabs.filter((tab) => !canOpenPrivately(tab.url)).map((tab) => tab.title);
      return tellStaySaved(left);
    }
    const safe = (url: string) =>
      openableUrl(url, ownOrigin()) ? url : placeholderUrl(url, url, notOpenedReason(url));
    if (asWindow) {
      const front = frontTab ? tabs.indexOf(frontTab) : -1;
      const made = await windowInTime(
        browser.windows.create({ url: tabs.map((tab) => safe(tab.url)), focused: true }),
        // Made after all: its tabs as they should be, outside the queue (nothing of the tree).
        (late) => void pinAndFront(late, tabs, front),
      )
        // ignore: refused: nothing opens; the tree is not changed.
        .catch(() => undefined);
      if (made?.done === false) return notify(t.background.newWindowSlow);
      if (made?.value?.id !== undefined) state.sync.openedByUs(made.value.id);
      await pinAndFront(made?.value, tabs, front);
      return;
    }
    // Never into a private window, where they would become private entries; with no normal
    // window to take them (Firefox opens no tab then), a new one.
    const missed = await openInNormalWindow(tabs.map((tab) => safe(tab.url)));
    if (missed.length === 0) return;
    const [first] = missed.map((index) => tabs[index]!);
    notify(
      missed.length === 1
        ? t.background.tabNotOpened(first!.title || first!.url)
        : t.background.tabsNotOpened(missed.length),
    );
  }

  /**
   * In a window just opened with `tabs` (in that order): those marked pinned are pinned, and the
   * one at `front` (if any) comes to the front. A tab gone meanwhile is passed over.
   */
  async function pinAndFront(
    created: Browser.windows.Window | undefined,
    tabs: readonly RemoteTab[],
    front: number,
  ): Promise<void> {
    const opened = created?.tabs ?? [];
    for (const [index, tab] of tabs.entries()) {
      const id = opened[index]?.id;
      if (tab.pinned === true && id !== undefined) {
        await ignoreGone(browser.tabs.update(id, { pinned: true }));
      }
    }
    const frontId = front >= 0 ? opened[front]?.id : undefined;
    if (frontId !== undefined) await ignoreGone(browser.tabs.update(frontId, { active: true }));
  }

  /**
   * Copies windows (or tabs) of another computer's tree into this one, as saved entries
   * after the existing ones. Nothing of them is linked to windows open here.
   */
  function copyFromRemote(machineId: string, nodeIds: string[]): Undoable | void {
    const remote = bg.allRemotes().find((r) => r.machine.id === machineId);
    if (!remote) return;
    // What is in a private list never goes into another one by a copy.
    if (privateRemote(machineId)) return notify(t.background.remoteCopyPrivate);
    const nodes = remoteCopy(remote.nodes, nodeIds, remote.machine.name, Date.now());
    try {
      const added = importBackup(state.sync.tree, soundBackup(createBackup(nodes)));
      return { label: t.background.remoteCopied(remote.machine.name, added.windows, added.tabs) };
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * Adds the windows of a backup (or replaces everything with them) and says what was
   * added. Imported windows with the same tabs as open ones take those over, so that nothing
   * is doubled. Gives whether anything was imported: false when it failed and nothing changed.
   */
  async function addFromBackup(
    load: () => BackupData | Promise<BackupData>,
    target?: ListId | 'keep',
    codes: string[] = [],
    {
      replace = false,
      listKeys = {},
    }: { replace?: boolean; listKeys?: Record<string, string> } = {},
  ): Promise<boolean> {
    let added: ImportResult;
    let into: ImportTarget;
    let locked: number;
    let keptSaved: number;
    let repaired: number;
    /** Everything was cleared for the import, which has not gone through yet. */
    let cleared = false;
    try {
      const sealed = await openPrivateLists(await load(), codes, listKeys);
      locked = sealed.locked;
      // Made sound, also what was sealed and what came from the store.
      const data = soundBackup(sealed.data);
      repaired = data.repaired ?? 0;
      if (replace) {
        // Everything goes only for a file that can take its place, whole.
        if (locked > 0) throw new Error(t.background.replaceLocked);
        const top = data.nodes.find((node) => node.id === ROOT_ID)?.children.length ?? 0;
        if (top === 0) throw new Error(t.background.replaceEmpty);
      }
      // Before anything is deleted: this writes keys and lists and can fail.
      into = await listsCtl.importTarget(data, target, sealed.keys);
      if (replace) {
        // Nor for one of which nothing would go in.
        const goesIn = data.nodes.some(
          (node) => node.parentId === ROOT_ID && into(node.listId ?? MAIN_LIST) !== null,
        );
        if (!goesIn) throw new Error(t.background.replaceNotActive);
        // The backup and the browser's windows first: from here on nothing is waited for.
        const windows = await windowsForClearing();
        if (!windows) return false;
        cleared = true;
        clearAll(windows);
      }
      added = importBackup(state.sync.tree, data, undefined, into);
      // More archived windows than an archive keeps: the rest as saved windows, not left for
      // the next closed window to delete without a backup.
      keptSaved = state.sync.keepArchiveSurplus(added.windowIds);
      // In: only now do the copies stand for what the list held before its deletion.
      for (const listId of into.restored) bg.commit.holdCopies(listId, true);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!cleared) {
        notify(reason);
        return false;
      }
      log('replace-undone', { message: errorKind(error) });
      putBack();
      notify(t.background.replaceFailed(reason));
      return false;
    }
    // It is in: what follows only tidies up, and its failure takes neither the notice nor the
    // step to undo away (after a replace, the only way back to what was there).
    let linked = 0;
    const tidy = async (step: () => Promise<void>) =>
      step().catch((error: unknown) => log('import-tidy', { message: errorKind(error) }));
    await tidy(async () => {
      ({ linked } = await linkOpenWindows(added.windowIds, added.wasOpen));
    });
    // Lists made for it: a fresh install's own empty first list may give its place to one.
    await tidy(async () => {
      await listsCtl.giveFirstListPlace(into.made);
    });
    notify(
      importNotice(added, {
        linked,
        locked,
        keptSaved,
        repaired,
        notActive: into.notActive,
        loading: into.loading,
      }),
    );
    return true;
  }

  /**
   * Opens the private lists sealed in a backup (see `openPrivateLists` in
   * open-private-lists.ts) with the codes given or the keys on this device.
   */
  function openPrivateLists(
    data: BackupData,
    codes: string[],
    listKeys: Record<string, string> = {},
  ) {
    return openLists(data, codes, listKeys, loadListKey);
  }

  /**
   * The private lists of an import file opened for choosing its windows: the opened file,
   * how many stayed locked, and each opened list's key as a code, which the import then
   * gives back so the list keeps it (a list taken along by passphrase keeps the new one).
   * What nothing opened stays sealed in the file (`openedForChoosing`), to be opened in a
   * later round; that round gets the keys of the earlier ones (`listKeys`), so that a list
   * opened once keeps the key that opened it, whatever the later rounds bring.
   */
  async function unsealForImport(
    data: BackupData,
    codes: string[],
    listKeys: Record<string, string> = {},
  ): Promise<{ data: BackupData; locked: number; listKeys: Record<string, string> }> {
    const opened = await openPrivateLists(data, codes, listKeys);
    const keys: Record<string, string> = {};
    for (const [listId, key] of opened.keys) {
      const raw = await exportRaw(key);
      if (raw) keys[listId] = codeFromBytes(raw);
    }
    return { data: openedForChoosing(data, opened), locked: opened.locked, listKeys: keys };
  }

  /**
   * Lets saved windows take over open windows with the same tabs (see
   * `TreeSync.adoptOpenWindows`), then brings the linked ones in line with the browser. Only
   * those, not all windows as at a start (`reconcile`): that compares by address, and a tab
   * anywhere whose address has just changed would leave its entry behind, with its note; and it
   * finishes windows that are just closing, without their step to undo.
   * Returns how many were linked and how many were left without a clear match.
   */
  async function linkOpenWindows(
    candidateIds: string[],
    preferred: ReadonlySet<string> = new Set(),
  ): Promise<{ linked: number; unclear: number }> {
    // Asked for by the user: one page that was open is enough here (see `MatchOptions`).
    const result = state.sync.adoptOpenWindows(candidateIds, preferred, { lastOpenRule: 'half' });
    const { linked, unclear } = result;
    // Reported by the caller; not a step of its own.
    const adopted = state.sync.takeAdopted();
    log('link-open-windows', {
      candidates: candidateIds.length,
      linked,
      unclear,
      links: bg.windowLinks(),
    });
    for (const id of adopted) {
      const window = state.sync.tree.get(id);
      if (window?.type !== 'window' || window.chromeWindowId === null) continue;
      await syncWindowById(window.chromeWindowId);
    }
    return result;
  }

  return {
    openFromRemote,
    remoteTabsToOpen,
    copyFromRemote,
    addFromBackup,
    openPrivateLists,
    unsealForImport,
    linkOpenWindows,
  };
}
