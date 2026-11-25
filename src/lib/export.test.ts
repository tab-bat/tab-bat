import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { createBackup } from './backup';
import { exportFromBackground, leftOutOfExport } from './export';
import { listsSetting } from './settings';
import { listId } from './tree/test-tree';
import { ROOT_ID } from './tree/types';

const backup = createBackup([{ id: ROOT_ID, type: 'root', parentId: null, children: [] }], 1);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Runs the export with the waits between tries passed at once. */
async function exportNow(): Promise<unknown> {
  vi.useFakeTimers();
  const result = exportFromBackground();
  await vi.runAllTimersAsync();
  return result;
}

/** The background answers each try with the next reply, the last one for good; an error is no answer. */
function background(...replies: unknown[]) {
  return vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((() => {
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  }) as never);
}

const notThere = new Error('Receiving end does not exist');

describe('the export', () => {
  it('counts the private lists it leaves out', async () => {
    await listsSetting.setValue([
      { id: listId('main'), name: 'Main' },
      { id: listId('locked'), name: 'Locked', private: true },
    ]);
    expect(await leftOutOfExport(backup)).toBe(1);
    await listsSetting.removeValue();
  });

  it('gives what the background answers', async () => {
    background({ ok: true, value: backup });
    expect(await exportNow()).toEqual(backup);
  });

  it('tries again when the background is not there yet', async () => {
    background(notThere, { ok: true, value: backup });
    expect(await exportNow()).toEqual(backup);
  });

  it('gives nothing without an answer: no file, never one made from something else', async () => {
    const send = background(notThere);
    expect(await exportNow()).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('gives nothing when the background says it failed', async () => {
    background({ ok: false, error: 'busy' });
    expect(await exportNow()).toBeUndefined();
  });

  // The views once fell back to their own nodes (private windows and lists in the clear)
  // when the background did not answer. A backup made in a view is such a fallback.
  it('no view makes a backup of its own', () => {
    const views = readdirSync('src/entrypoints', { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.(svelte|ts)$/.test(file) && !file.endsWith('.test.ts'),
    );
    expect(views.length).toBeGreaterThan(10);
    for (const file of views) {
      const source = readFileSync(join('src/entrypoints', file), 'utf8');
      expect(source, file).not.toMatch(/\bcreateBackup\s*\(/);
    }
  });
});
