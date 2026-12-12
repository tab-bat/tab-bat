/**
 * Keeps the toolbar icon in step with this profile's name and color (`src/lib/profile.ts`):
 * shown, the icon carries the name's first letter in the color in a corner
 * (`profile-icon.ts`); otherwise the manifest's icon. The badge stays as it is, it is
 * separate from the icon. Written only when the look changes, one write after another;
 * nothing is written while the profile was never shown, so that with the setting off
 * nothing changes. The icon lives in the browser's memory only.
 */
import { errorForLog } from '../diagnostics';
import { profileOf, sameLook, shownProfile, type ShownProfile } from '../profile';
import { profileSetting } from '../settings';

export interface ToolbarIconDeps {
  /** Draws the marked icon and sets it; may fail. */
  setMarked(profile: ShownProfile): Promise<void>;
  /** Sets the manifest's icon again; may fail. */
  setPlain(): Promise<void>;
  log(kind: string, data?: Record<string, unknown>): void;
}

export interface ToolbarIcon {
  /** The profile as shown now (undefined: none); resolves once the icon is written. */
  changed(profile: ShownProfile | undefined): Promise<void>;
}

/** What the browser shows: the plain icon at the start, `unknown` after a failed write. */
type Shown = { profile: ShownProfile | undefined } | 'unknown';

export function createToolbarIcon(deps: ToolbarIconDeps): ToolbarIcon {
  let shown: Shown = { profile: undefined };
  let writes: Promise<void> = Promise.resolve();
  return {
    changed(profile) {
      if (shown !== 'unknown' && sameLook(shown.profile, profile)) return writes;
      shown = { profile };
      writes = writes.then(async () => {
        try {
          await (profile ? deps.setMarked(profile) : deps.setPlain());
        } catch (error) {
          // Written again with the next change; the window's title and strip say the rest.
          shown = 'unknown';
          deps.log('toolbar-icon-error', { message: errorForLog(error) });
        }
      });
      return writes;
    },
  };
}

/** Feeds the icon from the stored setting, now and on every change. */
export function followProfileIcon(icon: ToolbarIcon): void {
  const feed = (stored: unknown) => void icon.changed(shownProfile(profileOf(stored)));
  // ignore: not readable: the icon stays as it is until the next change of the setting.
  void profileSetting.getValue().then(feed, () => undefined);
  profileSetting.watch(feed);
}
