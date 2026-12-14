/**
 * This profile's name and color in the Tab-Bat page (the Tab-Bat window and the side
 * panel): followed from the setting, and put into the page's title and icon. The strip at
 * the top is `ProfileStrip.svelte`, which follows the same setting. The pages (the Tab-Bat
 * page and the settings) also draw the toolbar icon for the background.
 */
import {
  iconToStore,
  markOf,
  storedIconFor,
  type IconMark,
  type IconSize,
  type StoredIcon,
} from './icon-mark';
import { profileOf, sameLook, shownProfile, type ShownProfile } from './profile';
import { profileSetting } from './settings';

/**
 * Calls `changed` with the profile as shown, once it is read and on every change of its
 * look; gives back what stops it. Not readable: nothing is called, the page stays plain.
 */
export function followProfile(changed: (profile: ShownProfile | undefined) => void): () => void {
  let last: { profile: ShownProfile | undefined } | undefined;
  let stopped = false;
  const feed = (stored: unknown) => {
    const profile = shownProfile(profileOf(stored));
    if (stopped || (last && sameLook(last.profile, profile))) return;
    last = { profile };
    changed(profile);
  };
  let changedMeanwhile = false;
  const unwatch = profileSetting.watch((stored) => {
    changedMeanwhile = true;
    feed(stored);
  });
  // A first read that ends after a change was seen may hold the older value: dropped.
  void profileSetting.getValue().then(
    (stored) => {
      if (!changedMeanwhile) feed(stored);
    },
    // ignore: not readable: the page stays as it is until the next change of the setting.
    () => undefined,
  );
  return () => {
    stopped = true;
    unwatch();
  };
}

export interface PageProfileDeps {
  setTitle(title: string): void;
  /** Sets the address of the page's icon. */
  setIcon(href: string): void;
  /** The page's icon with the profile's mark, as an address; may fail. */
  drawIcon(profile: ShownProfile): Promise<string>;
  /** The page's title and icon without a profile. */
  title(profile: ShownProfile | undefined): string;
  plainIcon: string;
}

/**
 * Follows the profile into the page's title and icon. An icon drawn for an older look that
 * arrives late is dropped; one that cannot be drawn leaves the plain icon, the title still
 * names the profile.
 */
export function followPageProfile(deps: PageProfileDeps): () => void {
  let drawing = 0;
  return followProfile((profile) => {
    deps.setTitle(deps.title(profile));
    const mine = ++drawing;
    if (!profile) {
      deps.setIcon(deps.plainIcon);
      return;
    }
    void deps.drawIcon(profile).then(
      (href) => {
        if (mine === drawing) deps.setIcon(href);
      },
      () => {
        if (mine === drawing) deps.setIcon(deps.plainIcon);
      },
    );
  });
}

export interface ToolbarIconDrawingDeps {
  /** The stored toolbar icon (`storedIconItem`); may fail. */
  read(): Promise<unknown>;
  /** The pixels of the icon with the mark at each size; may fail. */
  draw(mark: IconMark): Promise<Record<IconSize, Uint8ClampedArray>>;
  /** Stores the icon for the background; may fail. */
  write(icon: StoredIcon): Promise<void>;
}

/**
 * Draws the toolbar icon for the profile as shown and stores it, for the background to set
 * (it draws nothing itself: `icon-mark.ts`); not again while a fitting one is stored. A
 * drawing for an older look is not stored. One that cannot be drawn or stored leaves the
 * plain icon until the next page or change draws it; the title still names the profile.
 */
export function followToolbarIconDrawing(deps: ToolbarIconDrawingDeps): () => void {
  let drawing = 0;
  return followProfile((profile) => {
    const mine = ++drawing;
    if (!profile) return;
    const mark = markOf(profile);
    const draw = async () => {
      if (storedIconFor(await deps.read(), mark)) return;
      const drawn = await deps.draw(mark);
      if (mine === drawing) await deps.write(iconToStore(mark, drawn));
    };
    // ignore: the toolbar icon stays plain until the next page or change draws it.
    void draw().catch(() => undefined);
  });
}
