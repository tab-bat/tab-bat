/**
 * Tab-Bat's icon with this profile's letter in its color in the top left corner: for the
 * toolbar icon (drawn here, stored for the background: `icon-mark.ts`) and the Tab-Bat page's
 * own icon. The corner stays clear of the badge, which browsers draw at the bottom.
 *
 * No text is measured or drawn on a canvas: `measureText` hung at a browser start (in the
 * service worker; a page could freeze the same way). The mark with its letter is an SVG image
 * that the browser loads and decodes on its own (`decode`, `createImageBitmap`, both waited
 * for, with a time limit); the canvas only copies images. Pages only, never the worker.
 */
import { iconPath, type IconMark, type IconSize } from './icon-mark';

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

/** The characters no wider or deeper than most Latin capitals: digits and letters, not "Q" … */
const PLAIN_LETTER = /^[0-9A-PR-Z\u00c0-\u024f\u0370-\u042f]$/u;
/** … but not two letters in one (Ǆ, ǈ, ǋ, ǲ), nor those with a tail, here and as an accent below. */
const WITH_TAIL = /[\u0323-\u0328\u01c4-\u01cc\u01f1-\u01f3\u040f\u0414\u0426\u0429]/u;

/**
 * Whether a letter is likely wider or deeper than most Latin capitals (an emoji, a CJK or
 * Arabic character, "Щ", "Q", "@"): drawn smaller then, so that it stays inside the ring. Judged by its code
 * point, as nothing is measured.
 */
const largeLetter = (letter: string): boolean =>
  !PLAIN_LETTER.test(letter) || WITH_TAIL.test(letter.normalize('NFD'));

const xmlText = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.codePointAt(0)};`);

/**
 * The mark at an icon size as an SVG of the icon's size: the white ring, the colored square
 * and the letter, centered by the browser (`text-anchor`, `dominant-baseline`) and cut at the
 * square's edges, whatever the system's font makes of it.
 */
export function markSvg(iconSize: number, mark: IconMark): string {
  const { size, ring, font } = markShape(iconSize);
  const radius = Math.round(size / 4);
  const inner = size - 2 * ring;
  const px = largeLetter(mark.letter) ? Math.floor(inner * 0.8) : font;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}" viewBox="0 0 ${iconSize} ${iconSize}">`,
    `<rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" fill="${xmlText(MARK_RING)}"/>`,
    `<rect x="${ring}" y="${ring}" width="${inner}" height="${inner}" rx="${Math.max(0, radius - ring)}" fill="${xmlText(mark.fill)}"/>`,
    `<clipPath id="square"><rect x="${ring}" y="${ring}" width="${inner}" height="${inner}"/></clipPath>`,
    `<text clip-path="url(#square)" x="${size / 2}" y="${size / 2}" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" font-weight="bold" font-size="${px}" fill="${xmlText(mark.on)}">${xmlText(mark.letter)}</text>`,
    '</svg>',
  ].join('');
}

/** The calls of a canvas's 2D context the drawing uses: it copies images, nothing else. */
export interface IconContext<Image> {
  clearRect(x: number, y: number, width: number, height: number): void;
  drawImage(image: Image, x: number, y: number, width: number, height: number): void;
}

/** Draws the icon of a size with the mark (an image of the same size) over it. */
export function drawMarkedIcon<Image>(
  context: IconContext<Image>,
  base: Image,
  mark: Image,
  iconSize: number,
): void {
  context.clearRect(0, 0, iconSize, iconSize);
  context.drawImage(base, 0, 0, iconSize, iconSize);
  context.drawImage(mark, 0, 0, iconSize, iconSize);
}

/** A canvas of one size: its context, and what it holds when drawn (image data, an address). */
export interface IconCanvas<Image, Out> {
  context: IconContext<Image>;
  result(): Out | Promise<Out>;
}

export interface MarkedIconDeps<Image, Out> {
  /** Tab-Bat's own icon of a size, loaded. */
  base(size: IconSize): Promise<Image>;
  /** The mark of a size (`markSvg`), loaded as an image by the browser. */
  mark(svg: string, size: IconSize): Promise<Image>;
  canvas(size: IconSize): IconCanvas<Image, Out>;
}

/** How long drawing may take; then it counts as failed and the plain icon stays. */
export const ICON_DRAW_MS = 5000;

/** The icon with the mark at each size, by size. Fails as its first failing step does. */
export async function markedIcons<Image, Out, Size extends IconSize>(
  sizes: readonly Size[],
  mark: IconMark,
  deps: MarkedIconDeps<Image, Out>,
  limitMs = ICON_DRAW_MS,
): Promise<Record<Size, Out>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('icon-too-slow')), limitMs);
  });
  const drawing = Promise.all(
    sizes.map(async (size) => {
      const [base, marked] = await Promise.all([
        deps.base(size),
        deps.mark(markSvg(size, mark), size),
      ]);
      const canvas = deps.canvas(size);
      drawMarkedIcon(canvas.context, base, marked, size);
      return [size, await canvas.result()] as const;
    }),
  );
  try {
    return Object.fromEntries(await Promise.race([drawing, late])) as Record<Size, Out>;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Drawing on an `OffscreenCanvas` in a page, with Tab-Bat's icon loaded from the extension
 * (`url`, `runtime.getURL`) and the mark as an SVG image; `result` takes what was drawn.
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
    mark: async (svg, size) => {
      const image = new Image(size, size);
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      return createImageBitmap(image, { resizeWidth: size, resizeHeight: size });
    },
    canvas: (size) => {
      const canvas = new OffscreenCanvas(size, size);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no-canvas');
      return { context, result: () => result(canvas, context) };
    },
  };
}

/** What the toolbar icon takes: the pixels (RGBA) of the whole canvas. */
export const pixelsOf = (
  canvas: OffscreenCanvas,
  context: OffscreenCanvasRenderingContext2D,
): Promise<Uint8ClampedArray> =>
  Promise.resolve(context.getImageData(0, 0, canvas.width, canvas.height).data);

/** What a page's icon link takes: the drawing as a PNG in a `data:` address. */
export async function dataUrlOf(canvas: OffscreenCanvas): Promise<string> {
  const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return `data:image/png;base64,${btoa(text)}`;
}
