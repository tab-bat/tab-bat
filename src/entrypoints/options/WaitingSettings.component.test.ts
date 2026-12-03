/**
 * The section "Settings from another device wait for you": the same preview and marks as a
 * settings file, and what "Take over" and "Keep mine" ask the background, per change or all.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { settingsRefused, settingsWaiting } from '@/lib/settings';
import { settingsTimes } from '@/lib/background/settings-sync';
import { expectAnnounced, liveRegions } from '@/test/live-region';
import WaitingSettings from './WaitingSettings.svelte';

const AT = Date.UTC(2026, 5, 1, 12);

let asked: unknown[] = [];

beforeEach(async () => {
  fakeBrowser.reset();
  location.hash = '';
  asked = [];
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation((message: unknown) => {
    asked.push(message);
    // As the background: all that was picked was done.
    return Promise.resolve({ ok: true, value: (message as { picks: unknown[] }).picks.length });
  });
  await fakeBrowser.storage.local.set({ privateClose: 'ask', backupsKept: 20 });
  await settingsWaiting.setValue({
    privateClose: { v: 'discard', t: AT, from: 'Laptop' },
    backupsKept: { v: 3, t: AT - 1000 },
  });
});

afterEach(() => vi.restoreAllMocks());

describe('settings from another device that wait', () => {
  it('shows each change with its mark, device and buttons', async () => {
    render(WaitingSettings);
    await screen.findByRole('heading', { name: /Settings from another device wait for you/ });
    expect(screen.getByText('no question any more before this')).toBeTruthy();
    expect(screen.getByText('smaller: what is beyond it is deleted')).toBeTruthy();
    expect(screen.getByText(/changed on Laptop/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take over privateClose' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take over all' })).toBeTruthy();
  });

  it('“Take over” asks the background for that change, with the time it showed', async () => {
    render(WaitingSettings);
    const button = await screen.findByRole('button', { name: 'Take over privateClose' });
    const regions = liveRegions();
    await fireEvent.click(button);
    await expectAnnounced(regions, 'Taken over.');
    expect(asked).toEqual([{ type: 'settings-take', picks: [{ key: 'privateClose', t: AT }] }]);
  });

  it('“Keep all of mine” asks for every change shown', async () => {
    render(WaitingSettings);
    await fireEvent.click(await screen.findByRole('button', { name: 'Keep all of mine' }));
    await screen.findByText(/2 settings kept/);
    expect(asked).toEqual([
      {
        type: 'settings-keep',
        picks: [
          { key: 'backupsKept', t: AT - 1000 },
          { key: 'privateClose', t: AT },
        ],
      },
    ]);
  });

  it('says what the background did: nothing taken over is not “Taken over.”', async () => {
    vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(() =>
      Promise.resolve({ ok: true, value: 0 }),
    );
    render(WaitingSettings);
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over privateClose' }));
    await screen.findByText(/Nothing taken over/);
    expect(screen.queryByText('Taken over.')).toBeNull();
  });

  it('nothing kept says so too', async () => {
    vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(() =>
      Promise.resolve({ ok: true, value: 0 }),
    );
    render(WaitingSettings);
    await fireEvent.click(await screen.findByRole('button', { name: 'Keep mine for backupsKept' }));
    await screen.findByText(/Nothing kept/);
  });

  it('a background that does not answer says so', async () => {
    vi.spyOn(browser.runtime, 'sendMessage').mockResolvedValue(undefined);
    render(WaitingSettings);
    await fireEvent.click(await screen.findByRole('button', { name: 'Keep mine for backupsKept' }));
    await screen.findByText(/does not answer/);
  });

  it('what is refused, changed here since or in effect already is not shown', async () => {
    await settingsRefused.setValue({ privateClose: AT });
    await settingsTimes.setValue({ backupsKept: AT });
    render(WaitingSettings);
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByRole('heading')).toBeNull();
  });

  describe('the page text search, which needs access to all pages', () => {
    let request: ReturnType<typeof vi.fn>;
    let contains: ReturnType<typeof vi.fn>;
    beforeEach(async () => {
      // As a browser: what a granted request asked for is held from then on.
      let holding = false;
      request = vi.fn(() => {
        holding = true;
        return Promise.resolve(true);
      });
      contains = vi.fn(() => Promise.resolve(holding));
      Object.assign(fakeBrowser.permissions, { request, contains });
      await settingsWaiting.setValue({
        privateClose: { v: 'discard', t: AT, from: 'Laptop' },
        searchPageText: { v: true, t: AT - 2000 },
      });
    });

    it('says before that the browser asks, and asks in the click', async () => {
      render(WaitingSettings);
      await screen.findByText(/the browser asks for the access needed by “Also search/);
      await fireEvent.click(await screen.findByRole('button', { name: 'Take over all' }));
      await screen.findByText(/2 settings taken over/);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.calls[0]![0]).toEqual({
        origins: ['<all_urls>'],
        permissions: ['scripting'],
      });
      expect(asked).toEqual([
        {
          type: 'settings-take',
          picks: [
            { key: 'searchPageText', t: AT - 2000 },
            { key: 'privateClose', t: AT },
          ],
        },
      ]);
    });

    it('refused: it stays waiting and is named, the rest is taken over', async () => {
      request.mockImplementation(() => Promise.resolve(false));
      render(WaitingSettings);
      await fireEvent.click(await screen.findByRole('button', { name: 'Take over all' }));
      await screen.findByText(/Left out, as the browser did not give the access/);
      expect(asked).toEqual([{ type: 'settings-take', picks: [{ key: 'privateClose', t: AT }] }]);
    });

    it('answered as granted, but not held: it stays waiting and is named', async () => {
      contains.mockImplementation(() => Promise.resolve(false));
      render(WaitingSettings);
      await fireEvent.click(await screen.findByRole('button', { name: 'Take over all' }));
      await screen.findByText(/Left out, as the browser did not give the access/);
      expect(request).toHaveBeenCalledTimes(1);
      expect(asked).toEqual([{ type: 'settings-take', picks: [{ key: 'privateClose', t: AT }] }]);
    });

    it('refused alone: nothing is asked of the background', async () => {
      request.mockImplementation(() => Promise.resolve(false));
      render(WaitingSettings);
      await fireEvent.click(
        await screen.findByRole('button', { name: 'Take over searchPageText' }),
      );
      await screen.findByText(/Left out/);
      expect(screen.queryByText(/Nothing taken over/)).toBeNull();
      expect(asked).toEqual([]);
    });

    it('keeping mine asks the browser for nothing', async () => {
      render(WaitingSettings);
      await fireEvent.click(
        await screen.findByRole('button', { name: 'Keep mine for searchPageText' }),
      );
      await screen.findByText(/Kept/);
      expect(request).not.toHaveBeenCalled();
    });
  });

  it('goes when nothing waits any more', async () => {
    render(WaitingSettings);
    await screen.findByRole('heading', { name: /wait for you/ });
    await settingsWaiting.setValue({});
    await vi.waitFor(() => expect(screen.queryByRole('heading')).toBeNull());
  });
});
