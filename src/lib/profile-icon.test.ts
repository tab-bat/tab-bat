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
  markSvg,
  offscreenIcons,
  pixelsOf,
  type IconContext,
} from './profile-icon';

/** A 2D context that notes each call. */
function recording() {
  const calls: string[] = [];
  const context: IconContext<string> = {
    clearRect: (...args) => calls.push(`clear ${args.join(',')}`),
    drawImage: (image, ...args) => calls.push(`image ${image} ${args.join(',')}`),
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

describe('markSvg', () => {
  it('draws the white ring, the colored square and the letter, centered by the browser', () => {
    const svg = markSvg(32, markOf(work));
    expect(svg).toContain('width="32" height="32" viewBox="0 0 32 32"');
    expect(svg).toContain(`<rect x="0" y="0" width="20" height="20" rx="5" fill="${MARK_RING}"/>`);
    expect(svg).toContain(
      `<rect x="2" y="2" width="16" height="16" rx="3" fill="${work.color.icon.fill}"/>`,
    );
    expect(svg).toContain('text-anchor="middle" dominant-baseline="central"');
    expect(svg).toContain(`font-size="16" fill="${work.color.icon.on}">W</text>`);
  });

  it('draws a letter wider or deeper than a Latin capital smaller, inside the ring', () => {
    const size = (letter: string) =>
      /font-size="(\d+)"/.exec(markSvg(32, { ...markOf(work), letter }))?.[1];
    for (const letter of ['漢', '👍🏽', '⭐', 'Щ', 'Ц', 'ش', 'Ǆ', 'Ç', 'Ş', 'Q', '@', '&']) {
      expect([letter, size(letter)]).toEqual([letter, '12']);
    }
    for (const letter of ['W', 'Ä', 'Ž', '7', 'Ω', 'Ж', 'Я']) {
      expect([letter, size(letter)]).toEqual([letter, '16']);
    }
  });

  it('cuts the letter at the edges of the colored square', () => {
    const svg = markSvg(32, markOf(work));
    expect(svg).toContain(
      '<clipPath id="square"><rect x="2" y="2" width="16" height="16"/></clipPath>',
    );
    expect(svg).toContain('<text clip-path="url(#square)"');
  });

  it('a letter or color that is markup stays text', () => {
    const svg = markSvg(16, { letter: '<', fill: '"red', on: "x'&" });
    expect(svg).toContain('>&#60;</text>');
    expect(svg).toContain('fill="&#34;red"');
    expect(svg).toContain('fill="x&#39;&#38;"');
    // Every tag is one of the mark's own.
    expect(svg.match(/<\/?[a-z]+/g)).toEqual([
      '<svg',
      '<rect',
      '<rect',
      '<clip',
      '<rect',
      '</clip',
      '<text',
      '</text',
      '</svg',
    ]);
  });
});

describe('drawMarkedIcon', () => {
  it('copies the icon and the mark over it, nothing else', () => {
    const { context, calls } = recording();
    drawMarkedIcon(context, 'base', 'mark', 32);
    expect(calls).toEqual(['clear 0,0,32,32', 'image base 0,0,32,32', 'image mark 0,0,32,32']);
  });
});

describe('markedIcons', () => {
  it('draws each size on its own canvas and gives what each holds', async () => {
    const drawn: number[] = [];
    const marks: string[] = [];
    const icons = await markedIcons([16, 32], markOf(work), {
      base: (size) => Promise.resolve(`icon-${size}`),
      mark: (svg, size) => {
        marks.push(svg);
        return Promise.resolve(`mark-${size}`);
      },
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
    expect(marks).toEqual([markSvg(16, markOf(work)), markSvg(32, markOf(work))]);
  });

  it('fails when the mark is not drawn in time: the plain icon stays', async () => {
    await expect(
      markedIcons(
        [16],
        markOf(work),
        {
          base: () => Promise.resolve('x'),
          mark: () => new Promise(() => undefined),
          canvas: () => ({ context: recording().context, result: () => 'x' }),
        },
        10,
      ),
    ).rejects.toThrow('icon-too-slow');
  });

  it('fails when the icon cannot be loaded', async () => {
    await expect(
      markedIcons([16], markOf(work), {
        base: () => Promise.reject(new Error('gone')),
        mark: () => Promise.resolve('mark'),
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

  it('loads the mark as an SVG image, decoded and made a bitmap without blocking', async () => {
    const made: unknown[] = [];
    class FakeImage {
      src = '';
      constructor(
        public width: number,
        public height: number,
      ) {}
      decode = () => Promise.resolve();
    }
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('createImageBitmap', (image: FakeImage, options: unknown) => {
      made.push([image.width, image.src.slice(0, 33), options]);
      return Promise.resolve('bitmap');
    });
    const deps = offscreenIcons((path) => path, pixelsOf);
    expect(await deps.mark('<svg/>', 16)).toBe('bitmap');
    expect(made).toEqual([
      [16, 'data:image/svg+xml;charset=utf-8,', { resizeWidth: 16, resizeHeight: 16 }],
    ]);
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
      version: 3,
      fingerprint: 'e3f33992db8f7cc6',
    });
  });
});
