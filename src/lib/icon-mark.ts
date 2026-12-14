/**
 * The icon with this profile's letter, without the drawing: its sizes and mark, and the
 * finished toolbar icon as the pages store it for the background. The background only sets
 * what a page drew (`profile-icon.ts`): text drawn on an `OffscreenCanvas` in the service
 * worker could hang at a browser start (`measureText` never returned), and the whole start
 * with it. So nothing here touches a canvas.
 */
import type { ShownProfile } from './profile';

/** The sizes of the toolbar icon (1x and 2x screens); the page icon uses the larger one. */
export const ICON_SIZES = [16, 32] as const;
export type IconSize = (typeof ICON_SIZES)[number];
export const PAGE_ICON_SIZE: IconSize = 32;

/** The address of Tab-Bat's own icon of a size, as the manifest and the pages have it. */
export const iconPath = (size: IconSize): `/icon/${IconSize}.png` => `/icon/${size}.png`;

/** What goes into the corner: the letter and the icon colors of the profile. */
export interface IconMark {
  letter: string;
  fill: string;
  on: string;
}

export const markOf = (profile: ShownProfile): IconMark => ({
  letter: profile.letter,
  fill: profile.color.icon.fill,
  on: profile.color.icon.on,
});

/**
 * The drawing's version: a stored icon of another version is drawn again. Raised with every
 * change to how the mark is drawn (`profile-icon.test.ts` holds a fingerprint of it).
 */
export const ICON_DRAWING_VERSION = 1;

/** The toolbar icon with the mark, drawn by a page: the pixels (RGBA, base64) of each size. */
export interface StoredIcon {
  version: number;
  mark: IconMark;
  pixels: Record<IconSize, string>;
}

/**
 * The finished toolbar icon, for the background to set. Only the letter and colors of a
 * setting of this device: like it, not synced, not in settings files or backups, and left by
 * a reset of the settings.
 */
export const storedIconItem = storage.defineItem<unknown>('local:profileIcon', {
  fallback: null,
});

export const sameMark = (a: IconMark, b: IconMark): boolean =>
  a.letter === b.letter && a.fill === b.fill && a.on === b.on;

/** Pixels as text for the storage, and back. */
export function encodePixels(bytes: Uint8Array | Uint8ClampedArray): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

export function decodePixels(text: string): Uint8ClampedArray<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The icon to store for a mark, from the pixels drawn at each size. */
export function iconToStore(
  mark: IconMark,
  drawn: Record<IconSize, Uint8Array | Uint8ClampedArray>,
): StoredIcon {
  return {
    version: ICON_DRAWING_VERSION,
    mark: { ...mark },
    pixels: { 16: encodePixels(drawn[16]), 32: encodePixels(drawn[32]) },
  };
}

const isText = (value: unknown): value is string => typeof value === 'string';

/**
 * The stored icon if it was drawn for this mark by this version, with whole pixels at each
 * size; anything else (none, another mark or version, damaged) gives undefined.
 */
export function storedIconFor(stored: unknown, mark: IconMark): StoredIcon | undefined {
  if (typeof stored !== 'object' || stored === null) return undefined;
  const { version, mark: storedMark, pixels } = stored as Record<string, unknown>;
  if (version !== ICON_DRAWING_VERSION) return undefined;
  if (typeof storedMark !== 'object' || storedMark === null) return undefined;
  const { letter, fill, on } = storedMark as Record<string, unknown>;
  if (!isText(letter) || !isText(fill) || !isText(on)) return undefined;
  if (!sameMark({ letter, fill, on }, mark)) return undefined;
  if (typeof pixels !== 'object' || pixels === null) return undefined;
  const bySize = pixels as Record<string, unknown>;
  const kept: Partial<Record<IconSize, string>> = {};
  for (const size of ICON_SIZES) {
    const text = Object.hasOwn(bySize, size) ? bySize[size] : undefined;
    if (!isText(text)) return undefined;
    try {
      if (atob(text).length !== size * size * 4) return undefined;
    } catch {
      // ignore: not base64: damaged, drawn again by the next page.
      return undefined;
    }
    kept[size] = text;
  }
  return { version, mark: { letter, fill, on }, pixels: kept as Record<IconSize, string> };
}

/**
 * The toolbar icon for the profile as shown: the stored one drawn for its mark, or the plain
 * icon (undefined) when the profile is not shown or no fitting icon is stored yet.
 */
export function toolbarIconFor(
  profile: ShownProfile | undefined,
  stored: unknown,
): StoredIcon | undefined {
  return profile ? storedIconFor(stored, markOf(profile)) : undefined;
}
