/**
 * The settings page: its pages by the hash, the sync switch at a section's heading
 * and the ticks under "Also sync these settings" changing the same choice, and no sync or
 * device marks while no storage location is set up.
 */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { settingsSyncConfig } from '@/lib/background/settings-sync';
import { BIG_TREE_SIZES } from '@/lib/dev-menu';
import { t } from '@/lib/i18n';
import {
  containerOfferAnsweredSetting,
  devMenuSetting,
  newsPendingSetting,
  serverSetting,
} from '@/lib/settings';
import App from './App.svelte';

const SYNC_SWITCH = 'Sync the settings of this section';

const pageShown = (page: string) =>
  !document.querySelector<HTMLElement>(`[data-page="${page}"]`)!.hidden;

function section(id: string): HTMLElement {
  return document.getElementById(id)!;
}

describe('the settings page', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.0.0',
    });
    vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(true as never);
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([
      { name: 'quick-list', shortcut: 'Ctrl+Shift+Y' },
    ] as never);
    vi.spyOn(fakeBrowser.runtime, 'getPlatformInfo').mockResolvedValue({
      os: 'win',
      arch: 'x86-64',
    } as never);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
    const event = { addListener: () => undefined, removeListener: () => undefined };
    Object.assign(fakeBrowser.permissions, {
      onAdded: event,
      onRemoved: event,
      contains: () => Promise.resolve(false),
    });
    location.hash = '';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows the page of the hash, and of a section linked to', async () => {
    location.hash = '#data';
    render(App);
    expect(pageShown('data')).toBe(true);
    expect(pageShown('settings')).toBe(false);
    location.hash = '#labs';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(pageShown('advanced')).toBe(true));
    expect(pageShown('data')).toBe(false);
    // Without an experiment, no Labs: neither its section nor a part to reset.
    expect(document.getElementById('labs')).toBeNull();
    expect(section('reset-settings').textContent).not.toContain('Labs');
    // The navigation says which page is shown.
    const nav = screen.getByRole('navigation');
    expect(within(nav).getByRole('link', { name: 'Advanced' }).getAttribute('aria-current')).toBe(
      'page',
    );
    // The shortcuts page, last.
    location.hash = '#shortcuts';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(pageShown('shortcuts')).toBe(true));
    // "What is new" after it.
    location.hash = '#news';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(pageShown('news')).toBe(true));
    expect(within(nav).getByRole('link', { name: t.options.pages.news }).getAttribute('href')).toBe(
      '#news',
    );
  });

  it('seven clicks on the version open the developer menu, counted down; it stays until hidden', async () => {
    render(App);
    const nav = screen.getByRole('navigation');
    expect(within(nav).queryByRole('link', { name: t.devMenu.page })).toBeNull();
    // Its hash shows the first page while it is hidden.
    location.hash = '#developer';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(pageShown('settings')).toBe(true));
    expect(document.querySelector('[data-page="developer"]')).toBeNull();

    const version = screen.getByRole('button', { name: '1.0.0' });
    const note = () => document.querySelector('.version-note')!.textContent;
    expect(document.querySelector('.version-note')!.getAttribute('role')).toBe('status');
    for (let i = 1; i <= 6; i++) await fireEvent.click(version);
    expect(note()).toBe(t.devMenu.clicksLeft(1));
    expect(await devMenuSetting.getValue()).toBe(false);
    await fireEvent.click(version);
    expect(note()).toBe(t.devMenu.opened);
    await vi.waitFor(async () => expect(await devMenuSetting.getValue()).toBe(true));
    await vi.waitFor(() => expect(pageShown('developer')).toBe(true));
    // Last, after "What is new".
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['#settings', '#data', '#advanced', '#shortcuts', '#news', '#developer']);
    // No experiment: said so.
    expect(section('dev-labs').textContent).toContain(t.devMenu.labsNone);
    await fireEvent.click(version);
    expect(note()).toBe(t.devMenu.already);

    // Hidden again in the menu itself: gone from the navigation, the first page shows.
    await fireEvent.click(screen.getByRole('button', { name: t.devMenu.hide }));
    await vi.waitFor(() => expect(pageShown('settings')).toBe(true));
    await vi.waitFor(() =>
      expect(within(nav).queryByRole('link', { name: t.devMenu.page })).toBeNull(),
    );
    expect(await devMenuSetting.getValue()).toBe(false);
  });

  it('the developer menu sets the line of what is new for a range, and asks before filling a list', async () => {
    await devMenuSetting.setValue(true);
    location.hash = '#developer';
    render(App);
    await vi.waitFor(() => expect(pageShown('developer')).toBe(true));
    const news = section('dev-news');
    expect(news.textContent).toContain(t.devMenu.newsNothingWaiting);
    await fireEvent.click(within(news).getByRole('button', { name: t.devMenu.newsShow }));
    // Up to the newest milestone with news, whichever that is by now.
    const newest = Object.keys(t.news.milestones)
      .map((m) => m.split('.').map(Number))
      .sort((a, b) => b[0]! - a[0]! || b[1]! - a[1]!)[0]!
      .join('.');
    await vi.waitFor(async () => expect(await newsPendingSetting.getValue()).toBe(`1.0>${newest}`));
    await vi.waitFor(() =>
      expect(news.textContent).toContain(t.devMenu.newsWaiting('1.0', newest)),
    );
    await fireEvent.click(within(news).getByRole('button', { name: t.devMenu.newsClear }));
    await vi.waitFor(async () => expect(await newsPendingSetting.getValue()).toBeNull());

    // Hints once more: the flags that keep them away go.
    await containerOfferAnsweredSetting.setValue(true);
    await fireEvent.click(screen.getByRole('button', { name: t.devMenu.hintsAgain }));
    await vi.waitFor(async () =>
      expect(await containerOfferAnsweredSetting.getValue()).toBe(false),
    );

    // Filling a test list asks first; "Cancel" sends nothing.
    const send = vi.mocked(fakeBrowser.runtime.sendMessage);
    send.mockClear();
    const { windows, tabs } = BIG_TREE_SIZES.small;
    await fireEvent.click(
      within(section('dev-big-tree')).getByRole('button', {
        name: t.devMenu.bigFill(windows, tabs),
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: t.devMenu.bigFillTitle,
      hidden: true,
    });
    await fireEvent.click(
      within(dialog).getByRole('button', { name: t.common.cancel, hidden: true }),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('names the key bound here in a hint, and links to the shortcuts', async () => {
    render(App);
    location.hash = '#window';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() =>
      expect(section('window').textContent).toContain('Ctrl+Shift+Y opens Tab-Bat'),
    );
    expect(
      within(section('window')).getByRole('link', { name: 'Keyboard shortcuts' }),
    ).toBeTruthy();
  });

  it('shows no sync switch and no device mark without a storage location', async () => {
    location.hash = '#also-sync';
    render(App);
    await screen.findByRole('checkbox', { name: 'Search' });
    expect(screen.queryAllByRole('button', { name: SYNC_SWITCH, hidden: true })).toEqual([]);
    expect(screen.queryAllByRole('button', { name: /This device only/, hidden: true })).toEqual([]);
  });

  it('a section’s sync switch and the ticks change the same choice', async () => {
    await serverSetting.setValue({
      server: { url: 'https://tabs.example.org', token: 'token', enabled: true },
    });
    await settingsSyncConfig.setValue({ own: true, groups: ['clicking'] });
    location.hash = '#also-sync';
    render(App);
    const toggle = await within(section('search')).findByRole('button', {
      name: SYNC_SWITCH,
      hidden: true,
    });
    const tick = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Search' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(tick.checked).toBe(false);

    await fireEvent.click(toggle);
    await vi.waitFor(async () =>
      expect((await settingsSyncConfig.getValue()).groups).toEqual(['clicking', 'search']),
    );
    await vi.waitFor(() => expect(tick.checked).toBe(true));
    expect(toggle.getAttribute('aria-pressed')).toBe('true');

    tick.checked = false;
    await fireEvent.change(tick);
    await vi.waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('false'));
    expect((await settingsSyncConfig.getValue()).groups).toEqual(['clicking']);
    // A device-only section says so at its heading.
    expect(
      within(section('this-device')).getAllByRole('button', { name: /This device only/ }),
    ).toHaveLength(1);
  });

  it('the whole heading row opens a section; its icons only do their own thing', async () => {
    await serverSetting.setValue({
      server: { url: 'https://tabs.example.org', token: 'token', enabled: true },
    });
    location.hash = '#data';
    render(App);
    const title = (id: string) => section(id).querySelector('button.title')!;
    const expanded = (id: string) => title(id).getAttribute('aria-expanded');

    // A heading with the device icon: a click beside the title opens and shuts it.
    const icon = await within(section('this-device')).findByRole('button', {
      name: /This device only/,
    });
    expect(expanded('this-device')).toBe('false');
    await fireEvent.click(section('this-device').querySelector('.heading')!);
    expect(expanded('this-device')).toBe('true');
    await fireEvent.click(section('this-device').querySelector('.head')!);
    expect(expanded('this-device')).toBe('false');
    // The icon itself does not.
    await fireEvent.click(icon);
    expect(expanded('this-device')).toBe('false');

    // A heading with the sync switch: the switch switches, the section stays as it is.
    const toggle = await within(section('backups-local')).findByRole('button', {
      name: SYNC_SWITCH,
    });
    const before = expanded('backups-local');
    await fireEvent.click(toggle);
    await vi.waitFor(async () =>
      expect((await settingsSyncConfig.getValue()).groups).toContain('backups'),
    );
    expect(expanded('backups-local')).toBe(before);
    await fireEvent.click(section('backups-local').querySelector('.head')!);
    expect(expanded('backups-local')).not.toBe(before);
  });
});
