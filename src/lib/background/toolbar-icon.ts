/**
 * Keeps the toolbar icon in step with this profile's name and color (`src/lib/profile.ts`):
 * shown, the icon carries the name's first letter in the color in a corner
 * (`profile-icon.ts`); otherwise the manifest's icon. The badge stays as it is, it is
 * separate from the icon. Written only when the look changes, one write after another.
 *
 * The icon set lasts for the browser session, longer than a background (Chrome's service
 * worker stops after a while). So whether the letter may be on the icon is kept in the
 * session's storage (`marked`): set before the marked icon is written, cleared after the plain
 * one is. A background that starts while it is set writes the plain icon when the profile is
 * not shown; with the profile never shown nothing is written, so that nothing changes.
 */
import { errorForLog } from '../diagnostics';
import { profileOf, sameLook, shownProfile, type ShownProfile } from '../profile';
import { profileSetting } from '../settings';

/** Whether the icon may carry the letter, for this browser session (a flag, no name). */
export const iconMarkedItem = storage.defineItem<boolean>('session:profileIconMarked', {
  fallback: false,
});

export interface ToolbarIconDeps {
  /** Draws the marked icon and sets it; may fail. */
  setMarked(profile: ShownProfile): Promise<void>;
  /** Sets the manifest's icon again; may fail. */
  setPlain(): Promise<void>;
  /** The session's flag that the icon may carry the letter; each may fail. */
  marked: { read(): Promise<boolean>; write(on: boolean): Promise<void> };
  log(kind: string, data?: Record<string, unknown>): void;
}

export interface ToolbarIcon {
  /** The profile as shown now (undefined: none); resolves once the icon is written. */
  changed(profile: ShownProfile | undefined): Promise<void>;
}

/**
 * What the browser shows: `unknown` when the letter may be on it (a background before this one
 * set it, or a write failed); undefined until the session's flag is read.
 */
type Shown = { profile: ShownProfile | undefined } | 'unknown';

export function createToolbarIcon(deps: ToolbarIconDeps): ToolbarIcon {
  let shown: Shown | undefined;
  let writes: Promise<void> = Promise.resolve();

  async function write(profile: ShownProfile | undefined): Promise<void> {
    if (shown === undefined) {
      try {
        shown = (await deps.marked.read()) ? 'unknown' : { profile: undefined };
      } catch {
        // ignore: not known whether the letter is on the icon: written as it should be.
        shown = 'unknown';
      }
    }
    if (shown !== 'unknown' && sameLook(shown.profile, profile)) return;
    shown = { profile };
    try {
      if (profile) {
        await deps.marked.write(true);
        await deps.setMarked(profile);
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
    changed(profile) {
      writes = writes.then(() => write(profile));
      return writes;
    },
  };
}

/**
 * Feeds the icon from the stored setting, now and on every change. A first read that ends
 * after a change was already seen is dropped: it may hold the older value.
 */
export function followProfileIcon(icon: ToolbarIcon): void {
  let changed = false;
  const feed = (stored: unknown) => void icon.changed(shownProfile(profileOf(stored)));
  profileSetting.watch((stored) => {
    changed = true;
    feed(stored);
  });
  void profileSetting.getValue().then(
    (stored) => {
      if (!changed) feed(stored);
    },
    // ignore: not readable: the icon stays as it is until the next change of the setting.
    () => undefined,
  );
}
