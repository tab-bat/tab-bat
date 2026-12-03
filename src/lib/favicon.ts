import { hasFaviconStore } from './platform';
import { browser } from 'wxt/browser';
import { isWebUrl } from './tree/openable';

/**
 * The icon of a page from the browser's own favicon store, without asking the page. Chrome
 * offers it to extensions with the `favicon` permission; for pages it does not know, it
 * returns a generic globe. Undefined in browsers without such a store.
 */
export function storedFavicon(pageUrl: string, size = 32): string | undefined {
  if (!hasFaviconStore || !isWebUrl(pageUrl, { file: true })) return undefined;
  const url = new URL(browser.runtime.getURL('/_favicon/' as '/'));
  url.searchParams.set('pageUrl', pageUrl);
  url.searchParams.set('size', String(size));
  return url.href;
}

/**
 * Whether a page's own icon address can be loaded here. Icons inside other extensions
 * (Tabs Outliner, a new-tab extension) and browser pages are off limits: trying only puts
 * an error into the console.
 */
export function canLoadFavicon(url: string | undefined, ownOrigin = selfOrigin()): url is string {
  if (!url) return false;
  // An icon inside the address itself first: such an address can be long.
  if (/^(data|blob):/.test(url) || isWebUrl(url)) return true;
  return ownOrigin !== undefined && url.startsWith(`${ownOrigin}/`);
}

/**
 * Whether a tab's own icon address may be loaded: with `offline` (a tab of a private window,
 * a saved tab of a private list, see `iconFromSite`) only one that needs no network, so that
 * nothing of it lands in the normal browser's cache or reaches its site.
 */
export function loadableFavicon(url: string | undefined, offline = false): url is string {
  if (offline) return url !== undefined && /^(data|blob):/.test(url);
  return canLoadFavicon(url);
}

/**
 * Whether a tab's icon may be loaded from its site, by the list it is in: never in a list
 * whose windows are private windows; in any other private list (`keptPrivate`) only while
 * the tab is open, as the browser has loaded the page then anyway. A saved tab of a private
 * list would otherwise tell its site, by the network address, when the list is shown. Where
 * not, only the browser's icon store or an icon that needs no network (`loadableFavicon`).
 */
export function iconFromSite(
  list: { opensPrivately: boolean; keptPrivate: boolean },
  open: boolean,
): boolean {
  if (list.opensPrivately) return false;
  return !list.keptPrivate || open;
}

function selfOrigin(): string | undefined {
  try {
    return new URL(browser.runtime.getURL('/')).origin;
  } catch {
    // ignore: no extension address (tests): no own pages to tell apart.
    return undefined;
  }
}

/** One small canvas for reading icons, made when first needed. */
let canvas: HTMLCanvasElement | undefined;

/** The RGBA pixels of a loaded image, or undefined if it cannot be read (another origin). */
function imageData(image: HTMLImageElement): Uint8ClampedArray | undefined {
  const { naturalWidth: width, naturalHeight: height } = image;
  if (width === 0 || height === 0) return undefined;
  canvas ??= document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return undefined;
  context.clearRect(0, 0, width, height);
  context.drawImage(image, 0, 0);
  try {
    return context.getImageData(0, 0, width, height).data;
  } catch {
    // ignore: a picture that may not be read: no colour is taken from it.
    return undefined;
  }
}

/** The pixels of an image as a string, for comparing two icons. */
function pixels(image: HTMLImageElement): string | undefined {
  const data = imageData(image);
  if (!data) return undefined;
  return `${image.naturalWidth}x${image.naturalHeight}:${String.fromCharCode(...new Uint8Array(data.buffer))}`;
}

/**
 * Whether an icon is all light or all dark: sites like GitHub hand out a white icon
 * when the system is dark, which vanishes on a light list, and the other way round. Icons
 * with a background of their own (mostly opaque) are fine on any list.
 */
export type IconTone = 'light' | 'dark';

export function iconTone(rgba: ArrayLike<number>): IconTone | undefined {
  let count = 0;
  let opaque = 0;
  let luminance = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    count++;
    const alpha = rgba[i + 3]! / 255;
    if (alpha < 0.5) continue;
    opaque++;
    const [r, g, b] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!].map((value) => {
      const v = value / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    luminance += 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  }
  if (opaque === 0 || opaque / count > 0.85) return undefined;
  const mean = luminance / opaque;
  if (mean > 0.6) return 'light';
  if (mean < 0.03) return 'dark';
  return undefined;
}

/** Tones already found, by icon address: each icon is looked at once per page. */
const tones = new Map<string, Promise<IconTone | undefined>>();

/**
 * The tone of a loaded icon, if it is all light or all dark. An icon from another site
 * cannot be read as shown; a second copy is asked for with CORS, just to look at it. Sites
 * that do not allow that keep their icon as it is.
 */
export function faviconTone(image: HTMLImageElement): Promise<IconTone | undefined> {
  const src = image.currentSrc || image.src;
  let tone = tones.get(src);
  if (!tone) {
    tone = readTone(image, src);
    tones.set(src, tone);
  }
  return tone;
}

async function readTone(image: HTMLImageElement, src: string): Promise<IconTone | undefined> {
  const data = imageData(image);
  if (data) return iconTone(data);
  if (!isWebUrl(src)) return undefined;
  const probe = new Image();
  probe.crossOrigin = 'anonymous';
  const loaded = await new Promise<boolean>((resolve) => {
    probe.onload = () => resolve(true);
    probe.onerror = () => resolve(false);
    probe.src = src;
  });
  const probed = loaded ? imageData(probe) : undefined;
  return probed ? iconTone(probed) : undefined;
}

/** The browser's generic globe, by size, from a page it cannot know. */
const genericIcons = new Map<number, Promise<string | undefined>>();

function genericIcon(size: number): Promise<string | undefined> {
  let icon = genericIcons.get(size);
  if (!icon) {
    const src = storedFavicon('https://tab-bat.invalid/', size);
    icon = new Promise((resolve) => {
      if (!src) return resolve(undefined);
      const image = new Image();
      image.onload = () => resolve(pixels(image));
      image.onerror = () => resolve(undefined);
      image.src = src;
    });
    genericIcons.set(size, icon);
  }
  return icon;
}

/**
 * Whether a loaded icon from the browser's store is only its generic globe, that is, the
 * browser does not know the page's real icon.
 */
export async function isGenericFavicon(image: HTMLImageElement, size = 32): Promise<boolean> {
  const own = pixels(image);
  return own !== undefined && own === (await genericIcon(size));
}
