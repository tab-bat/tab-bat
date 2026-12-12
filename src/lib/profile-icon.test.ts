import { afterEach, describe, expect, it, vi } from 'vitest';
import { shownProfile } from './profile';
import {
  dataUrlOf,
  drawMarkedIcon,
  iconPath,
  imageDataOf,
  MARK_RING,
  markedIcons,
  markOf,
  markShape,
  offscreenIcons,
  type IconContext,
} from './profile-icon';

/** A 2D context that notes each call with the fill style in effect. */
function recording() {
  const calls: string[] = [];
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
      `text W 10,11,16 ${work.color.icon.on} bold 16px system-ui, sans-serif`,
    ]);
    expect(context.textAlign).toBe('center');
    expect(context.textBaseline).toBe('middle');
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
    stubCanvas({ ...context, getImageData: (...args: number[]) => `data ${args.join(',')}` });
    const fetched: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response('png'));
    });
    vi.stubGlobal('createImageBitmap', () => Promise.resolve('bitmap'));
    const deps = offscreenIcons((path) => `ext:${path}`, imageDataOf as never);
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
    const deps = offscreenIcons((path) => path, imageDataOf);
    expect(() => deps.canvas(16)).toThrow('no-canvas');
  });

  it('gives a page icon as a PNG address', async () => {
    stubCanvas(null);
    const canvas = new OffscreenCanvas(32, 32);
    expect(await dataUrlOf(canvas)).toBe(`data:image/png;base64,${btoa('\u0001\u0002ú')}`);
  });
});
