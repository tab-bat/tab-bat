import { describe, expect, it } from 'vitest';
import { copyFolder, within } from './store';
import { folderAccess, LocalFolder, requestFolderAccess } from './local-folder';

/**
 * A folder of the File System Access API in memory, as far as `LocalFolder` uses it. Errors
 * as the browser gives them: `NotFoundError`, `TypeMismatchError`. `failing` names files
 * whose reading fails (half written by a sync program) or a whole folder that refuses.
 */
class FakeFile {
  constructor(
    public name: string,
    public text: string,
    public modified: number,
    readonly failing: Set<string>,
    readonly path: string,
  ) {}
  readonly kind = 'file';
  async getFile() {
    if (this.failing.has(this.path)) throw new DOMException('busy', 'NotReadableError');
    const text = this.text;
    return { text: async () => text, lastModified: this.modified, size: text.length };
  }
  async createWritable() {
    let buffer = '';
    return {
      write: async (chunk: string) => {
        buffer += chunk;
      },
      // Swapped in only on close: never half a file.
      close: async () => {
        this.text = buffer;
        this.modified++;
      },
    };
  }
}

class FakeFolder {
  readonly kind = 'directory';
  readonly entries = new Map<string, FakeFolder | FakeFile>();
  constructor(
    public name = '',
    readonly failing = new Set<string>(),
    readonly path = '',
    public permission: 'granted' | 'denied' | 'prompt' = 'granted',
  ) {}
  private check() {
    if (this.failing.has(this.path)) throw new DOMException('no', 'NotAllowedError');
  }
  async getDirectoryHandle(name: string, { create = false } = {}) {
    this.check();
    const found = this.entries.get(name);
    if (found instanceof FakeFolder) return found;
    if (found) throw new DOMException('a file', 'TypeMismatchError');
    if (!create) throw new DOMException('none', 'NotFoundError');
    const folder = new FakeFolder(name, this.failing, `${this.path}/${name}`);
    this.entries.set(name, folder);
    return folder;
  }
  async getFileHandle(name: string, { create = false } = {}) {
    this.check();
    const found = this.entries.get(name);
    if (found instanceof FakeFile) return found;
    if (found) throw new DOMException('a folder', 'TypeMismatchError');
    if (!create) throw new DOMException('none', 'NotFoundError');
    const file = new FakeFile(name, '', 0, this.failing, `${this.path}/${name}`);
    this.entries.set(name, file);
    return file;
  }
  async removeEntry(name: string, { recursive = false } = {}) {
    this.check();
    const found = this.entries.get(name);
    if (!found) throw new DOMException('none', 'NotFoundError');
    if (found instanceof FakeFolder && found.entries.size > 0 && !recursive) {
      throw new DOMException('not empty', 'InvalidModificationError');
    }
    this.entries.delete(name);
  }
  async *values() {
    this.check();
    yield* this.entries.values();
  }
  async queryPermission() {
    return this.permission;
  }
  async requestPermission() {
    return this.permission === 'prompt' ? 'granted' : this.permission;
  }
}

const setup = () => {
  const root = new FakeFolder();
  return { root, store: new LocalFolder(root as unknown as FileSystemDirectoryHandle) };
};

describe('a local folder as sync target', () => {
  it('writes and reads files, making the folders on the way', async () => {
    const { root, store } = setup();
    await store.put('lists/s/events/a/1.json', 'eins');
    expect(await store.get('lists/s/events/a/1.json')).toBe('eins');
    expect(root.entries.get('lists')).toBeInstanceOf(FakeFolder);
    await store.put('lists/s/events/a/1.json', 'neu');
    expect(await store.get('lists/s/events/a/1.json')).toBe('neu');
  });

  it('what is not there: undefined, an empty list, deleting is fine', async () => {
    const { store } = setup();
    expect(await store.get('nothing/x.json')).toBeUndefined();
    expect(await store.get('x.json')).toBeUndefined();
    expect(await store.stat('nothing/x.json')).toBeUndefined();
    expect(await store.list('nothing')).toEqual([]);
    await expect(store.delete('nothing/x.json')).resolves.toBeUndefined();
    await expect(store.delete('x.json')).resolves.toBeUndefined();
  });

  it('a folder where a file is expected, and the other way round, counts as not there', async () => {
    const { store } = setup();
    await store.put('a/file.json', '1');
    expect(await store.get('a')).toBeUndefined();
    expect(await store.list('a/file.json')).toEqual([]);
    expect(await store.stat('a')).toBeUndefined();
  });

  it('other errors are thrown, not taken for "not there"', async () => {
    const { root, store } = setup();
    await store.put('a/half.json', 'x');
    root.failing.add('/a/half.json');
    await expect(store.get('a/half.json')).rejects.toMatchObject({ name: 'NotReadableError' });
    await expect(store.stat('a/half.json')).rejects.toMatchObject({ name: 'NotReadableError' });
    // Listed all the same, only without date and tag.
    expect(await store.list('a')).toEqual([{ name: 'half.json', folder: false }]);
    root.failing.add('/a');
    await expect(store.list('a')).rejects.toMatchObject({ name: 'NotAllowedError' });
    await expect(store.delete('a/half.json')).rejects.toMatchObject({ name: 'NotAllowedError' });
    await expect(store.put('a/new.json', 'x')).rejects.toMatchObject({ name: 'NotAllowedError' });
  });

  it('lists files with date and tag, and folders', async () => {
    const { store } = setup();
    await store.put('f/one.json', 'abc');
    await store.makeFolders('f/sub/deeper');
    const entries = await store.list('f');
    expect(entries).toEqual([
      { name: 'one.json', folder: false, modified: 1, etag: '1-3' },
      { name: 'sub', folder: true },
    ]);
    expect(await store.stat('f/one.json')).toEqual(entries[0]);
    await store.put('f/one.json', 'abcd');
    expect((await store.stat('f/one.json'))?.etag).toBe('2-4');
  });

  it('deletes a folder with everything in it', async () => {
    const { store } = setup();
    await store.put('f/a/1.json', '1');
    await store.put('f/b.json', '2');
    await store.delete('f');
    expect(await store.list('')).toEqual([]);
  });

  it('moves a folder by copying it and deleting the old one', async () => {
    const { store } = setup();
    await store.put('old/a/1.json', '1');
    await store.put('old/b.json', '2');
    await store.move('old', 'new');
    expect(await store.get('new/a/1.json')).toBe('1');
    expect(await store.get('new/b.json')).toBe('2');
    expect(await store.list('old')).toEqual([]);
  });

  it('works inside a folder of the store, too', async () => {
    const { store } = setup();
    const inner = within(store, '/Tab-Bat/');
    await inner.put('x.json', 'y');
    expect(await store.get('Tab-Bat/x.json')).toBe('y');
    await copyFolder(store, 'Tab-Bat', 'copy');
    expect(await store.get('copy/x.json')).toBe('y');
  });

  it('access: asked without a question, and asked again from a click', async () => {
    const root = new FakeFolder();
    const handle = root as unknown as FileSystemDirectoryHandle;
    expect(await folderAccess(handle)).toBe('granted');
    root.permission = 'prompt';
    expect(await folderAccess(handle)).toBe('prompt');
    expect(await requestFolderAccess(handle)).toBe(true);
    root.permission = 'denied';
    expect(await requestFolderAccess(handle)).toBe(false);
  });
});
