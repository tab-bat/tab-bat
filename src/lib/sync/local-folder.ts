/**
 * A local folder as sync target, through the File System Access API (Chrome; not in
 * Firefox). The user picks the folder once in the settings; the handle is kept in the sync
 * database and used by the background. A sync program carries the files to the other
 * computers, so files may be half written or come as conflict copies at any time: reading
 * them is allowed to fail (the engine treats that like a damaged file).
 */
import { MAX_DOWNLOAD_BYTES } from '../limits';
import { copyFolder, pathParts, type StoreEntry, type SyncStore } from './store';

/** Whether this browser can sync through a local folder. */
export function localFoldersSupported(): boolean {
  return (
    typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

type Permission = 'granted' | 'denied' | 'prompt';
interface PermissionHandle {
  queryPermission(options: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission(options: { mode: 'readwrite' }): Promise<Permission>;
}

/** Whether Tab-Bat may write to the folder right now (no question to the user). */
export async function folderAccess(handle: FileSystemDirectoryHandle): Promise<Permission> {
  return (handle as unknown as PermissionHandle).queryPermission({ mode: 'readwrite' });
}

/** Asks the user again, after a browser restart; only from a click. */
export async function requestFolderAccess(handle: FileSystemDirectoryHandle): Promise<boolean> {
  return (
    (await (handle as unknown as PermissionHandle).requestPermission({ mode: 'readwrite' })) ===
    'granted'
  );
}

const isMissing = (error: unknown) =>
  error instanceof DOMException &&
  (error.name === 'NotFoundError' || error.name === 'TypeMismatchError');

export class LocalFolder implements SyncStore {
  constructor(private readonly root: FileSystemDirectoryHandle) {}

  private async folder(path: string, create = false): Promise<FileSystemDirectoryHandle> {
    let folder = this.root;
    for (const part of pathParts(path).filter(Boolean)) {
      folder = await folder.getDirectoryHandle(part, { create });
    }
    return folder;
  }

  private split(path: string): [string, string] {
    const parts = pathParts(path).filter(Boolean);
    return [parts.slice(0, -1).join('/'), parts.at(-1) ?? ''];
  }

  async get(path: string): Promise<string | undefined> {
    const [dir, name] = this.split(path);
    try {
      const file = await (await (await this.folder(dir)).getFileHandle(name)).getFile();
      // As from any place: a file far larger than Tab-Bat writes is not read whole.
      if (file.size > MAX_DOWNLOAD_BYTES) throw new Error('damaged');
      return await file.text();
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  async put(path: string, text: string): Promise<void> {
    const [dir, name] = this.split(path);
    const handle = await (await this.folder(dir, true)).getFileHandle(name, { create: true });
    // The browser writes to a side file and swaps it in on close: never half a file.
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
  }

  async delete(path: string): Promise<void> {
    const [dir, name] = this.split(path);
    try {
      await (await this.folder(dir)).removeEntry(name, { recursive: true });
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  async makeFolders(path: string): Promise<void> {
    await this.folder(path, true);
  }

  async list(path: string): Promise<StoreEntry[]> {
    let folder: FileSystemDirectoryHandle;
    try {
      folder = await this.folder(path);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    const entries: StoreEntry[] = [];
    for await (const handle of (
      folder as unknown as { values(): AsyncIterable<FileSystemHandle> }
    ).values()) {
      if (handle.kind === 'directory') {
        entries.push({ name: handle.name, folder: true });
      } else {
        // ignore: not readable now: listed without date, read again later.
        const file = await (handle as FileSystemFileHandle).getFile().catch(() => undefined);
        entries.push({
          name: handle.name,
          folder: false,
          ...(file
            ? { modified: file.lastModified, etag: `${file.lastModified}-${file.size}` }
            : {}),
        });
      }
    }
    return entries;
  }

  async stat(path: string): Promise<StoreEntry | undefined> {
    const [dir, name] = this.split(path);
    try {
      const file = await (await (await this.folder(dir)).getFileHandle(name)).getFile();
      return {
        name,
        folder: false,
        modified: file.lastModified,
        etag: `${file.lastModified}-${file.size}`,
      };
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  async move(from: string, to: string): Promise<void> {
    await copyFolder(this, from, to);
    await this.delete(from);
  }
}
