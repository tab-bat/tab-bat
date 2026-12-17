/**
 * A window of a private list taken out of the archive here while another device deletes it from
 * its archive: it comes back into the private list, and nothing of it anywhere else.
 */
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { listId, placeId } from '../tree/test-tree';
import type { WindowNode } from '../tree/types';
import { countedPlace, expectNoSink } from './test-background';
import { crashable, syncAll } from './test-crash';

const HOME = listId('home');
const SECRET = listId('secret');
const home = { id: HOME, name: 'Home', archiveSize: 50, updatedAt: 1 };
const secret = { id: SECRET, name: 'Secret', archiveSize: 50, updatedAt: 1, private: true };

beforeEach(() => fakeBrowser.reset());

it.each(['the same location', 'two locations, both out', 'both out, then a crash'])(
  'a window of a private list comes back into it, whole (%s)',
  async (how) => {
    const [one, two] = [countedPlace(), { ...countedPlace(), id: placeId('two') }];
    const places = how === 'the same location' ? [one] : [one, two];
    const a = await crashable('a', [home, secret], places);
    const b = await crashable('b', [home, secret], places);
    const { key } = await generateKey();
    for (const device of [a, b]) await keyStore(device.kept.name).saveListKey(SECRET, key);
    await a.addWindow('hidden', SECRET, ['very-secret-1', 'very-secret-2']);
    await a.edit((tree) => void tree.update<WindowNode>('hidden', { archivedAt: 5 }));
    await syncAll(a, b);
    expect(b.in(SECRET)).toHaveLength(3);
    const before = await b.disk();
    await a.as(() => a.bg.commit.inQueue(() => void a.bg.state.sync.takeFromArchive(['hidden'])));
    await b.edit((tree) => tree.remove('hidden'));
    if (places.length === 2) {
      two.store.failing = true;
      await a.round();
      two.store.failing = false;
      one.store.failing = true;
      await b.round();
      one.store.failing = false;
      if (how.endsWith('crash')) await b.crash({ records: before.records });
    } else await a.round();
    await syncAll(b, a);
    for (const device of [a, b]) {
      expect(device.in(SECRET)).toEqual(['hidden', 'very-secret-1', 'very-secret-2']);
      expect(device.in(HOME)).toEqual([]);
      expect((device.tree().require('hidden') as WindowNode).archivedAt).toBeUndefined();
      expect(device.errors).toEqual([]);
      await device.as(() =>
        expectNoSink(device.bg, 'very-secret', {
          keptIn: SECRET,
          ids: { nodes: ['hidden', 'very-secret-1', 'very-secret-2'] },
        }),
      );
    }
    const files = [one, two].flatMap((place) => [...place.store.files].map(String)).join('\n');
    expect(files).not.toContain('very-secret');
  },
);
