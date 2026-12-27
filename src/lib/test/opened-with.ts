/**
 * What a storage location's files of the lists say to someone who holds one key and nothing
 * else: every description, pack and snapshot that opens with it, as one text. For tests that
 * nothing of a private list lies there under the storage key alone.
 */
import { isSnapshotFile, parseAs } from '../guards';
import { openText } from '../sync/format';

export async function openedWith(
  files: ReadonlyMap<string, string>,
  key: CryptoKey | undefined,
): Promise<string> {
  const found: string[] = [];
  const open = async (text: string, context: string) => {
    // ignore: sealed with another key: it says nothing to this one.
    const plain = await openText(key, text, { context }).catch(() => undefined);
    if (plain !== undefined) found.push(plain);
  };
  for (const [path, text] of files) {
    const [top, id, kind, name, pack] = path.split('/');
    if (top !== 'lists' || !kind) continue;
    if (kind === 'events' && pack) {
      await open(text, `pack|${id}|${name}|${Number(pack.slice(0, -'.json'.length))}`);
    } else if (kind === 'snapshots') {
      const file = parseAs(text, isSnapshotFile);
      if (!file) continue;
      const cursor = Object.entries(file.cursor)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([member, seq]) => `${member}=${seq}`)
        .join(',');
      await open(file.data, `snapshot|${id}|${file.member ?? ''}|${file.at}|${cursor}`);
    } else await open(text, `${kind.slice(0, -'.json'.length)}|${id}`);
  }
  return found.join('\n');
}
