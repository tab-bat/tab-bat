/**
 * Crashes of the computer at any point of a random run: two devices work on a normal and a
 * private list, and one of them loses, again and again, the latest of what it wrote to each
 * of its stores, every store on its own (`test-crash.ts`). Either also deletes a whole list and
 * puts it back from the backup, with a crash in between or right after.
 */
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { LONG, seeded, seeds, TIMEOUT } from '../test/nothing-lost';
import { listId } from '../tree/test-tree';
import { ROOT_ID, type ListId, type TabNode, type WindowNode } from '../tree/types';
import { countedPlace } from './test-background';
import { crashable, syncAll, type Crashable, type CrashPart } from './test-crash';

const HOME = listId('home');
const SECRET = listId('secret');
const LISTS = [HOME, SECRET];
/** A list that is deleted as a whole and put back. */
const AGAIN = listId('again');
const PARTS: CrashPart[] = ['tree', 'records', 'settings'];

beforeEach(() => fakeBrowser.reset());

async function load(device: Crashable) {
  await device.as(async () => {
    for (const id of [...LISTS, AGAIN]) await device.bg.lists.chooseStatus(id, 'active');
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
        { id: AGAIN, name: 'Again', archiveSize: 50, updatedAt: 1 },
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
    /** The names of the windows in `AGAIN` that had gone out. */
    const again = new Set<string>();
    /** Deletes `AGAIN` and puts it back, before the deletion goes out; A may crash to between. */
    const deleteAndPutBack = async (device: Crashable, step: number) => {
      await syncAll(a, b);
      unsent.clear();
      if (!device.lists().includes(AGAIN)) return;
      await load(device);
      await device.addWindow(`again-${step}`, AGAIN, [`again-${step}-t`]);
      await syncAll(a, b);
      again.add(`again-${step}`);
      await device.as(() => device.bg.commit.inQueueAsync(() => device.bg.lists.deleteList(AGAIN)));
      const [backup] = await device.bg.store.listBackups();
      const between = await device.disk();
      await device.as(async () => {
        await device.bg.fromView({ type: 'restore-backup', id: backup!.id });
        await device.bg.settle();
      });
      steps.push(`${device.kept.name} deletes the list "again" and puts it back`);
      if (random.chance(0.8)) await syncAll(a, b);
      else await device.round();
      // Not all three: then nothing here says that the list was put back.
      const back = random.shuffle(PARTS).slice(0, 1 + random.int(2));
      if (random.chance(0.7)) {
        await device.crash(Object.fromEntries(back.map((part) => [part, between[part]])));
        steps.push(`${device.kept.name} crashes to before it was back: ${back.join(', ')}`);
      }
      await syncAll(a, b);
      for (const each of [a, b]) await load(each);
      await syncAll(a, b);
    };
    for (let step = 1; step <= (LONG ? 80 : 30); step++) {
      const device = random.chance(0.65) ? a : b;
      const here = [...made.keys()].filter((id) => device.tree().get(id));
      const what = random.int(13);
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
      } else if (what === 12) {
        await deleteAndPutBack(device, step);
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
        // A move between lists may be undone in part by records that went back: what was ever
        // in two lists may be in either of them, but it is there.
        for (const tab of [`${id}-t1`, `${id}-t2`]) {
          const at = [...lists].filter((list) => device.in(list).includes(tab));
          expect(at, `${tab} on ${device.kept.name}\n${why}`).toHaveLength(1);
        }
      }
    }
    for (const device of [a, b]) {
      expect(device.lists(), why).toContain(AGAIN);
      const windows = device
        .tree()
        .childrenOf(ROOT_ID)
        .filter((node): node is WindowNode => node.type === 'window' && node.listId === AGAIN);
      for (const name of again) {
        const found = windows.filter((node) => node.name === name && node.children.length === 1);
        expect(found.length, `${name} on ${device.kept.name}\n${why}`).toBeGreaterThan(0);
      }
    }
    const moved = [...made].filter(([, lists]) => lists.size > 1).map(([id]) => id);
    const unmoved = (device: Crashable, list: ListId) =>
      device.in(list).filter((id) => !moved.some((w) => id === w || id.startsWith(`${w}-`)));
    for (const list of [...LISTS, AGAIN]) {
      expect(unmoved(a, list), why).toEqual(unmoved(b, list));
    }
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
