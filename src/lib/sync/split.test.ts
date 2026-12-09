import { describe, expect, it } from 'vitest';
import {
  digestOf,
  isPartList,
  joinParts,
  partChars,
  partsByDigest,
  PartsUnreadable,
  putFitting,
  splitText,
  utf8Length,
  type PartLayout,
} from './split';
import { MAX_PART_CHARS, MAX_PARTS } from '../limits';

/** A place that keeps what it is given, in order, and refuses files above `limit` (413). */
function place(limit?: number, says = false) {
  const files = new Map<string, string>();
  const order: string[] = [];
  return {
    files,
    order,
    put: async (path: string, text: string) => {
      if (limit !== undefined && utf8Length(text) > limit) {
        throw Object.assign(new Error('PUT: 413'), { status: 413 });
      }
      files.set(path, text);
      order.push(path);
    },
    ...(says ? { fileLimit: async () => limit } : {}),
  };
}

const layout: PartLayout = {
  partPath: (index, digest) => `parts/${index}-${digest}`,
  head: (digests) => JSON.stringify({ v: 2, parts: digests }),
};

describe('a text in pieces', () => {
  it('pieces of the size asked for, in order, that make the whole again', () => {
    expect(splitText('abcdefg', 3)).toEqual(['abc', 'def', 'g']);
    expect(splitText('', 3)).toEqual([]);
    expect(splitText('abc', 3)).toEqual(['abc']);
  });

  it('never cuts a character of two in half', () => {
    const text = 'ab😀cd😀';
    const pieces = splitText(text, 3);
    expect(pieces.join('')).toBe(text);
    for (const piece of pieces) {
      // Each piece comes back the same through UTF-8, as a place stores it.
      expect(new TextDecoder().decode(new TextEncoder().encode(piece))).toBe(piece);
    }
  });

  it('counts bytes as UTF-8 does', () => {
    for (const text of ['abc', 'Küche', '€', '😀', 'a😀b', '\ud800x']) {
      expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length);
    }
  });

  it('parts fit the place whatever they hold, and never above the bound', () => {
    expect(partChars(undefined)).toBe(MAX_PART_CHARS);
    expect(partChars(4 * 1024 * 1024)).toBe(MAX_PART_CHARS);
    expect(partChars(1024 * 1024)).toBe(Math.floor((1024 * 1024) / 3));
  });
});

describe('writing a file whole or in parts', () => {
  it('a file that fits is written whole, as before', async () => {
    const store = place(100, true);
    expect(await putFitting(store, 'f.json', 'x'.repeat(100), layout)).toBeUndefined();
    expect([...store.files.keys()]).toEqual(['f.json']);
  });

  it('a place that says it takes less: in parts, the parts first and the list last', async () => {
    const store = place(600, true);
    const text = 'y'.repeat(1000);
    const digests = await putFitting(store, 'f.json', text, layout);
    expect(digests).toHaveLength(5);
    expect(store.order.at(-1)).toBe('f.json');
    expect(store.order.slice(0, -1)).toEqual(digests!.map((d, i) => `parts/${i}-${d}`));
    expect(JSON.parse(store.files.get('f.json')!)).toEqual({ v: 2, parts: digests });
    const whole = await joinParts(digests!, (i, d) =>
      Promise.resolve(store.files.get(`parts/${i}-${d}`)),
    );
    expect(whole).toBe(text);
  });

  it('a place that says nothing and refuses it as too large: in parts, at least two', async () => {
    const store = place(600);
    const digests = await putFitting(store, 'f.json', 'z'.repeat(1000), layout);
    expect(digests).toHaveLength(2);
    expect(isPartList(digests)).toBe(true);
  });

  it('another refusal goes up, nothing written; a part refused leaves the list unwritten', async () => {
    const broken = {
      put: () => Promise.reject(Object.assign(new Error('507'), { status: 507 })),
    };
    await expect(putFitting(broken, 'f.json', 'abc', layout)).rejects.toThrow('507');
    // A place that takes nothing above 5 bytes: the parts of 20 are refused as well.
    const tiny = place(5);
    tiny.files.set('f.json', 'the earlier one');
    await expect(putFitting(tiny, 'f.json', 'w'.repeat(20), layout)).rejects.toThrow('413');
    expect(tiny.files.get('f.json')).toBe('the earlier one');
  });

  it('more parts than a reader takes: refused as too large, nothing written', async () => {
    const store = place(6, true);
    await expect(putFitting(store, 'f.json', 'v'.repeat(600), layout)).rejects.toMatchObject({
      status: 413,
    });
    expect(store.files.size).toBe(0);
  });

  it('another refusal of the whole file goes up and is not answered with parts', async () => {
    // Whole is refused as full (507), parts would be taken: still nothing may be split.
    const written: string[] = [];
    const store = {
      put: (path: string, text: string) => {
        if (text.length === 30)
          return Promise.reject(Object.assign(new Error('507'), { status: 507 }));
        written.push(path);
        return Promise.resolve();
      },
    };
    await expect(putFitting(store, 'f.json', 'q'.repeat(30), layout)).rejects.toThrow('507');
    expect(written).toEqual([]);
  });

  it('exactly as many parts as a reader takes are written, one more is refused', async () => {
    // Parts of two characters; only the list is longer than that, and it is taken.
    const strict = () => {
      const store = place(6, true);
      const put = store.put;
      store.put = (path, text) =>
        path === 'f.json' ? (store.files.set(path, text), Promise.resolve()) : put(path, text);
      return store;
    };
    const atLimit = strict();
    const digests = await putFitting(atLimit, 'f.json', 'v'.repeat(2 * MAX_PARTS), layout);
    expect(digests).toHaveLength(MAX_PARTS);
    const over = strict();
    await expect(
      putFitting(over, 'f.json', 'v'.repeat(2 * (MAX_PARTS + 1)), layout),
    ).rejects.toMatchObject({ status: 413 });
    expect(over.files.size).toBe(0);
  });

  it('a place whose limit cannot be asked now: tried whole', async () => {
    const store = {
      ...place(),
      fileLimit: () => Promise.reject(new Error('offline')),
    };
    expect(await putFitting(store, 'f.json', 'abc', layout)).toBeUndefined();
  });
});

describe('reading a file in parts', () => {
  const parts = async (texts: string[]) => {
    const digests = await Promise.all(texts.map(digestOf));
    const files = new Map(digests.map((d, i) => [d, texts[i]!]));
    return { digests, files, get: (_i: number, d: string) => Promise.resolve(files.get(d)) };
  };

  it('whole, in the order listed', async () => {
    const { digests, get } = await parts(['one ', 'two ', 'three']);
    expect(await joinParts(digests, get)).toBe('one two three');
  });

  it('a part not there: nothing of it', async () => {
    const { digests, files, get } = await parts(['one ', 'two ']);
    files.delete(digests[1]!);
    await expect(joinParts(digests, get)).rejects.toEqual(new PartsUnreadable('missing'));
  });

  it('a part not what the list says (another snapshot’s, damaged): nothing of it', async () => {
    const { digests, files, get } = await parts(['one ', 'two ']);
    files.set(digests[1]!, 'tw0 ');
    await expect(joinParts(digests, get)).rejects.toEqual(new PartsUnreadable('damaged'));
  });

  it('parts picked under other names are found by their content', async () => {
    const { digests } = await parts(['one ', 'two ']);
    const get = await partsByDigest(['two ', 'something else', 'one ']);
    expect(await joinParts(digests, get)).toBe('one two ');
  });

  it('of picked files only as many as a reader takes are looked at', async () => {
    const texts = Array.from({ length: MAX_PARTS + 1 }, (_, i) => `text ${i}`);
    const get = await partsByDigest(texts);
    expect(await get(0, await digestOf(texts[MAX_PARTS - 1]!))).toBe(texts[MAX_PARTS - 1]);
    expect(await get(0, await digestOf(texts[MAX_PARTS]!))).toBeUndefined();
  });

  it('a list of parts is checked: digests only, two at least, bounded', () => {
    const digest = 'a'.repeat(64);
    expect(isPartList([digest, digest])).toBe(true);
    expect(isPartList([digest])).toBe(false);
    expect(isPartList([digest, '../x'])).toBe(false);
    expect(isPartList([digest, 'A'.repeat(64)])).toBe(false);
    expect(isPartList(Array<string>(MAX_PARTS + 1).fill(digest))).toBe(false);
    expect(isPartList('parts')).toBe(false);
  });
});
