import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ICON_DRAWING_VERSION, iconPath, markOf } from './icon-mark';
import { shownProfile } from './profile';
import {
  dataUrlOf,
  drawMarkedIcon,
  MARK_RING,
  markedIcons,
  markShape,
  offscreenIcons,
  pixelsOf,
  type IconContext,
} from './profile-icon';

/** A 2D context that notes each call with the fill style in effect. */
function recording({ wide = 1, tall = 1 } = {}) {
  const calls: string[] = [];
  /** A letter's box as a font of this size draws it: 0.7 of it above the line, 0.1 below. */
  const px = () => Number(/(\d+)px/.exec(context.font)?.[1] ?? 0);
  const context: IconContext<string> = {
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    clearRect: (...args) => calls.push(`clear ${args.join(',')}`),
    drawImage: (image, ...args) => calls.push(`image ${image} ${args.join(',')}`),
    beginPath: () => calls.push('path'),
    roundRect: (...args) => calls.push(`rect ${args.join(',')}`),
    fill: () => calls.push(`fill ${String(context.fillStyle)}`),
    measureText: () => ({
      width: px() * 0.8 * wide,
      actualBoundingBoxAscent: px() * 0.7 * tall,
      actualBoundingBoxDescent: px() * 0.1 * tall,
    }),
    fillText: (text, ...args) =>
      calls.push(`text ${text} ${args.join(',')} ${String(context.fillStyle)} ${context.font}`),
  };
  return { context, calls };
}

const work = shownProfile({ show: true, name: 'work', color: 'red' })!;

describe('markShape', () => {
  it('fills the top left of the icon, clear of the badge at the bottom', () => {
    expect(markShape(16)).toEqual({ size: 10, ring: 1, font: 8 });
    expect(markShape(32)).toEqual({ size: 20, ring: 2, font: 16 });
  });
});

describe('drawMarkedIcon', () => {
  it('draws the icon, the white ring, the colored square and the letter', () => {
    const { context, calls } = recording();
    drawMarkedIcon(context, 'base', 32, markOf(work));
    expect(calls).toEqual([
      'clear 0,0,32,32',
      'image base 0,0,32,32',
      'path',
      'rect 0,0,20,20,5',
      `fill ${MARK_RING}`,
      'path',
      'rect 2,2,16,16,3',
      `fill ${work.color.icon.fill}`,
      `text W 10,15,16 ${work.color.icon.on} bold 16px system-ui, sans-serif`,
    ]);
    expect(context.textAlign).toBe('center');
    expect(context.textBaseline).toBe('alphabetic');
  });

  it('draws a letter taller than the square smaller, inside the ring', () => {
    const { context, calls } = recording({ tall: 2 });
    drawMarkedIcon(context, 'base', 32, markOf(work));
    // 16 px would cover 25.6 px; 15 of the 16 inside the ring are left: 9 px.
    expect(calls.at(-1)).toBe(
      `text W 10,15,16 ${work.color.icon.on} bold 9px system-ui, sans-serif`,
    );
  });

  it('draws a letter wider than the square smaller', () => {
    const { context, calls } = recording({ wide: 2 });
    drawMarkedIcon(context, 'base', 16, markOf(work));
    expect(calls.at(-1)).toContain('bold 5px');
  });
});

describe('markedIcons', () => {
  it('draws each size on its own canvas and gives what each holds', async () => {
    const drawn: number[] = [];
    const icons = await markedIcons([16, 32], markOf(work), {
      base: (size) => Promise.resolve(`icon-${size}`),
      canvas: (size) => {
        const { context, calls } = recording();
        return {
          context,
          result: () => {
            drawn.push(size);
            return calls[1]!;
          },
        };
      },
    });
    expect(icons).toEqual({ 16: 'image icon-16 0,0,16,16', 32: 'image icon-32 0,0,32,32' });
    expect(drawn.sort()).toEqual([16, 32]);
  });

  it('fails when the icon cannot be loaded', async () => {
    await expect(
      markedIcons([16], markOf(work), {
        base: () => Promise.reject(new Error('gone')),
        canvas: () => ({ context: recording().context, result: () => 'x' }),
      }),
    ).rejects.toThrow('gone');
  });
});

describe('on an OffscreenCanvas', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** An OffscreenCanvas with a recording context, and a blob of three bytes. */
  function stubCanvas(context: unknown) {
    class FakeCanvas {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext = () => context;
      convertToBlob = () => Promise.resolve(new Blob([new Uint8Array([1, 2, 250])]));
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
  }

  it('loads the icon from the extension and draws on a canvas of the size', async () => {
    const { context, calls } = recording();
    stubCanvas({
      ...context,
      getImageData: (...args: number[]) => ({ data: `data ${args.join(',')}` }),
    });
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response('png'));
    });
    vi.stubGlobal('createImageBitmap', () => Promise.resolve('bitmap'));
    const deps = offscreenIcons((path) => `ext:${path}`, pixelsOf as never);
    const base = await deps.base(16);
    expect(base).toBe('bitmap');
    expect(fetched).toEqual([`ext:${iconPath(16)}`]);
    const canvas = deps.canvas(16);
    canvas.context.clearRect(0, 0, 1, 1);
    expect(calls).toEqual(['clear 0,0,1,1']);
    expect(await canvas.result()).toBe('data 0,0,16,16');
  });

  it('says so when the canvas has no 2D context', () => {
    stubCanvas(null);
    const deps = offscreenIcons((path) => path, pixelsOf);
    expect(() => deps.canvas(16)).toThrow('no-canvas');
  });

  it('gives a page icon as a PNG address', async () => {
    stubCanvas(null);
    const canvas = new OffscreenCanvas(32, 32);
    expect(await dataUrlOf(canvas)).toBe(`data:image/png;base64,${btoa('\u0001\u0002ú')}`);
  });
});

describe('the drawing version', () => {
  it('is raised with every change to how the mark is drawn', () => {
    // A stored toolbar icon is drawn again only for another version (`icon-mark.ts`). When
    // this fails after a change to the drawing: raise ICON_DRAWING_VERSION, then take the
    // new fingerprint here.
    const source = readFileSync('src/lib/profile-icon.ts', 'utf8');
    const from = source.indexOf('export const MARK_RING');
    const to = source.indexOf('/** A canvas of one size');
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const fingerprint = createHash('sha256')
      .update(source.slice(from, to).replace(/\s+/g, ' '))
      .digest('hex')
      .slice(0, 16);
    expect({ version: ICON_DRAWING_VERSION, fingerprint }).toEqual({
      version: 1,
      fingerprint: 'ba9a6327a919590f',
    });
  });
});
