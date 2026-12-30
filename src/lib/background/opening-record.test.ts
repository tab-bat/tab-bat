import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t as texts } from '../i18n';
import { MAIN_LIST, ROOT_ID } from '../tree/types';
import { testBackground } from './test-background';

beforeEach(() => {
  vi.restoreAllMocks();
  fakeBrowser.reset();
});

describe('opening a saved window that cannot be remembered', () => {
  it('is not opened: it stays saved, and that is said and logged', async () => {
    const t = await testBackground();
    await t.commit.inQueue((tree) => {
      tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        ROOT_ID,
      );
      tree.insert(
        {
          id: 'a',
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/a',
          title: 'a',
          pinned: false,
          active: true,
        },
        'w',
      );
    });
    // The session's memory is full: the record of the opening cannot be written.
    vi.spyOn(browser.storage.session, 'set').mockRejectedValue(new Error('QUOTA_BYTES'));
    const create = vi.spyOn(browser.windows, 'create');
    await t.fromView({ type: 'restore', nodeId: 'w' });
    // A stop on the way would bring it back as a new window with every tab twice.
    expect(create).not.toHaveBeenCalled();
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.windowNotRemembered,
    });
    expect(t.logged.map((entry) => entry.kind)).toContain('opening-record-error');
    expect(t.state.sync.tree.get('w')).toMatchObject({ chromeWindowId: null });
  });
});

describe('whether a saved window is being opened', () => {
  const record = { windowNodeId: 'w', tabs: ['a'], loads: 'all' };

  it('from the record in the session, also after the background slept', async () => {
    const t = await testBackground();
    expect(await t.actions.opensWindow()).toBe(false);
    await browser.storage.session.set({ openingWindow: record });
    expect(await t.actions.opensWindow()).toBe(true);
  });

  it('one given up on counts while the browser may still bring it', async () => {
    const t = await testBackground();
    const givenUp = (ago: number) =>
      browser.storage.session.set({
        openingsGivenUp: [{ ...record, givenUpAt: Date.now() - ago }],
      });
    await givenUp(1000);
    expect(await t.actions.opensWindow()).toBe(true);
    await givenUp(10 * 60_000);
    expect(await t.actions.opensWindow()).toBe(false);
  });
});
