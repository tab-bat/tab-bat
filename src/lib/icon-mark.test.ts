import { describe, expect, it } from 'vitest';
import {
  decodePixels,
  encodePixels,
  ICON_DRAWING_VERSION,
  iconToStore,
  markOf,
  storedIconFor,
  storedIconItem,
  toolbarIconFor,
} from './icon-mark';
import { isPortableKey } from './portable-settings';
import { isResettableKey } from './settings';
import { shownProfile, type ShownProfile } from './profile';

const work = shownProfile({ show: true, name: 'Work', color: 'red' }) as ShownProfile;
const home = shownProfile({ show: true, name: 'Home', color: 'green' }) as ShownProfile;
const pixels = (size: number, fill = 7) => new Uint8ClampedArray(size * size * 4).fill(fill);
const drawn = iconToStore(markOf(work), { 16: pixels(16), 32: pixels(32, 9) });

describe('the stored toolbar icon', () => {
  it('keeps the pixels of each size as text, and gives them back as they were', () => {
    expect(drawn.version).toBe(ICON_DRAWING_VERSION);
    expect(drawn.mark).toEqual(markOf(work));
    expect(decodePixels(drawn.pixels[16])).toEqual(pixels(16));
    expect(decodePixels(drawn.pixels[32])).toEqual(pixels(32, 9));
    expect(encodePixels(new Uint8Array([0, 255, 128]))).toBe(btoa('\u0000\u00ff\u0080'));
  });

  it('is taken only for the same mark and drawing version', () => {
    expect(storedIconFor(drawn, markOf(work))).toEqual(drawn);
    expect(storedIconFor(drawn, markOf(home))).toBeUndefined();
    expect(storedIconFor({ ...drawn, version: ICON_DRAWING_VERSION + 1 }, markOf(work))).toBe(
      undefined,
    );
    // Through a JSON round trip, as the storage keeps it.
    expect(storedIconFor(JSON.parse(JSON.stringify(drawn)), markOf(work))).toEqual(drawn);
  });

  it('anything damaged counts as none, never a crash', () => {
    const mark = markOf(work);
    for (const stored of [
      null,
      undefined,
      'icon',
      42,
      [],
      { ...drawn, mark: null },
      { ...drawn, mark: { ...drawn.mark, letter: 7 } },
      { ...drawn, pixels: null },
      { ...drawn, pixels: { 16: drawn.pixels[16] } },
      { ...drawn, pixels: { ...drawn.pixels, 32: 5 } },
      { ...drawn, pixels: { ...drawn.pixels, 32: drawn.pixels[16] } },
      { ...drawn, pixels: { ...drawn.pixels, 16: '%%% not base64' } },
      { ...drawn, pixels: Object.create({ 16: drawn.pixels[16], 32: drawn.pixels[32] }) },
    ]) {
      expect(storedIconFor(stored, mark), JSON.stringify(stored)).toBeUndefined();
    }
  });

  it('the toolbar icon: the stored one for the profile shown, else plain', () => {
    expect(toolbarIconFor(work, drawn)).toEqual(drawn);
    expect(toolbarIconFor(undefined, drawn)).toBeUndefined();
    expect(toolbarIconFor(home, drawn)).toBeUndefined();
    expect(toolbarIconFor(work, null)).toBeUndefined();
  });

  it('stays on this device like the profile: local, not synced, not reset', () => {
    expect(storedIconItem.key).toBe('local:profileIcon');
    expect(isPortableKey('profileIcon')).toBe(false);
    expect(isResettableKey('profileIcon')).toBe(false);
  });
});
