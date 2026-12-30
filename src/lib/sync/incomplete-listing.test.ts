/**
 * What follows from a WebDAV answer that is no complete listing (a page of a login, an
 * answer cut off): the folder counts as not read, so nothing is taken as empty, done, one's
 * own or not there, and nothing is deleted or written over because of it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanLocationBackups } from '../background/backup-cleanup';
import { webdavPlace } from '../background/test-places';
import { deviceId, listId } from '../tree/test-tree';
import { moveOwnAside, onlyOwnFiles } from './connect';
import type { OwnMachine } from './format';
import { listLocationBackups } from './location-backups';

const SELF = deviceId('dev-self');
const OTHER = deviceId('dev-other');
const LIST = listId('plans');
const pack = (seq: number) => `${String(seq).padStart(10, '0')}.json`;

type Damage = (response: Response) => Promise<Response>;
const DAMAGE: Record<string, Damage> = {
  'another status': async (response) => new Response(await response.text(), { status: 200 }),
  'a web page': async () => new Response('<html>Please log in</html>', { status: 200 }),
  'cut off after its first entry': async (response) => {
    const xml = await response.text();
    return new Response(xml.slice(0, xml.indexOf('</d:response>') + 13), { status: 207 });
  },
};

/** A WebDAV place holding `files`, whose listings are damaged (of folders ending in `only`). */
function damagedPlace(files: Record<string, string>, damage: Damage, only = '') {
  const place = webdavPlace();
  for (const [path, text] of Object.entries(files)) place.files.files.set(`Tab-Bat/${path}`, text);
  place.connect();
  const whole = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const response = await whole(url, init);
    const hit = init.method === 'PROPFIND' && url.replace(/\/$/, '').endsWith(only);
    return hit && response.status === 207 ? damage(response) : response;
  });
  const before = new Map(place.files.files);
  const unchanged = () => expect(place.files.files).toEqual(before);
  return { ...place, unchanged };
}

describe.each(Object.entries(DAMAGE))('a listing answered with %s', (_, damage) => {
  afterEach(() => vi.unstubAllGlobals());

  const REFUSED = 'listing-incomplete';

  it("a list's packs: not read, not counted, none deleted, none written over", async () => {
    const events = `lists/${LIST}/events/${OTHER}`;
    const files = Object.fromEntries(
      [1, 2, 3].map((seq) => [`${events}/${pack(seq)}`, JSON.stringify({ seq })]),
    );
    const { log, unchanged } = damagedPlace(files, damage);
    await expect(log.read(LIST, {})).rejects.toThrow(REFUSED);
    await expect(log.lastSeq(LIST, OTHER)).rejects.toThrow(REFUSED);
    await log.prune(LIST, { [OTHER]: 3 });
    await expect(log.append(LIST, OTHER, [{ seq: 2, data: '{"new":1}' }])).rejects.toThrow(REFUSED);
    unchanged();
  });

  it.each(['', 'backups', SELF])(
    'the clean-up of backups does not call the place done (folder "%s")',
    async (only) => {
      const files = { [`backups/${SELF}/1970-01-02T00-00-00-000Z.json`]: '{}' };
      const { store, unchanged } = damagedPlace(files, damage, only);
      const done = await cleanLocationBackups({
        locations: [{ place: 'webdav', store }],
        self: SELF,
        key: undefined,
        encrypted: false,
        machine: { id: SELF } as OwnMachine,
        edit: () => undefined,
      });
      expect(done).toEqual({ changed: 0, failed: 0, notReached: [{ place: 'webdav' }], done: [] });
      unchanged();
    },
  );

  it('the list of backups shows the error, not "none"', async () => {
    const { store } = damagedPlace({ [`backups/${SELF}/x.json`]: '{}' }, damage);
    const shown = await listLocationBackups([{ place: 'webdav', store }], {
      self: SELF,
      names: new Map(),
    });
    expect(shown).toEqual([{ place: 'webdav', error: REFUSED, devices: [] }]);
  });

  it.each(['', 'lists', 'devices', 'backups'])(
    'connecting never takes the place for one with only own files (folder "%s")',
    async (only) => {
      const files = {
        [`${only || 'lists'}/${OTHER}/x.json`]: '{}',
      };
      const { store, unchanged } = damagedPlace(files, damage, only);
      await expect(onlyOwnFiles(store, '', SELF)).rejects.toThrow(REFUSED);
      unchanged();
    },
  );

  it('nothing is moved aside', async () => {
    const { store, unchanged } = damagedPlace({ 'devices/x.json': '{}' }, damage);
    await expect(moveOwnAside(store, '', SELF, 1000)).rejects.toThrow(REFUSED);
    unchanged();
  });
});

describe('a folder that is not there (404)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is empty: a new place can be read, connected and cleaned', async () => {
    const { log, store } = damagedPlace({}, async (response) => response);
    expect(await log.read(LIST, {})).toEqual({ packs: [], cursor: {} });
    expect(await log.lastSeq(LIST, SELF)).toBe(0);
    expect(await onlyOwnFiles(store, '', SELF)).toBe(true);
    const done = await cleanLocationBackups({
      locations: [{ place: 'webdav', store }],
      self: SELF,
      key: undefined,
      encrypted: false,
      machine: { id: SELF } as OwnMachine,
      edit: () => undefined,
    });
    expect(done.done).toEqual(['webdav']);
  });
});
