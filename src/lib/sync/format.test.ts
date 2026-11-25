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
  toBase64,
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

  it('who wrote it, when and what kind are bound to the encrypted envelope', async () => {
    const { key } = await generateKey();
    const text = await encodeEnvelope(createBackup(nodes), {
      kind: 'backup',
      machine,
      key,
      now: 9,
    });
    const envelope = JSON.parse(text);
    expect(envelope.version).toBe(2);
    const changed = [
      { ...envelope, writtenAt: 10 },
      { ...envelope, kind: 'state' },
      { ...envelope, machine: { ...machine, id: 'someone-else' } },
      { ...envelope, machine: { ...machine, name: 'Other' } },
    ];
    for (const other of changed) {
      expect(await reason(decodeEnvelope(JSON.stringify(other), key))).toBe('wrong-key');
    }
    // Its ciphertext does not open as a sealed text either, which has the same build.
    const { openText } = await import('./format');
    const asText = JSON.stringify({ v: 1, iv: envelope.iv, d: envelope.data });
    await expect(openText(key, asText)).rejects.toThrow('wrong-key');
  });

  it('envelopes of version 1 (before 0.48.12, not bound) are refused as an old backup', async () => {
    const { key } = await generateKey();
    const { gzipText } = await import('./format');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        await gzipText(JSON.stringify(createBackup(nodes))),
      ),
    );
    const old = JSON.stringify({
      format: 'tab-bat-sync',
      version: 1,
      kind: 'backup',
      machine,
      writtenAt: 9,
      encryption: 'aes-gcm',
      iv: toBase64(iv),
      data: toBase64(data),
    });
    const error = await decodeEnvelope(old, key).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: 'old-format' });
    expect((error as Error).message).toMatch(/older than 0\.48\.12.*new backup/);
    // Not even opened: refused before the key is used.
    expect(await reason(decodeEnvelope(old))).toBe('old-format');
  });

  it('an old backup inside a current envelope is refused as old, a newer one as newer', async () => {
    const old = await encodeEnvelope(
      { ...createBackup(nodes), version: 1 },
      { kind: 'backup', machine },
    );
    expect(await reason(decodeEnvelope(old))).toBe('old-format');
    const newer = await encodeEnvelope(
      { ...createBackup(nodes), version: 3 },
      { kind: 'backup', machine },
    );
    expect(await reason(decodeEnvelope(newer))).toBe('newer');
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

  it('encrypted texts of format 1 are refused where a context is asked for', async () => {
    const { openText, sealText } = await import('./format');
    const { key } = await generateKey();
    const { key: other } = await generateKey();
    const old = await sealText(key, 'old');
    expect(JSON.parse(old).v).toBe(1);
    // The key fits, the form is old: refused, and said so (the caller writes it anew).
    await expect(openText(key, old, { context: 'pack|A|dev|1' })).rejects.toMatchObject({
      reason: 'old-format',
    });
    // Another key: as for any other text.
    await expect(openText(other, old, { context: 'pack|A|dev|1' })).rejects.toMatchObject({
      reason: 'wrong-key',
    });
    // In a backup too (decision 0072); without a context asked for, it still opens.
    await expect(openText(key, old, { context: 'backup|A' })).rejects.toMatchObject({
      reason: 'old-format',
    });
    expect(await openText(key, old)).toBe('old');
    // Not encrypted (no key set): no binding to refuse.
    const plain = await sealText(undefined, 'plain');
    expect(await openText(undefined, plain, { context: 'pack|A|dev|1' })).toBe('plain');
  });
});
