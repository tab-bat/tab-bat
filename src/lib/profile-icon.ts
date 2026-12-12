/**
 * Tab-Bat's icon with this profile's letter in its color in the top left corner: for the
 * toolbar icon (`action.setIcon` with drawn image data) and the Tab-Bat page's own icon. The
 * corner stays clear of the badge, which browsers draw at the bottom. The drawing goes
 * through the few calls of a canvas it needs, so that it runs on a canvas in a page, an
 * `OffscreenCanvas` in the service worker and a fake in tests.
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
 * A white ring around the mark: it sets the mark off from the blue icon beneath it. On a
 * light toolbar the ring melts into it and the color itself stands out (3:1 at least).
 */
export const MARK_RING = '#ffffff';

/** The mark's square, the ring's width and the letter's height in pixels, at an icon size. */
export function markShape(iconSize: number): { size: number; ring: number; font: number } {
  const size = Math.round(iconSize * 0.625);
  return {
    size,
    ring: Math.max(1, Math.round(iconSize / 16)),
    font: Math.round(size * 0.8),
  };
}

/** The calls of a canvas's 2D context the drawing uses. */
export interface IconContext<Image> {
  clearRect(x: number, y: number, width: number, height: number): void;
  drawImage(image: Image, x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  roundRect(x: number, y: number, width: number, height: number, radius: number): void;
  fill(): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): {
    width: number;
    actualBoundingBoxAscent: number;
    actualBoundingBoxDescent: number;
  };
  fillStyle: unknown;
  font: string;
  textAlign: string;
  textBaseline: string;
}

/** Draws the icon of a size with the mark in its top left corner. */
export function drawMarkedIcon<Image>(
  context: IconContext<Image>,
  base: Image,
  iconSize: number,
  mark: IconMark,
): void {
  const { size, ring, font } = markShape(iconSize);
  const radius = Math.round(size / 4);
  context.clearRect(0, 0, iconSize, iconSize);
  context.drawImage(base, 0, 0, iconSize, iconSize);
  context.fillStyle = MARK_RING;
  context.beginPath();
  context.roundRect(0, 0, size, size, radius);
  context.fill();
  context.fillStyle = mark.fill;
  context.beginPath();
  context.roundRect(ring, ring, size - 2 * ring, size - 2 * ring, Math.max(0, radius - ring));
  context.fill();
  context.fillStyle = mark.on;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const inner = size - 2 * ring;
  const fontOf = (px: number) => `bold ${px}px system-ui, sans-serif`;
  context.font = fontOf(font);
  // A letter taller or wider than the square (an emoji, "İ", "W") is drawn smaller, so that
  // it stays inside the ring, and is centered by what it really covers.
  let box = context.measureText(mark.letter);
  const height = box.actualBoundingBoxAscent + box.actualBoundingBoxDescent;
  const scale = Math.min(1, (inner - 1) / Math.max(height, 1), inner / Math.max(box.width, 1));
  if (scale < 1) {
    context.font = fontOf(Math.max(1, Math.floor(font * scale)));
    box = context.measureText(mark.letter);
  }
  const baseline = Math.round(
    size / 2 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2,
  );
  context.fillText(mark.letter, size / 2, baseline, inner);
}

/** A canvas of one size: its context, and what it holds when drawn (image data, an address). */
export interface IconCanvas<Image, Out> {
  context: IconContext<Image>;
  result(): Out | Promise<Out>;
}

export interface MarkedIconDeps<Image, Out> {
  /** Tab-Bat's own icon of a size, loaded. */
  base(size: IconSize): Promise<Image>;
  canvas(size: IconSize): IconCanvas<Image, Out>;
}

/** The icon with the mark at each size, by size. Fails as its first failing step does. */
export async function markedIcons<Image, Out>(
  sizes: readonly IconSize[],
  mark: IconMark,
  deps: MarkedIconDeps<Image, Out>,
): Promise<Record<number, Out>> {
  const drawn = await Promise.all(
    sizes.map(async (size) => {
      const base = await deps.base(size);
      const canvas = deps.canvas(size);
      drawMarkedIcon(canvas.context, base, size, mark);
      return [size, await canvas.result()] as const;
    }),
  );
  return Object.fromEntries(drawn);
}

/**
 * Drawing on an `OffscreenCanvas` (in the service worker and in pages alike), with Tab-Bat's
 * icon loaded from the extension (`url`, `runtime.getURL`); `result` takes what was drawn.
 */
export function offscreenIcons<Out>(
  url: (path: `/icon/${IconSize}.png`) => string,
  result: (canvas: OffscreenCanvas, context: OffscreenCanvasRenderingContext2D) => Promise<Out>,
): MarkedIconDeps<ImageBitmap, Out> {
  return {
    base: async (size) => {
      const response = await fetch(url(iconPath(size)));
      return createImageBitmap(await response.blob());
    },
    canvas: (size) => {
      const canvas = new OffscreenCanvas(size, size);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no-canvas');
      return { context, result: () => result(canvas, context) };
    },
  };
}

/** What the toolbar icon takes: the image data of the whole canvas. */
export const imageDataOf = (
  canvas: OffscreenCanvas,
  context: OffscreenCanvasRenderingContext2D,
): Promise<ImageData> => Promise.resolve(context.getImageData(0, 0, canvas.width, canvas.height));

/** What a page's icon link takes: the drawing as a PNG in a `data:` address. */
export async function dataUrlOf(canvas: OffscreenCanvas): Promise<string> {
  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(text)}`;
}
