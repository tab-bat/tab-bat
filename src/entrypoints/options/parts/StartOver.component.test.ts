/** "Start over": what the question says, and what is said after it, also when it failed. */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { listsSetting, serverSetting } from '@/lib/settings';
import { listId, TestTree } from '@/lib/tree/test-tree';
import { MAIN_LIST } from '@/lib/tree/types';
import { asking } from '@/lib/ui/ask.svelte';
import StartOver from './StartOver.svelte';

vi.mock('@/lib/storage/read', async (original) => {
  const tree = new TestTree();
  tree.window('w', { listId: listId('work') });
  tree.tab('a', 'w');
  return {
    ...(await original<typeof import('@/lib/storage/read')>()),
    readSavedNodes: () => Promise.resolve([...tree.nodes.values()]),
  };
});

beforeEach(async () => {
  fakeBrowser.reset();
  asking.current = undefined;
  await listsSetting.setValue([
    { id: MAIN_LIST, name: '' },
    { id: listId('work'), name: 'Work' },
  ]);
});
afterEach(() => vi.restoreAllMocks());

/** Clicks "Delete all …" and gives the question. */
async function question() {
  render(StartOver);
  await fireEvent.click(screen.getByRole('button', { name: t.options.deleteAll }));
  await waitFor(() => expect(asking.current).toBeDefined());
  return asking.current!;
}
const answers = (send: () => Promise<unknown>) =>
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(send as never);
const status = () => screen.getByRole('status').textContent.trim();

describe('starting over', () => {
  it('says "Deleted" only when the background did', async () => {
    answers(() => Promise.resolve({ ok: true, value: null }));
    (await question()).answer(true);
    await waitFor(() => expect(status()).toBe(t.options.deleted));
  });

  // Was a bug: "Deleted." also when the backup before it had failed.
  it('nothing deleted: the reason instead', async () => {
    answers(() => Promise.resolve({ ok: false, error: 'The backup failed.' }));
    (await question()).answer(true);
    await waitFor(() => expect(status()).toBe('The backup failed.'));
  });

  it('a background that is not there or gives no answer does not leave "Deleting …"', async () => {
    for (const send of [
      () => Promise.reject(new Error('Receiving end does not exist')),
      () => Promise.resolve(undefined),
    ]) {
      answers(send);
      const asked = await question();
      asked.answer(true);
      await waitFor(() => expect(status()).toBe(t.options.clearNoAnswer));
      document.body.innerHTML = '';
      asking.current = undefined;
    }
  });

  it('one that never answers: said after a while', async () => {
    answers(() => new Promise(() => undefined));
    const asked = await question();
    vi.useFakeTimers();
    asked.answer(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(status()).toBe(t.options.deleting);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(status()).toBe(t.options.clearNoAnswer);
    vi.useRealTimers();
  });

  it('with a storage location, the question names the lists that go on the other devices too', async () => {
    expect((await question()).text).not.toContain('other devices');
    asking.current!.answer(false);
    document.body.innerHTML = '';
    asking.current = undefined;
    // Switched off counts too: it gets the change once it is on again.
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: false },
    });
    const { text } = await question();
    expect(text).toContain('other devices, in the list: “Work”');
    expect(text).not.toContain('My list');
  });
});
