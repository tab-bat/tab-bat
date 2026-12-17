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
import { LOCALES, type Locale } from '@/lib/i18n/locale';
import { settingsSynonyms } from '@/lib/i18n/settings-synonyms';
import { pageTextSize } from '@/lib/page-text';
import { PORTABLE_GROUP_IDS } from '@/lib/portable-settings';
import { resetKeysOf } from '@/lib/section-reset';
import {
  devMenuSetting,
  downloadBackupErrorSetting,
  downloadBackupSetting,
  listsSetting,
  listStatusSetting,
  serverSetting,
  syncSetting,
  type ResettableKey,
} from '@/lib/settings';
import { findSettings } from '@/lib/settings-search';
import { loadKeyCheck, loadListKey, loadSyncFolder, loadSyncKey } from '@/lib/sync/keystore';
import { listId } from '@/lib/tree/test-tree';
import { MAIN_LIST } from '@/lib/tree/types';
import App from '../App.svelte';
import { settingName } from '../setting-labels';
import { readSettings, type PageSetting } from './read-settings';

vi.mock('@/lib/sync/keystore', { spy: true });
vi.mock('@/lib/page-text', { spy: true });

type Ask = { type: string };
const SECRET = listId('list-secret');

const pageShown = (page: string) =>
  document.querySelector<HTMLElement>(`[data-page="${page}"]`)!.closest('[hidden]') === null;
const section = (id: string) => document.getElementById(id)!;
// Not by role: that asks every element of the long pages, each time.
const field = () => document.querySelector<HTMLInputElement>('[role="search"] input')!;
const options = () => [...document.querySelectorAll<HTMLElement>('.matches [role="option"]')];
const names = () => options().map((option) => option.querySelector('.name')!.textContent);
const status = () => document.querySelector('.matches .status')!;
const said = () => document.querySelector('.matches [role="status"]')!.textContent;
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
const eventually = <T>(check: () => T | Promise<T>) =>
  vi.waitFor(check, { timeout: SLOW / 4, interval: 5 });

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
      { id: SECRET, name: 'Surprise party', private: true },
      { id: MAIN_LIST, name: 'Main' },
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
    expect(said()).toBe('');
    expect(screen.getByRole('combobox', { name: t.settingsSearch.label })).toBe(field());
    expect(status().textContent!.trim()).toBe('');
    const region = document.querySelector('.matches [role="status"]')!;
    const heard: string[] = [];
    const ear = new MutationObserver(() => {
      if (region.textContent) heard.push(region.textContent);
    });
    ear.observe(region, { childList: true, characterData: true, subtree: true });
    // Once for the words typed, not at every letter or while the parts load.
    for (const typed of ['a', 'an', 'animations']) {
      await type(typed);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(status().textContent!.trim()).toBe(t.settingsSearch.count(options().length));
    await eventually(() => expect(said()).toBe(t.settingsSearch.count(options().length)));
    expect(heard).toEqual([t.settingsSearch.count(options().length)]);
    ear.disconnect();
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
    // Esc on the ✕ too, as its tooltip says.
    await type('colors');
    const clear = screen.getByRole('button', { name: t.settingsSearch.clear });
    clear.focus();
    await fireEvent.keyDown(clear, { key: 'Escape' });
    expect(field().value).toBe('');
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

  it('finds nothing of the user: no names of lists, a folder or a device, no errors', async () => {
    await everything();
    // The private list is the first one, whose controls stand for those of all lists.
    await syncSetting.setValue({
      ...syncSetting.fallback,
      connected: ['local'],
      local: true,
      machineName: 'Surprise laptop',
    });
    vi.mocked(loadSyncFolder).mockResolvedValue({ name: 'Surprise folder' } as never);
    await downloadBackupErrorSetting.setValue('Surprise error');
    vi.stubGlobal('showDirectoryPicker', () => Promise.reject(new Error('not in a test')));
    render(App);
    // The lists of the developer menu, counted.
    vi.mocked(fakeBrowser.runtime.sendMessage).mockImplementation((({ type: of }: Ask) =>
      Promise.resolve(
        of === 'dev-inside' && {
          ok: true,
          value: { lists: [{ listId: SECRET }], parts: [], logEntries: 0 },
        },
      )) as never);
    await fireEvent.click(await screen.findByText(t.devMenu.insideCount));
    const inside = section('dev-inside');
    await eventually(() => expect(inside.textContent).toContain('Surprise party'));
    await type('surprise');
    await settled();
    const shown = document.body.textContent;
    for (const name of ['party', 'folder', 'error']) expect(shown).toContain(`Surprise ${name}`);
    expect(options()).toEqual([]);
    expect(JSON.stringify(read().map(({ label, details, place }) => [label, details, place])))
      // Also nothing typed or set: an address, a token.
      .not.toMatch(/surprise|example\.org/i);
  });

  it('asks nobody and reads no key, as long as no section is opened', async () => {
    await everything();
    const asked = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', asked);
    render(App);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const calls = () => ({
      network: asked.mock.calls.length,
      messages: vi.mocked(fakeBrowser.runtime.sendMessage).mock.calls.length,
      keys: [loadSyncKey, loadKeyCheck, loadListKey, loadSyncFolder].map(
        (load) => vi.mocked(load).mock.calls.length,
      ),
      pageTexts: vi.mocked(pageTextSize).mock.calls.length,
    });
    /** What settings changing cost, and searches with it. */
    const costs = async (search: boolean) => {
      vi.clearAllMocks();
      for (const words of ['server', 'key']) {
        if (search) await type(words);
        await new Promise((resolve) => setTimeout(resolve, 25));
        await syncSetting.setValue({ ...(await syncSetting.getValue()), user: words });
        await serverSetting.setValue({ ...(await serverSetting.getValue()) });
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (search) await press('Escape');
      }
      return calls();
    };
    const without = await costs(false);
    expect(await costs(true)).toEqual(without);
    expect(without).toMatchObject({ network: 0, messages: 0, pageTexts: 0 });

    // Opened, it does: what the search leaves out is there.
    await type(t.options.server);
    await eventually(() => expect(names()[0]).toBe(t.options.server));
    await press('Enter');
    await eventually(() => expect(asked).toHaveBeenCalled());
  });

  it('leaves no listeners behind', async () => {
    await everything();
    let count = 0;
    const counted = (target: { addListener: unknown; removeListener: unknown }) => {
      const { addListener, removeListener } = target as Record<string, (fn: unknown) => void>;
      Object.assign(target, {
        addListener: (fn: unknown) => (count++, addListener!.call(target, fn)),
        removeListener: (fn: unknown) => (count--, removeListener!.call(target, fn)),
      });
      return () => Object.assign(target, { addListener, removeListener });
    };
    const { permissions, storage } = fakeBrowser;
    const back = [permissions.onAdded, storage.local.onChanged].map((event) =>
      counted(event as never),
    );
    let onMedia = 0;
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => onMedia++,
      removeEventListener: () => onMedia--,
    }));
    try {
      render(App);
      await settled();
      const open = count;
      expect(open).toBeGreaterThan(10);
      const mediaOpen = onMedia;
      for (let i = 0; i < 2; i++) {
        await type('e');
        await settled();
        expect(count).toBeGreaterThan(open);
        await press('Escape');
        await tick();
        expect(count).toBe(open);
        expect(onMedia).toBe(mediaOpen);
      }
    } finally {
      for (const undo of back) undo();
    }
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

  /** Settings without a name of their own on the pages, and why. */
  const NOT_ON_A_PAGE: Partial<Record<ResettableKey, string>> = {
    quickSort: 'chosen in the quick list itself',
    searchMode: 'chosen beside the tree’s search',
    themeColors: 'the colors below "More colors", each by its own name',
  };

  it.each(LOCALES)('complete: everything on the pages is found (%s)', async (language: Locale) => {
    setLocale(language);
    await everything();
    render(App);
    await type('x');
    await settled();
    const settings = read();

    // Every setting the pages can set back, by its name.
    const missing = resetKeysOf(PORTABLE_GROUP_IDS).filter((key) => {
      const found = findSettings(settings, settingName(key));
      return !found.some(({ index }) => settings[index]!.label === settingName(key));
    });
    expect(missing.toSorted()).toEqual(Object.keys(NOT_ON_A_PAGE).toSorted());

    // Every control, section and heading; and each one missing would be noticed.
    const gaps = gapsOnThePages();
    expect(gaps(settings)).toEqual([]);
    const unnoticed = settings.filter((taken) => {
      const others = settings.filter((setting) => setting !== taken);
      return gaps(others).length === 0;
    });
    expect(unnoticed.map(({ place, label }) => [...place, label].join(' → '))).toEqual([]);

    // Names that are names, and that are told apart by where they are.
    const seen = new Map<string, HTMLElement>();
    for (const { label, place, element } of settings) {
      expect(label.length, label).toBeLessThan(120);
      expect(place).not.toContain('');
      const name = [...place, label].join(' → ');
      expect(seen.get(name), name).toBeUndefined();
      seen.set(name, element);
    }

    // Every synonym stands for a name on the pages.
    for (const { typed, means } of settingsSynonyms().groups) {
      for (const name of means) expect(findSettings(settings, name), name).not.toEqual([]);
      for (const word of typed) {
        const found = findSettings(settings, word, settingsSynonyms().groups);
        expect(found, word).not.toEqual([]);
      }
    }
  });

  it('a match of every kind can be chosen, and takes the focus where it is seen', async () => {
    await everything();
    // The first list is not active: no new windows there, its radio is switched off.
    await listStatusSetting.setValue({ [SECRET]: 'passive' });
    render(App);
    await type('e');
    await settled();
    /** One of each: a section, a switch, a button, one switched off, … */
    const kinds = new Map<string, PageSetting>();
    for (const setting of read()) {
      const { element } = setting;
      const control = element.matches('label, fieldset')
        ? element.querySelector('input, select, textarea')!
        : element;
      const { tagName, disabled } = control as HTMLInputElement;
      const kind = [element.tagName, tagName, disabled].join();
      if (!kinds.has(kind)) kinds.set(kind, setting);
    }
    expect([...kinds.keys()].filter((kind) => kind.endsWith('true')).length).toBeGreaterThan(1);
    for (const [kind, { label, page }] of kinds) {
      await type(label);
      const index = await eventually(() => {
        expect(names(), kind).toContain(label);
        return names().indexOf(label);
      });
      field().focus();
      await fireEvent.click(options()[index]!);
      const focused = await eventually(() => {
        expect(field().value).toBe('');
        expect(document.activeElement, kind).not.toBe(document.body);
        expect(document.activeElement, kind).not.toBe(field());
        return document.activeElement!;
      });
      await hashFollowed();
      expect(focused.matches(':disabled'), kind).toBe(false);
      expect(focused.closest('[hidden], details:not([open]) > :not(summary)'), kind).toBeNull();
      expect(pageShown(page), kind).toBe(true);
    }
  });
});

/**
 * Everything on the pages that can be looked for, read once on its own (not by the code it
 * checks); then what a list of settings leaves out of it. A control counts only by its own
 * name, an option only by its text at the setting or section it is in.
 */
function gapsOnThePages(): (settings: readonly PageSetting[]) => string[] {
  const all = (selector: string) => document.querySelectorAll<HTMLElement>(selector);
  const text = (element: Element | null) => {
    const copy = element?.cloneNode(true) as Element | undefined;
    copy?.querySelectorAll('[data-no-search]').forEach((part) => part.remove());
    return (copy?.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
  };
  /** What holds an option or a group: the group itself, the folded part, the section. */
  const holders = (element: HTMLElement) => [
    element.closest<HTMLElement>('fieldset, [role="group"][aria-label]'),
    element.closest('details')?.querySelector<HTMLElement>(':scope > summary') ?? null,
    element.closest('section'),
  ];
  const checks: ((has: Has) => string | undefined)[] = [];
  type Has = (element: Element | null, name?: string) => PageSetting | undefined;
  const own = (element: HTMLElement, name?: string) =>
    checks.push((has) => (has(element, name) ? undefined : (name ?? text(element).slice(0, 80))));

  for (const heading of all('[data-page] > .page-title')) own(heading);
  for (const section of all('[data-page] section')) own(section);
  for (const heading of all('[data-page] h3')) {
    if (!heading.closest('section, [data-no-search]')) own(heading);
  }
  for (const named of all('[data-page] [data-search-names]')) {
    for (const name of named.dataset.searchNames!.split('\n')) own(named, name);
  }
  for (const group of all('[data-page] :is(fieldset, [role="group"][aria-label])')) {
    const name = text(group.querySelector('legend')) || group.getAttribute('aria-label')!;
    // The only setting of a section or a folded part, called the same: one entry, theirs.
    const same = holders(group)
      .slice(1)
      .find((holder) => text(holder?.querySelector('.title-text') ?? holder) === name);
    if (!group.closest('dialog, [data-no-search]')) own(same ?? group);
  }
  for (const control of all('[data-page] :is(input, select, textarea, button, summary)')) {
    // The section's own row and end, links, questions, what is the user's or comes and goes.
    if (
      control.closest('.head, .section-end, .link, .icon, .copy-text, dialog, [data-no-search]')
    ) {
      continue;
    }
    const label = control.closest('label');
    const shown = text(label ?? control);
    const option = label?.matches(':has([type="radio"], .pick)') || label?.matches('.pick');
    if (!label || !option) {
      checks.push((has) => {
        const name = (label ? has(label) : undefined)?.label ?? has(control)?.label;
        return name !== undefined && shown.startsWith(name) ? undefined : shown.slice(0, 80);
      });
      continue;
    }
    const around = holders(control);
    checks.push((has) => {
      const details = around.map((holder) => has(holder)).find(Boolean)?.details ?? [];
      const there = details.some((detail) => detail && shown.startsWith(detail));
      return there ? undefined : shown.slice(0, 80);
    });
  }
  return (settings) => {
    const of = Map.groupBy(settings, ({ element }) => element as Element | null);
    const has: Has = (element, name) =>
      of.get(element)?.find(({ label }) => name === undefined || label === name);
    return checks.map((check) => check(has)).filter((gap) => gap !== undefined);
  };
}
