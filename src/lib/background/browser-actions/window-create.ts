/**
 * Opening a new browser window at a place (out of the browser actions, so that the order of
 * the calls and the fallback can be tested with a fake browser).
 */
import type { WindowBounds } from '../../screen';

/** What a new window is created with besides its place (as `windows.create` takes it). */
export interface WindowExtra {
  tabId?: number;
  incognito?: boolean;
  url?: string | string[];
  /** Firefox: the container of the tab it is created with. */
  cookieStoreId?: string;
}

/** The browser calls `createWindowAt` needs. */
export interface WindowIo<W extends { id?: number }> {
  /** Where a window without a place of its own goes (Tab-Bat's screen); undefined: unknown. */
  place(): Promise<(WindowBounds & { maximized: boolean }) | undefined>;
  create(data: WindowExtra & Partial<WindowBounds> & { focused: true }): Promise<W | undefined>;
  maximize(windowId: number): Promise<unknown>;
  /** The browser refused the place. */
  refused(bounds: WindowBounds, error: unknown): void;
}

/**
 * Opens a new window at the given place; without one, on Tab-Bat's screen. Size and position
 * go in the one call that creates it: set apart, with screens scaled differently, they
 * stretched windows across screens. If the browser rejects the place (it can when screens
 * changed and could not be checked), the window opens where the browser likes instead of not
 * at all; with `elsewhere` false the refusal goes to the caller instead (a refused address,
 * not the place). A place on Tab-Bat's screen that was maximized there is maximized
 * afterwards.
 */
export async function createWindowAt<W extends { id?: number }>(
  bounds: WindowBounds | undefined,
  extra: WindowExtra,
  io: WindowIo<W>,
  { elsewhere = true }: { elsewhere?: boolean } = {},
): Promise<W | undefined> {
  let maximized = false;
  if (!bounds) {
    const place = await io.place();
    if (place) {
      ({ maximized, ...bounds } = place);
    }
  }
  let created: W | undefined;
  let refused = !bounds;
  if (bounds) {
    try {
      created = await io.create({ focused: true, ...extra, ...bounds });
    } catch (error) {
      // `elsewhere` false: the caller tries otherwise (a refused address, not the place).
      if (!elsewhere) throw error;
      io.refused(bounds, error);
      refused = true;
    }
  }
  // Only after a refusal: a window the browser made without handing it back (a private one
  // Tab-Bat may not see) is there already, and another would be one too many.
  if (refused) created = await io.create({ focused: true, ...extra });
  if (maximized && created?.id !== undefined) {
    // ignore: the window is gone: nothing to maximize.
    await io.maximize(created.id).catch(() => undefined);
  }
  return created;
}
