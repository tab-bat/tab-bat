/**
 * The search across all settings pages: what it finds is what the pages show, with nothing
 * left out and nothing that leads nowhere; a match opens its page and section and takes the
 * focus; the keys, what a screen reader hears, and that nothing typed is kept.
 */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLocale, t } from '@/lib/i18n';
import { LOCALES } from '@/lib/i18n/locale';
import { settingsSynonyms } from '@/lib/i18n/settings-synonyms';
import { PORTABLE_GROUP_IDS } from '@/lib/portable-settings';
import { resetKeysOf } from '@/lib/section-reset';
import {
  devMenuSetting,
  downloadBackupSetting,
  listsSetting,
  serverSetting,
  type ResettableKey,
} from '@/lib/settings';
import { findSettings } from '@/lib/settings-search';
import { listId } from '@/lib/tree/test-tree';
import { MAIN_LIST } from '@/lib/tree/types';
import App from '../App.svelte';
import { settingName } from '../setting-labels';
import { readSettings } from './read-settings';

const SECRET = listId('list-secret');

const pageShown = (page: string) =>
  document.querySelector<HTMLElement>(`[data-page="${page}"]`)!.closest('[hidden]') === null;
const section = (id: string) => document.getElementById(id)!;
// Not by role: that asks every element of the long pages, each time.
const field = () => document.querySelector<HTMLInputElement>('[role="search"] input')!;
const options = () => [...document.querySelectorAll<HTMLElement>('.matches [role="option"]')];
const names = () => options().map((option) => option.querySelector('.name')!.textContent);
const status = () => document.querySelector('.matches .status')!;
const marked = () => document.getElementById(field().getAttribute('aria-activedescendant') ?? '');
/** What the search reads, as the pages are now (searching, so that it is all there). */
const read = () => readSettings(document);

async function type(query: string) {
  await fireEvent.input(field(), { target: { value: query } });
}
const press = (key: string) => fireEvent.keyDown(field(), { key });

/** The event of a changed address comes after the script that changed it. */
const hashFollowed = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The pages are long: with every file running at once, a step can take its time. */
const SLOW = 60_000;
const eventually = <T>(check: () => T | Promise<T>) => vi.waitFor(check, { timeout: SLOW / 4 });

/** Everything loaded (the parts read their settings first): nothing more comes. */
async function settled() {
  for (let before = -1, now = read().length; now !== before; now = read().length) {
    before = now;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('the search in the settings', { timeout: SLOW }, () => {
  beforeEach(async () => {
    fakeBrowser.reset();
    localStorage.clear();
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
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const event = { addListener: () => undefined, removeListener: () => undefined };
    Object.assign(fakeBrowser.permissions, {
      onAdded: event,
      onRemoved: event,
      contains: () => Promise.resolve(false),
    });
    location.hash = '';
    await hashFollowed();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setLocale('en');
    location.hash = '';
  });

  /** Everything a user may have: lists, one private, a storage location, the developer menu. */
  async function everything() {
    await listsSetting.setValue([
      { id: MAIN_LIST, name: 'Main' },
      { id: SECRET, name: 'Surprise party', private: true },
    ]);
    await serverSetting.setValue({
      server: { url: 'https://tabs.example.org', token: 'token', enabled: true },
    });
    await downloadBackupSetting.setValue('daily');
    await devMenuSetting.setValue(true);
  }

  it('a match on another page opens it, expands its section and focuses the setting', async () => {
    render(App);
    expect(section('backups-local').querySelector('.body')).toBeNull();
    await type(t.options.keepBackupsLabel);
    await eventually(() => expect(names()[0]).toBe(t.options.keepBackupsLabel));
    expect(pageShown('settings')).toBe(false);
    await press('Enter');
    await eventually(() => expect(pageShown('data')).toBe(true));
    const title = section('backups-local').querySelector('button.title')!;
    expect(title.getAttribute('aria-expanded')).toBe('true');
    await eventually(() =>
      expect(document.activeElement?.matches('input[type="number"]')).toBe(true),
    );
    expect(section('backups-local').contains(document.activeElement)).toBe(true);
    expect(document.activeElement!.closest('[hidden]')).toBeNull();
    expect(location.hash).toBe('#data');
    expect(field().value).toBe('');
    // The other sections are shut as before, with nothing left of them in the page.
    expect(section('export').querySelector('.body')).toBeNull();
  });

  it('a section inside another, and a setting folded away, open with all around them', async () => {
    render(App);
    await type(t.options.transferSaveFile);
    await eventually(() => expect(names()).toContain(t.options.transferSaveFile));
    await press('Enter');
    await eventually(() =>
      expect(document.activeElement?.textContent).toBe(t.options.transferSaveFile),
    );
    expect(document.activeElement!.closest('[hidden]')).toBeNull();
    expect(section('transfer-out').closest('.body')!.id).toBe('section-take-along');
    await hashFollowed();

    await type(t.options.moreColors);
    await eventually(() => expect(names()).toContain(t.options.moreColors));
    await fireEvent.click(options()[0]!);
    await eventually(() =>
      expect(section('appearance').querySelector<HTMLDetailsElement>('details.more')?.open).toBe(
        true,
      ),
    );
    expect(section('appearance').contains(document.activeElement)).toBe(true);
  });

  it('arrow keys move through the matches and around, Enter opens the marked one', async () => {
    render(App);
    field().focus();
    await type('backup');
    await settled();
    const all = names();
    expect(all.length).toBeGreaterThan(2);
    expect(marked()).toBe(options()[0]);
    await press('ArrowDown');
    expect(marked()).toBe(options()[1]);
    expect(options()[1]!.getAttribute('aria-selected')).toBe('true');
    await press('ArrowUp');
    await press('ArrowUp');
    expect(marked()).toBe(options().at(-1));
    expect(document.activeElement).toBe(field());
    // Another word starts at the first again.
    await type('backups');
    expect(marked()).toBe(options()[0]);
  });

  it('says the number of matches or that there are none, in a region always there', async () => {
    render(App);
    expect(status().getAttribute('role')).toBe('status');
    expect(screen.getByRole('combobox', { name: t.settingsSearch.label })).toBe(field());
    expect(status().textContent!.trim()).toBe('');
    await type('animations');
    await eventually(() =>
      expect(status().textContent!.trim()).toBe(t.settingsSearch.count(options().length)),
    );
    expect(field().getAttribute('aria-expanded')).toBe('true');
    await type('elephant');
    expect(status().textContent!.trim()).toBe(t.settingsSearch.none);
    expect(field().getAttribute('aria-expanded')).toBe('false');
    expect(field().hasAttribute('aria-activedescendant')).toBe(false);
    await press('Enter');
    expect(field().value).toBe('elephant');
  });

  it('Esc and the ✕ clear it and show the page again, the focus in the field', async () => {
    location.hash = '#data';
    render(App);
    field().focus();
    await type('colors');
    expect(pageShown('data')).toBe(false);
    await press('Escape');
    expect(field().value).toBe('');
    expect(pageShown('data')).toBe(true);
    expect(status().textContent!.trim()).toBe('');
    expect(document.activeElement).toBe(field());
    await type('colors');
    await fireEvent.click(screen.getByRole('button', { name: t.settingsSearch.clear }));
    expect(pageShown('data')).toBe(true);
    expect(document.activeElement).toBe(field());
  });

  it('keys of an input method are its own', async () => {
    render(App);
    await type('colors');
    await fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
    await fireEvent.keyDown(field(), { key: 'Escape', isComposing: true });
    expect(field().value).toBe('colors');
  });

  it('a link in the navigation shows its page instead of the matches, also the same one', async () => {
    render(App);
    await type('colors');
    expect(pageShown('settings')).toBe(false);
    await fireEvent.click(screen.getByRole('link', { name: t.options.pages.settings }));
    expect(pageShown('settings')).toBe(true);
    await type('colors');
    location.hash = '#news';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await eventually(() => expect(pageShown('news')).toBe(true));
    expect(field().value).toBe('');
  });

  it('nothing typed is kept: not in storage, not in a message, not in the address', async () => {
    render(App);
    await tick();
    const send = vi.mocked(fakeBrowser.runtime.sendMessage);
    const log = vi.spyOn(console, 'log');
    await type('zebra colors');
    await type('colors');
    await settled();
    await press('Enter');
    await settled();
    const kept = JSON.stringify([
      await fakeBrowser.storage.local.get(),
      await fakeBrowser.storage.session.get(),
      { ...localStorage },
      { ...sessionStorage },
      send.mock.calls,
      log.mock.calls,
      location.href,
    ]);
    expect(kept).not.toContain('zebra');
    // Also not which section a match opened, as with a link to it.
    expect(localStorage.length).toBe(0);
  });

  it('a setting that shows only with another one is found while it shows', async () => {
    render(App);
    await type(t.options.downloadBackupKeep);
    await settled();
    expect(names()).not.toContain(t.options.downloadBackupKeep);
    await downloadBackupSetting.setValue('daily');
    await eventually(() => expect(names()).toContain(t.options.downloadBackupKeep));
  });

  it('what is not possible here is not offered: containers in Chrome, the hidden menu', async () => {
    render(App);
    await type('containers');
    await settled();
    expect(read().some(({ label }) => label === t.options.containers)).toBe(false);
    expect(read().some(({ page }) => page === 'developer')).toBe(false);
  });

  it('finds no names of lists and no keys, only what the settings are called', async () => {
    await everything();
    render(App);
    await type('surprise');
    await settled();
    expect(options()).toEqual([]);
  });

  it('"More …" of a list: each thing in it is found, and leads to its button', async () => {
    await everything();
    render(App);
    await type('x');
    await settled();
    const behind = read().filter(({ place }) => place.at(-1) === t.options.listMore);
    await press('Escape');
    location.hash = '#lists';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await hashFollowed();
    const inPanels = new Set<string>();
    for (const name of ['Main', 'Surprise party']) {
      const row = await eventually(() => within(section('lists')).getByText(name).closest('li')!);
      const more = within(row).getByRole('button', { name: t.options.listMore });
      await fireEvent.click(more);
      const panel = [...section('lists').querySelectorAll('li.panel')].find((li) =>
        li.querySelector('fieldset'),
      )!;
      for (const item of panel.querySelectorAll(
        'legend, .buttons button, .open-privately > span',
      )) {
        inPanels.add(item.firstChild!.textContent!.trim());
      }
      await fireEvent.click(more);
    }
    expect(inPanels.size).toBeGreaterThan(8);
    expect(new Set(behind.map(({ label }) => label))).toEqual(inPanels);

    await type(t.options.listArchiveLegend);
    await eventually(() => expect(names()[0]).toBe(t.options.listArchiveLegend));
    await press('Enter');
    await eventually(() =>
      expect(document.activeElement?.textContent?.trim()).toBe(t.options.listMore),
    );
  });

  describe.each(LOCALES)('complete (%s)', (language) => {
    /** Settings without a name of their own on the pages, and why. */
    const NOT_ON_A_PAGE: Partial<Record<ResettableKey, string>> = {
      quickSort: 'chosen in the quick list itself',
      searchMode: 'chosen beside the tree’s search',
      themeColors: 'the colors below "More colors", each by its own name',
    };

    it('every setting the pages can set back is found by its name', async () => {
      setLocale(language);
      await everything();
      render(App);
      await type('x');
      await settled();
      const settings = read();
      const missing = resetKeysOf(PORTABLE_GROUP_IDS).filter((key) => {
        const found = findSettings(settings, settingName(key));
        return !found.some(({ index }) => settings[index]!.label === settingName(key));
      });
      expect(missing.toSorted()).toEqual(Object.keys(NOT_ON_A_PAGE).toSorted());
    });

    it('every control on the pages belongs to something the search finds', async () => {
      setLocale(language);
      await everything();
      render(App);
      await type('x');
      await settled();
      const settings = read();
      const texts = new Set(settings.flatMap(({ label, details }) => [label, ...details]));
      const left: string[] = [];
      for (const control of document.querySelectorAll(
        '[data-page] :is(input, select, textarea, button, summary)',
      )) {
        // The section's own row and end, links, questions, what is the user's or comes and goes.
        if (
          control.closest('.head, .section-end, .link, .icon, .copy-text, dialog, [data-no-search]')
        ) {
          continue;
        }
        const label = control.closest('label') ?? control;
        const own = settings.some(({ element }) => element === label || element === control);
        const option = [...texts].some(
          (text) => text !== '' && label.textContent!.includes(text) && label !== control,
        );
        if (!own && !option) left.push(control.outerHTML.slice(0, 200));
      }
      expect(left).toEqual([]);
      for (const { id } of document.querySelectorAll('[data-page] section')) {
        expect(
          settings.some(({ element }) => element.id === id),
          id,
        ).toBe(true);
      }
      for (const { label, place } of settings) {
        expect(label).not.toBe('');
        expect(label.length, label).toBeLessThan(120);
        expect(place).not.toContain('');
      }
    });

    it('every synonym stands for a name on the pages', async () => {
      setLocale(language);
      await everything();
      render(App);
      await type('x');
      await settled();
      const settings = read();
      for (const { typed, means } of settingsSynonyms().groups) {
        for (const name of means) expect(findSettings(settings, name), name).not.toEqual([]);
        for (const word of typed) {
          const found = findSettings(settings, word, settingsSynonyms().groups);
          expect(found, word).not.toEqual([]);
        }
      }
    });

    it('every match can be chosen, and takes the focus where it is seen', async () => {
      setLocale(language);
      await everything();
      render(App);
      await type('e');
      await settled();
      const count = options().length;
      expect(count).toBeGreaterThan(60);
      for (let index = 0; index < count; index += 13) {
        await type('e');
        await settled();
        const name = names()[index];
        await fireEvent.click(options()[index]!);
        const focused = await eventually(() => {
          expect(field().value).toBe('');
          expect(document.activeElement, name!).not.toBe(document.body);
          expect(document.activeElement, name!).not.toBe(field());
          return document.activeElement!;
        });
        await hashFollowed();
        expect(focused.closest('[hidden], details:not([open]) > :not(summary)'), name!).toBeNull();
      }
    });
  });
});
