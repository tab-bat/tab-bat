/**
 * The quiet note on lists that arrive later (decision 0008), through the real background
 * and list sync: two devices share a storage location; what the second one notes.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { deviceId, listId } from '../tree/test-tree';
import { countedPlace, persisted, testBackground } from './test-background';

const DEVICE_A = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };
const DEVICE_B = { id: deviceId('dev-b'), name: 'B', browser: 'Chrome', app: '' };
const A_OWN = listId('a-own');
const B_OWN = listId('b-own');
const LATER = listId('a-later');

beforeEach(() => fakeBrowser.reset());

/** A with its list in the place; B with its own, set up before or not. */
async function devices(setUpBefore: boolean) {
  const place = countedPlace();
  const aKept = persisted('arrived-a', [{ id: A_OWN, name: 'Work', archiveSize: 50 }]);
  aKept.defaultList = A_OWN;
  const bKept = persisted('arrived-b', [{ id: B_OWN, name: 'Home', archiveSize: 50 }]);
  bKept.defaultList = B_OWN;
  if (setUpBefore) bKept.syncStatus = { lastFetch: 1 };
  const a = await testBackground({ persisted: aKept, place, device: DEVICE_A });
  await a.round();
  const b = await testBackground({ persisted: bKept, place, device: DEVICE_B });
  return { a, b, bKept };
}

describe('the quiet note on lists that arrive later', () => {
  it('a list from another device, past the setup: noted by its id; the own list is not', async () => {
    const { a, b, bKept } = await devices(true);
    await b.round();
    expect(bKept.status[A_OWN]).toBe('unloaded');
    expect(bKept.arrived).toEqual([A_OWN]);

    // A list made later on A arrives as well; one made on B is never noted.
    await a.lists.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'create', id: LATER, name: 'Trip', archiveSize: 50 },
    });
    await a.settle();
    await a.round();
    await b.round();
    expect(bKept.arrived).toEqual([A_OWN, LATER]);
    expect(bKept.arrived).not.toContain(B_OWN);

    // Chosen on the settings page: the note goes for that list.
    await b.lists.handleMessage({ type: 'lists-status', listId: A_OWN, status: 'passive' });
    expect(bKept.arrived).toEqual([LATER]);
  });

  it('the setup (no round has read the place yet): arrives not loaded, but no note', async () => {
    const { b, bKept } = await devices(false);
    await b.round();
    expect(bKept.status[A_OWN]).toBe('unloaded');
    expect(bKept.arrived ?? []).toEqual([]);
  });
});
