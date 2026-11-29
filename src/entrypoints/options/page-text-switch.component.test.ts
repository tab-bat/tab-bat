/**
 * The switch "Also search the text of pages" on the settings page, switched off with a
 * storage location set up: it is saved at once, whatever the browser answers to the
 * question for the location's own access (a question that stays open, a call it refuses
 * before it returns a promise, as Chrome does for a Svelte state proxy).
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { types } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { searchPageTextSetting, serverSetting } from '@/lib/settings';
import type { AccessRequest } from '@/lib/permissions';
import App from './App.svelte';

const SERVER = 'https://tabs.example.org';

/** The browser's permissions, as Chrome checks what it is given. */
function permissions(answer: () => Promise<boolean>) {
  const asked: AccessRequest[] = [];
  const removed: AccessRequest[] = [];
  const plain = (access: AccessRequest) =>
    Object.values(access).every((list) => Array.isArray(list) && !types.isProxy(list));
  const event = { addListener: () => undefined, removeListener: () => undefined };
  Object.assign(fakeBrowser.permissions, {
    onAdded: event,
    onRemoved: event,
    contains: () => Promise.resolve(true),
    getAll: () => Promise.resolve({ origins: ['<all_urls>'], permissions: ['scripting'] }),
    request: (access: AccessRequest) => {
      // Chrome: anything but a plain array throws at once, outside any promise.
      if (!plain(access)) throw new TypeError('Invalid type: expected array, found object.');
      asked.push(access);
      return answer();
    },
    remove: (access: AccessRequest) => {
      removed.push(access);
      return Promise.resolve(true);
    },
  });
  return { asked, removed };
}

async function switchOff() {
  // Linked to, the section is open.
  location.hash = '#search';
  render(App);
  const box = await screen.findByRole<HTMLInputElement>('checkbox', {
    name: /Also search the text of pages/,
  });
  await vi.waitFor(() => expect(box.checked).toBe(true));
  // The page knows the server's address before the click.
  await new Promise((done) => setTimeout(done, 50));
  box.checked = false;
  await fireEvent.change(box);
  return box;
}

describe('switching the page search off, with a storage location', () => {
  beforeEach(async () => {
    fakeBrowser.reset();
    // What the page reads besides the switch.
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.0.0',
    });
    vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(false as never);
    // The typing knows only the callback forms of these.
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(fakeBrowser.runtime, 'getPlatformInfo').mockResolvedValue({
      os: 'win',
      arch: 'x86-64',
    } as never);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
    await searchPageTextSetting.setValue(true);
    await serverSetting.setValue({ server: { url: SERVER, token: 'token', enabled: true } });
  });
  afterEach(() => vi.restoreAllMocks());

  it('is saved, and the location keeps its access; all pages go back', async () => {
    const { asked, removed } = permissions(() => Promise.resolve(true));
    await switchOff();
    await vi.waitFor(async () => expect(await searchPageTextSetting.getValue()).toBe(false));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(asked).toEqual([{ origins: [`${SERVER}/*`] }]);
    await vi.waitFor(() =>
      expect(removed).toEqual([{ origins: ['<all_urls>'], permissions: ['scripting'] }]),
    );
  });

  it('is saved while the browser’s question stays open', async () => {
    permissions(() => new Promise<boolean>(() => undefined));
    await switchOff();
    await vi.waitFor(async () => expect(await searchPageTextSetting.getValue()).toBe(false));
  });
});
