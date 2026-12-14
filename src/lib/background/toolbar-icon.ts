/**
 * Keeps the toolbar icon in step with this profile's name and color (`src/lib/profile.ts`):
 * shown, the icon carries the name's first letter in the color in a corner; otherwise the
 * manifest's icon. The background draws nothing: a page draws the icon and stores it
 * (`icon-mark.ts`), and until one fitting the profile is stored the icon stays plain. The
 * badge stays as it is, it is separate from the icon. Written only when the look changes,
 * one write after another, never waited for by the start.
 *
 * The icon set lasts for the browser session, longer than a background (Chrome's service
 * worker stops after a while). So whether the letter may be on the icon is kept in the
 * session's storage (`marked`): set before the marked icon is written, cleared after the plain
 * one is. A background that starts while it is set writes the plain icon when the profile is
 * not shown; with the profile never shown nothing is written, so that nothing changes.
 */
import { errorForLog } from '../diagnostics';
import { sameMark, storedIconItem, toolbarIconFor, type StoredIcon } from '../icon-mark';
import { profileOf, shownProfile } from '../profile';
import { profileSetting } from '../settings';

/** Whether the icon may carry the letter, for this browser session (a flag, no name). */
export const iconMarkedItem = storage.defineItem<boolean>('session:profileIconMarked', {
  fallback: false,
});

export interface ToolbarIconDeps {
  /** Sets the icon a page drew; may fail. */
  setMarked(icon: StoredIcon): Promise<void>;
  /** Sets the manifest's icon again; may fail. */
  setPlain(): Promise<void>;
  /** The session's flag that the icon may carry the letter; each may fail. */
  marked: { read(): Promise<boolean>; write(on: boolean): Promise<void> };
  log(kind: string, data?: Record<string, unknown>): void;
}

export interface ToolbarIcon {
  /** The icon to show now (undefined: the plain one); resolves once it is written. */
  changed(icon: StoredIcon | undefined): Promise<void>;
}

/**
 * What the browser shows: `unknown` when the letter may be on it (a background before this one
 * set it, or a write failed); undefined until the session's flag is read.
 */
type Shown = { icon: StoredIcon | undefined } | 'unknown';

const sameIcon = (a: StoredIcon | undefined, b: StoredIcon | undefined) =>
  a === undefined || b === undefined ? a === b : sameMark(a.mark, b.mark);

export function createToolbarIcon(deps: ToolbarIconDeps): ToolbarIcon {
  let shown: Shown | undefined;
  let writes: Promise<void> = Promise.resolve();

  async function write(icon: StoredIcon | undefined): Promise<void> {
    if (shown === undefined) {
      try {
        shown = (await deps.marked.read()) ? 'unknown' : { icon: undefined };
      } catch {
        // ignore: not known whether the letter is on the icon: written as it should be.
        shown = 'unknown';
      }
    }
    if (shown !== 'unknown' && sameIcon(shown.icon, icon)) return;
    shown = { icon };
    try {
      if (icon) {
        await deps.marked.write(true);
        await deps.setMarked(icon);
      } else {
        await deps.setPlain();
        await deps.marked.write(false);
      }
    } catch (error) {
      // Written again with the next change; the window's title and strip say the rest.
      shown = 'unknown';
      deps.log('toolbar-icon-error', { message: errorForLog(error) });
    }
  }

  return {
    changed(icon) {
      writes = writes.then(() => write(icon));
      return writes;
    },
  };
}

/**
 * Feeds the icon from the stored setting and the icon the pages stored, now and on every
 * change of either. Each change reads both again; a read that ends after a later one began
 * is dropped, as it may hold older values. Called after the start's work, never waited for.
 */
export function followToolbarIcon(
  icon: ToolbarIcon,
  log: (kind: string, data?: Record<string, unknown>) => void,
): void {
  let reads = 0;
  const refresh = () => {
    const mine = ++reads;
    void Promise.all([profileSetting.getValue(), storedIconItem.getValue()]).then(
      ([stored, drawn]) => {
        if (mine === reads)
          void icon.changed(toolbarIconFor(shownProfile(profileOf(stored)), drawn));
      },
      // Not readable: the icon stays as it is until the next change.
      (error: unknown) => log('toolbar-icon-error', { message: errorForLog(error) }),
    );
  };
  profileSetting.watch(refresh);
  storedIconItem.watch(refresh);
  refresh();
}
