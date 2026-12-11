/**
 * Where a new tab opens that belongs in a normal window: the settings at a section, a tab of
 * another device's list. Never a private window, and never nowhere.
 */
import { browser, type Browser } from 'wxt/browser';

/**
 * `tab`: in this window. `browser`: where the browser puts a tab without a window (its last
 * used normal window). `window`: in a new normal window.
 */
export type NormalWindowChoice =
  { kind: 'tab'; windowId: number } | { kind: 'browser' } | { kind: 'window' };

type TabSeen = Pick<Browser.tabs.Tab, 'active'> & { lastAccessed?: number };
export type WindowSeen = Pick<Browser.windows.Window, 'id' | 'type' | 'incognito'> & {
  focused?: boolean;
  tabs?: TabSeen[];
};

/** When a window was last used: its active tab's `lastAccessed`. */
const lastUsed = (window: WindowSeen) => window.tabs?.find((tab) => tab.active)?.lastAccessed;

/**
 * The window for a new tab: the last used normal window that is not private; with none, a
 * new window.
 *
 * The last used window is `lastFocused` when it is such a window (Chrome; Firefox with the
 * sidebar). From the Tab-Bat window, Firefox's `getLastFocused` gives that window itself
 * (it ignores `windowTypes`), `getAll` lists the oldest window first, and every window's
 * active tab counts as used just now. Firefox's own choice for a tab without a window is
 * right then (its last used normal window), and Chrome's too, as long as no private window
 * is open that either might choose. With one open, the window is named: the one whose active
 * tab was used last (Chrome), else the focused one, else the newest. Firefox opens no tab
 * without a normal window: `browser` falls back to a new window (`openInNormalWindow`).
 */
export function normalWindowChoice(
  lastFocused: WindowSeen | undefined,
  windows: WindowSeen[],
): NormalWindowChoice {
  const usable = (w: WindowSeen | undefined): w is WindowSeen & { id: number } =>
    w?.id !== undefined && w.type === 'normal' && !w.incognito;
  if (usable(lastFocused)) return { kind: 'tab', windowId: lastFocused.id };
  const candidates = windows.filter(usable);
  if (!candidates.length) return { kind: 'window' };
  const privateOpen = windows.some((w) => w.type === 'normal' && w.incognito);
  if (!privateOpen) return { kind: 'browser' };
  return { kind: 'tab', windowId: latest(candidates).id };
}

/** The window used last; times that do not tell (none, or a tie) leave focus and age. */
function latest<T extends WindowSeen>(windows: T[]): T {
  const times = windows.map(lastUsed);
  const known = times.filter((time): time is number => time !== undefined);
  const best = known.length ? Math.max(...known) : undefined;
  if (best !== undefined && known.filter((time) => time === best).length === 1) {
    return windows[times.indexOf(best)]!;
  }
  return windows.find((w) => w.focused) ?? windows[windows.length - 1]!;
}

/** The window choice for the windows open now (`normalWindowChoice`). Never rejects. */
export async function lookForNormalWindow(): Promise<NormalWindowChoice> {
  // ignore: no normal window (only the Tab-Bat window): another one is looked for.
  const lastFocused = await browser.windows
    .getLastFocused({ windowTypes: ['normal'] })
    .catch(() => undefined);
  // ignore: no windows known: a new window opens.
  const windows = await browser.windows
    .getAll({ windowTypes: ['normal'], populate: true })
    .catch(() => []);
  return normalWindowChoice(lastFocused, windows);
}

/**
 * Opens these addresses as tabs in a normal window that is not private (`normalWindowChoice`)
 * and brings that window to the front. When the browser refuses the first tab (the window
 * closed meanwhile, or none for Firefox), they open in a new window; one it refuses after
 * that is left out. Gives the places (in `urls`) of those that did not open, for the caller
 * to say. Never rejects.
 */
export async function openInNormalWindow(urls: readonly string[]): Promise<number[]> {
  if (urls.length === 0) return [];
  const all = urls.map((_, index) => index);
  const choice = await lookForNormalWindow();
  let windowId = choice.kind === 'tab' ? choice.windowId : undefined;
  let opened = 0;
  const missed: number[] = [];
  if (choice.kind !== 'window') {
    for (const [index, url] of urls.entries()) {
      // ignore: refused: the first opens a new window below, a later one the caller names.
      const tab = await browser.tabs.create({ windowId, url }).catch(() => undefined);
      if (!tab && opened === 0) break;
      if (!tab) {
        missed.push(index);
        continue;
      }
      opened += 1;
      windowId ??= tab.windowId;
    }
  }
  if (opened === 0) {
    // ignore: refused as well: nothing opened, which the caller says.
    const window = await browser.windows
      .create({ url: [...urls], type: 'normal', focused: true, incognito: false })
      .catch(() => undefined);
    return window ? [] : all;
  }
  if (windowId !== undefined) {
    // ignore: the window closed meanwhile: its tabs went with it.
    await browser.windows.update(windowId, { focused: true }).catch(() => undefined);
  }
  return missed;
}
