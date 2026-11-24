import { beforeAll, describe, expect, it } from 'vitest';
import { createBackup } from '../backup';
import { setLocale } from '../i18n';
import { ROOT_ID, type TreeNode } from '../tree/types';
import {
  decodeEnvelope,
  encodeEnvelope,
  generateKey,
  keyFromCode,
  keyFromPassphrase,
  keyMatches,
  makeKeyCheck,
  SyncError,
  SYNC_VERSION,
} from './format';

beforeAll(() => setLocale('en'));

const machine = { id: 'm1', name: 'Office', browser: 'Chrome', app: '0.26.0' };
const nodes: TreeNode[] = [
  { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] },
  {
    id: 'w',
    type: 'window',
    parentId: ROOT_ID,
    children: ['t'],
    chromeWindowId: null,
    createdAt: 0,
    name: 'Work',
  },
  {
    id: 't',
    type: 'tab',
    parentId: 'w',
    children: [],
    chromeTabId: null,
    url: 'https://a.example',
    title: 'A',
    pinned: false,
    active: true,
  },
] as TreeNode[];

const reason = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return error instanceof SyncError ? error.reason : String(error);
  }
};

describe('sync envelopes', () => {
  it('round-trips a tree, packed', async () => {
    const text = await encodeEnvelope(createBackup(nodes, 5), { kind: 'state', machine, now: 9 });
    const read = await decodeEnvelope(text);
    expect(read.machine).toEqual(machine);
    expect(read.writtenAt).toBe(9);
    expect(read.backup.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w', 't']);
    expect(text).not.toContain('a.example');
  });

  it('encrypts with a recovery code, and needs the right one to read', async () => {
    const { code, key } = await generateKey();
    expect(code).toMatch(/^TBK(-[0-9A-Z]{4}){13}$/);
    const text = await encodeEnvelope(createBackup(nodes), { kind: 'state', machine, key });

    const again = await keyFromCode(code.toLowerCase().replace(/-/g, ' '));
    expect((await decodeEnvelope(text, again)).backup.nodes).toHaveLength(3);
    expect(await reason(decodeEnvelope(text))).toBe('needs-key');
    expect(await reason(decodeEnvelope(text, (await generateKey()).key))).toBe('wrong-key');
    expect(await keyFromCode('TBK-1234')).toBeUndefined();
  });

  it('checks a passphrase against the key check', async () => {
    const salt = new Uint8Array(16).fill(1);
    const key = await keyFromPassphrase('secret', salt, 1000);
    const check = await makeKeyCheck(key, 'passphrase', salt);
    expect(await keyMatches(await keyFromPassphrase('secret', salt, 1000), check)).toBe(true);
    expect(await keyMatches(await keyFromPassphrase('wrong', salt, 1000), check)).toBe(false);
  });

  it('says so when a newer Tab-Bat wrote it, instead of guessing', async () => {
    const text = await encodeEnvelope(createBackup(nodes), { kind: 'state', machine });
    const newer = JSON.stringify({ ...JSON.parse(text), version: SYNC_VERSION + 1 });
    expect(await reason(decodeEnvelope(newer))).toBe('newer');
    expect(await reason(decodeEnvelope('{"format":"something"}'))).toBe('damaged');
  });
});

describe('small sealed texts', () => {
  it('with a key, a text in the clear is refused; without one, it is read', async () => {
    const { openText, sealText } = await import('./format');
    const { key } = await generateKey();
    const plain = await sealText(undefined, '{"theme":"dark"}');
    await expect(openText(key, plain)).rejects.toThrow('wrong-key');
    expect(await openText(undefined, plain)).toBe('{"theme":"dark"}');
    expect(await openText(key, await sealText(key, 'x'))).toBe('x');
  });
});

describe('sealed texts bound to what they are', () => {
  it('a pack of list A does not open as one of list B, nor a secret as a pack', async () => {
    const { openText, sealText } = await import('./format');
    const { key } = await generateKey();
    const pack = await sealText(key, '[1]', 'pack|A|dev|3');
    expect(JSON.parse(pack).v).toBe(2);
    expect(await openText(key, pack, { context: 'pack|A|dev|3' })).toBe('[1]');
    await expect(openText(key, pack, { context: 'pack|B|dev|3' })).rejects.toThrow();
    await expect(openText(key, pack, { context: 'pack|A|dev|4' })).rejects.toThrow();
    await expect(openText(key, pack)).rejects.toThrow();
    const secret = await sealText(key, '{}', 'secret|A');
    await expect(openText(key, secret, { context: 'pack|A|dev|3' })).rejects.toThrow();
  });

  it('texts of format 1 stay readable, with or without a context asked for', async () => {
    const { openText, sealText } = await import('./format');
    const { key } = await generateKey();
    const old = await sealText(key, 'old');
    expect(JSON.parse(old).v).toBe(1);
    expect(await openText(key, old, { context: 'pack|A|dev|1' })).toBe('old');
  });
});
