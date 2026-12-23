/**
 * The help as it is shown: no part about experiments while there are none, the side
 * panel named for the browser it runs in, and its own search (Ctrl+F, Enter, Esc).
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLocale, t } from '@/lib/i18n';
import type { HelpPart } from '@/lib/i18n/messages/help';
import { LAB_IDS } from '@/lib/labs';
import { allNews } from '@/lib/news';
import { newsPendingSetting } from '@/lib/settings';
import Help from './Help.svelte';
import type { TreeClient } from './tree-client.svelte';

const text = (parts: HelpPart[]) =>
  parts.map((part) => (typeof part === 'string' ? part : Object.values(part)[0])).join('');

describe('the help', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    // The typing knows only the callback form of getAll.
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  });

  const client = { clickMode: 'double' } as TreeClient;

  it('shows Labs with its experiments, in the contents and as a part', () => {
    expect(LAB_IDS.length).toBeGreaterThan(0);
    const { container } = render(Help, { client });
    expect(container.querySelector('#help-labs')).not.toBeNull();
    const links = [...container.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(links).toContain(t.help.bugsHeading);
    expect(links).toContain(t.help.labsHeading);
    // Dragging is no experiment any more: its helps are described with dragging.
    const lead = t.help.dragAidsItem[0];
    const term = typeof lead === 'object' && 'b' in lead ? lead.b : '';
    expect(term).not.toBe('');
    const aids = [...container.querySelectorAll('li')].find((li) =>
      li.textContent?.startsWith(term),
    );
    expect(aids?.closest('#help-labs')).toBeNull();
    expect(aids?.querySelector('b')?.textContent).toBe(term);
  });

  it('names the side panel and docking in Chrome, the sidebar without docking in Firefox', () => {
    const { container } = render(Help, { client });
    expect(container.textContent).toContain(text(t.help.sidePanelItem(false)));
    const firefox = text(t.help.sidePanelItem(true));
    expect(firefox).toContain('“In the sidebar”');
    expect(firefox).not.toMatch(/side panel|Docking/);
  });
});

describe('reporting bugs', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  });

  it('links to the issues on GitHub, in a new tab', () => {
    render(Help, { client: { clickMode: 'double' } as TreeClient });
    const link = screen.getByRole('link', { name: t.help.bugsLink, hidden: true });
    expect(link.getAttribute('href')).toBe('https://github.com/tab-bat/tab-bat/issues');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});

describe('what is stored where, and the permissions', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  });
  afterEach(() => setLocale('en'));

  it('are in the safety net, which links to the privacy policy in the language shown', () => {
    for (const [locale, href] of [
      ['en', 'https://tab-bat.com/en/privacy/'],
      ['de', 'https://tab-bat.com/de/datenschutz/'],
    ] as const) {
      setLocale(locale);
      const { container, unmount } = render(Help, {
        client: { clickMode: 'double' } as TreeClient,
      });
      const safety = container.querySelector<HTMLElement>('section[data-part="safety"]')!;
      expect(safety.textContent).toContain(text(t.help.storedText));
      expect(safety.textContent).toContain(text(t.help.permissionsText));
      const link = screen.getByRole('link', { name: t.help.privacyLink, hidden: true });
      expect(safety.contains(link)).toBe(true);
      expect(link.getAttribute('href')).toBe(href);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
      unmount();
    }
  });
});

describe('what is new, in the help', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  });

  it('“Show what is new” lists every milestone’s news, and leaves the line after an update as it is', async () => {
    await newsPendingSetting.setValue('1.0.0');
    const { component, container } = render(Help, {
      client: { clickMode: 'double' } as TreeClient,
    });
    component.open();
    await tick();
    const button = screen.getByRole('button', { name: t.news.showAll, hidden: true });
    const list = container.querySelector<HTMLElement>('#help-news')!;
    expect(button.getAttribute('aria-controls')).toBe('help-news');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(list.hidden).toBe(true);
    // Folded away: nothing in the page for the help's search to find.
    expect(list.querySelector('li')).toBeNull();

    await fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(list.hidden).toBe(false);
    const milestones = allNews(t.news.milestones, 'chrome');
    const headings = [...list.querySelectorAll('h4')].map((h) => h.textContent?.trim());
    expect(headings).toEqual(milestones.map(({ milestone }) => t.news.version(milestone)));
    const titles = [...list.querySelectorAll('li b')].map((b) => b.textContent);
    expect(titles).toEqual(
      milestones.flatMap(({ entries }) => entries.map((entry) => `${entry.title}:`)),
    );
    // Firefox-only news only in Firefox.
    const firefoxOnly = Object.values(t.news.milestones)
      .flatMap((news) => (Array.isArray(news) ? news : []))
      .filter((entry) => entry.only === 'firefox');
    for (const entry of firefoxOnly) expect(titles).not.toContain(`${entry.title}:`);

    // A link goes to its part of the help.
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    const link = list.querySelector<HTMLButtonElement>('.help-link')!;
    await fireEvent.click(link);
    expect(scrolled).toHaveBeenCalled();
    // The line after an update is not touched.
    expect(await newsPendingSetting.getValue()).toBe('1.0.0');

    await fireEvent.click(button);
    expect(list.hidden).toBe(true);
    scrolled.mockRestore();
  });
});

describe('the search in the help', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
  });
  afterEach(() => setLocale('en'));

  const client = { clickMode: 'double' } as TreeClient;

  /** The help, open, with its dialog and search field. */
  async function openHelp() {
    const { component, container } = render(Help, { client });
    component.open();
    await tick();
    const dialog = container.querySelector('dialog')!;
    const field = screen.getByRole('searchbox', { name: t.help.searchLabel });
    return { dialog, field, container };
  }

  /** The parts shown, as their `data-part`. */
  const shownParts = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('section[data-part]')]
      .filter((section) => !section.hidden)
      .map((section) => section.dataset.part);

  const status = () => document.querySelector('.found')?.textContent?.trim();
  const currentLine = (container: HTMLElement) =>
    container.querySelector('[data-help-current]')?.textContent ?? '';

  async function type(field: HTMLElement, value: string) {
    await fireEvent.input(field, { target: { value } });
    await tick();
  }

  it('Ctrl+F (⌘F) anywhere in the open help goes to its field and stops the browser', async () => {
    const { dialog, field } = await openHelp();
    const heading = dialog.querySelector('#help-copy')!;
    for (const keys of [{ ctrlKey: true }, { metaKey: true }]) {
      (document.activeElement as HTMLElement | null)?.blur();
      const event = new KeyboardEvent('keydown', {
        key: 'f',
        bubbles: true,
        cancelable: true,
        ...keys,
      });
      heading.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(field);
    }
    // Other keys, and Ctrl+Alt+F, are not the help's.
    for (const init of [
      { key: 'f' },
      { key: 'g', ctrlKey: true },
      { key: 'f', ctrlKey: true, altKey: true },
    ]) {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      heading.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
  });

  it('shows only the parts with a match, says how many, and marks the first', async () => {
    const { field, container } = await openHelp();
    expect(status()).toBe('');
    expect(shownParts(container)).toContain('states');
    await type(field, 'diagnostic log');
    expect(shownParts(container)).toEqual(['bugs']);
    const matches = container.querySelectorAll('[data-help-match]');
    expect(matches.length).toBeGreaterThan(0);
    expect(status()).toBe(t.help.matchOf(1, matches.length));
    expect(currentLine(container)).toMatch(/diagnostic log/i);
    // The contents link only the parts shown.
    const links = [...container.querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(links).toEqual([t.help.bugsHeading]);
  });

  it('Enter goes to the next match, Shift+Enter back, around the ends', async () => {
    const { field, container } = await openHelp();
    await type(field, 'archive');
    const count = container.querySelectorAll('[data-help-match]').length;
    expect(count).toBeGreaterThan(2);
    const first = currentLine(container);
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(status()).toBe(t.help.matchOf(2, count));
    expect(currentLine(container)).not.toBe(first);
    expect(container.querySelectorAll('[data-help-current]')).toHaveLength(1);
    await fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
    await fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
    expect(status()).toBe(t.help.matchOf(count, count));
    // A key of an input method is not Enter.
    await fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(status()).toBe(t.help.matchOf(count, count));
  });

  it('the arrows beside the field go to the next and the previous match, as Enter does', async () => {
    const { field, container } = await openHelp();
    const previous = screen.getByRole('button', { name: t.tree.previousHit });
    const next = screen.getByRole('button', { name: t.tree.nextHit });
    expect((next as HTMLButtonElement).disabled).toBe(true);
    await type(field, 'archive');
    const count = container.querySelectorAll('[data-help-match]').length;
    expect((next as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(next);
    expect(status()).toBe(t.help.matchOf(2, count));
    await fireEvent.click(previous);
    await fireEvent.click(previous);
    expect(status()).toBe(t.help.matchOf(count, count));
    expect(container.querySelectorAll('[data-help-current]')).toHaveLength(1);
  });

  it('no match: says so and hides nothing, so that the help stays to read', async () => {
    const { field, container } = await openHelp();
    const all = shownParts(container);
    expect(all.length).toBeGreaterThan(5);
    await type(field, 'zzzqqq');
    expect(status()).toBe(t.help.noMatches);
    expect(shownParts(container)).toEqual(all);
    expect(container.querySelectorAll('[data-help-match]')).toHaveLength(0);
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(status()).toBe(t.help.noMatches);
    expect(
      (screen.getByRole('button', { name: t.tree.nextHit }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('Esc clears the field first; on an empty field it closes the help as before', async () => {
    const { dialog, field, container } = await openHelp();
    await type(field, 'archive');
    const clear = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    field.dispatchEvent(clear);
    await tick();
    expect(clear.defaultPrevented).toBe(true);
    expect((field as HTMLInputElement).value).toBe('');
    expect(status()).toBe('');
    expect(container.querySelector('[data-help-match]')).toBeNull();
    expect(shownParts(container)).toContain('shortcuts');
    // Empty: the browser's own Esc closes the dialog.
    const close = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    field.dispatchEvent(close);
    expect(close.defaultPrevented).toBe(false);
    expect(dialog.open).toBe(true);
  });

  it('closing the help clears its search; a link to a hidden part shows it', async () => {
    const { component, container } = render(Help, { client });
    component.open();
    await tick();
    const field = screen.getByRole('searchbox', { name: t.help.searchLabel });
    await type(field, 'diagnostic log');
    expect(shownParts(container)).toEqual(['bugs']);
    component.open('copy');
    await tick();
    expect(shownParts(container)).toContain('copy');
    expect((field as HTMLInputElement).value).toBe('');
    await type(field, 'diagnostic log');
    container.querySelector('dialog')!.close();
    await fireEvent(container.querySelector('dialog')!, new Event('close'));
    await tick();
    expect((field as HTMLInputElement).value).toBe('');
    expect(shownParts(container)).toContain('states');
  });

  it('marks the words themselves where the browser can mark text, also across elements', async () => {
    const registry = new Map<string, { ranges: Range[] }>();
    vi.stubGlobal('CSS', { highlights: registry });
    vi.stubGlobal(
      'Highlight',
      class {
        ranges: Range[];
        constructor(...ranges: Range[]) {
          this.ranges = ranges;
        }
      },
    );
    try {
      const { field } = await openHelp();
      await type(field, 'diagnostic');
      const words = registry.get('help-match')!.ranges.map((range) => range.toString());
      expect(words.length).toBeGreaterThan(0);
      for (const word of words) expect(word.toLowerCase()).toBe('diagnostic');
      // A word over a key and the text after it ("Shift+Enter"): one range over both.
      await type(field, 'shift+enter');
      const across = registry.get('help-match')!.ranges;
      expect(across.some((range) => range.startContainer !== range.endContainer)).toBe(true);
      for (const range of across) expect(range.toString().toLowerCase()).toBe('shift+enter');
      await type(field, '');
      expect(registry.has('help-match')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('finds what is stored where and the permissions in the safety net', async () => {
    const { field, container } = await openHelp();
    await type(field, 'stored in this browser');
    expect(shownParts(container)).toEqual(['safety']);
    await type(field, 'asked for only in the click');
    expect(shownParts(container)).toEqual(['safety']);
    expect(currentLine(container)).toMatch(/^Permissions held always/);
  });

  it('works in German: label, matches and the count', async () => {
    setLocale('de');
    const { field, container } = await openHelp();
    expect(field.getAttribute('aria-label')).toBe('Hilfe durchsuchen');
    await type(field, 'Diagnose-Protokoll');
    expect(shownParts(container)).toEqual(['bugs']);
    expect(status()).toMatch(/^Treffer 1 von \d+$/);
  });
});
