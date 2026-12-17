/**
 * Crashes of the computer at any point of a random run: two devices work on a normal and a
 * private list, and one of them loses, again and again, the latest of what it wrote to each
 * of its stores, every store on its own (`test-crash.ts`).
 */
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { LONG, seeded, seeds, TIMEOUT } from '../test/nothing-lost';
import { listId } from '../tree/test-tree';
import type { ListId, TabNode, WindowNode } from '../tree/types';
import { countedPlace } from './test-background';
import { crashable, syncAll, type Crashable, type CrashPart } from './test-crash';

const HOME = listId('home');
const SECRET = listId('secret');
const LISTS = [HOME, SECRET];
const PARTS: CrashPart[] = ['tree', 'records', 'settings'];

beforeEach(() => fakeBrowser.reset());

async function load(device: Crashable) {
  await device.as(async () => {
    for (const id of LISTS) await device.bg.lists.chooseStatus(id, 'active');
    await device.bg.commit.inQueueAsync(() => device.bg.lists.applyListStatus());
  });
}

it.each(seeds([1, 2, 3, 4, 5, 6, 7, 8]))(
  'lose nothing that had gone out, delete nothing elsewhere and move nothing (seed %i)',
  async (seed) => {
    const random = seeded(seed);
    const places = [countedPlace()];
    const a = await crashable(
      'a',
      [
        { id: HOME, name: 'Home', archiveSize: 50, updatedAt: 1 },
        { id: SECRET, name: 'Secret', archiveSize: 50, updatedAt: 1, private: true },
      ],
      places,
    );
    const b = await crashable(
      'b',
      [{ id: listId('b-own'), name: 'Own', archiveSize: 50, updatedAt: 1 }],
      places,
    );
    const { key } = await generateKey();
    for (const device of [a, b]) await keyStore(device.kept.name).saveListKey(SECRET, key);
    const disks = [await a.disk()];
    await syncAll(a, b);
    await load(b);

    /** Every window no user deleted, with the lists it was ever put into. */
    const made = new Map<string, Set<ListId>>();
    /** Windows only A has so far: a crash can take them. */
    const unsent = new Set<string>();
    const steps: string[] = [];
    for (let step = 1; step <= (LONG ? 80 : 30); step++) {
      const device = random.chance(0.65) ? a : b;
      const here = [...made.keys()].filter((id) => device.tree().get(id));
      const what = random.int(12);
      const one = here.length > 0 ? random.pick(here) : undefined;
      if (what < 3 || (one === undefined && what < 7)) {
        const list = random.pick(LISTS);
        const id = `w${step}`;
        await device.addWindow(id, list, [`${id}-t1`, `${id}-t2`]);
        made.set(id, new Set([list]));
        if (device === a) unsent.add(id);
        steps.push(`${device.kept.name} makes ${id} in ${list}`);
      } else if (what === 3) {
        await device.edit((tree) => {
          if (tree.get(`${one}-t1`)) tree.update<TabNode>(`${one}-t1`, { title: `t${step}` });
        });
      } else if (what === 4) {
        await device.edit((tree) => tree.remove(one!));
        made.delete(one!);
        steps.push(`${device.kept.name} deletes ${one}`);
      } else if (what === 5) {
        // Known to both before and after: a change made elsewhere meanwhile is no matter of a
        // crash. The crash comes before the move went out, or right after.
        await syncAll(a, b);
        unsent.clear();
        const list = random.pick(LISTS);
        if (!device.tree().get(one!)) continue;
        await device.edit((tree) => {
          device.bg.commit.allowCrossing('user-move');
          tree.update<WindowNode>(one!, { listId: list });
        });
        made.get(one!)!.add(list);
        steps.push(`${device.kept.name} moves ${one} to ${list}`);
        if (random.chance(0.5)) {
          if (random.chance(0.5)) await device.round();
          const back = PARTS.filter(() => random.chance(0.5));
          const to = disks.at(-1)!;
          await a.crash(Object.fromEntries(back.map((part) => [part, to[part]])));
          steps.push(`a crashes: ${back.join(', ')}`);
        }
        await syncAll(a, b);
      } else if (what < 9) {
        await device.round();
        if (device === a) unsent.clear();
        steps.push(`${device.kept.name} syncs`);
      } else {
        const to = random.pick(disks.slice(-4));
        const other = random.pick(disks.slice(-4));
        const back = PARTS.filter(() => random.chance(0.5));
        await a.crash(
          Object.fromEntries(back.map((part) => [part, (random.chance(0.5) ? to : other)[part]])),
        );
        for (const id of unsent) made.delete(id);
        unsent.clear();
        steps.push(`a crashes: ${back.join(', ')}`);
      }
      disks.push(await a.disk());
    }
    await syncAll(a, b);
    await load(a);
    await syncAll(a, b);
    const why = steps.join('\n');
    for (const [id, lists] of made) {
      for (const device of [a, b]) {
        const found = LISTS.filter((list) => device.in(list).includes(id));
        expect(found, `${id} on ${device.kept.name}\n${why}`).toHaveLength(1);
        expect(lists.has(found[0]!), `${id} changed its list\n${why}`).toBe(true);
        expect(device.in(found[0]!), why).toEqual(expect.arrayContaining([`${id}-t1`, `${id}-t2`]));
      }
    }
    for (const list of LISTS) expect(a.in(list), why).toEqual(b.in(list));
    expect(
      a
        .lists()
        .filter((id) => LISTS.includes(id))
        .sort(),
      why,
    ).toEqual([...LISTS].sort());
    expect(a.errors).toEqual([]);
    // What only the private list ever held is in no file of the storage location in the clear.
    const onlySecret = [...made].filter(([, lists]) => !lists.has(HOME)).map(([id]) => id);
    for (const id of onlySecret) expect(b.in(HOME), why).not.toContain(id);
  },
  TIMEOUT,
);
