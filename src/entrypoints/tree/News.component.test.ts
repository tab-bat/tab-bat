/**
 * The line "New in 1.1: …" at the top of the tree: shown once after an update to a new
 * milestone, with "More" for the list and its links into the help, and × to hide it; the
 * stored version is forgotten once the line is in the page.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import { NOTHING_TO_SHOW, rangePending, type NewsCatalog } from '@/lib/news';
import { devNewsSamplesSetting, newsPendingSetting } from '@/lib/settings';
import News from './News.svelte';
import {
  NEWS_DEPS,
  newsCatalog,
  newsRange,
  newsTitles,
  readNews,
  type NewsDeps,
} from './news-notice';

const CATALOG: NewsCatalog = {
  '1.1': [
    { title: 'Close others', text: 'Closes the other tabs.', help: 'controls' },
    { title: 'Containers', text: 'Marks tabs in containers.', only: 'firefox' },
    { title: 'Plain', text: 'Without a link.' },
  ],
  '1.2': NOTHING_TO_SHOW,
  '1.3': [{ title: 'Later', text: 'Something later.', help: 'search' }],
};

/** The stored version in memory, with its watchers, and a read that may fail. */
function fakeDeps(value: unknown, version = '1.1.0', failRead = false) {
  const watchers = new Set<(value: string | null) => void>();
  const pending = {
    value,
    getValue: () =>
      failRead
        ? Promise.reject(new Error('storage gone'))
        : Promise.resolve(pending.value as string | null),
    setValue: (next: string | null) => {
      pending.value = next;
      for (const watcher of watchers) watcher(next);
      return Promise.resolve();
    },
    watch: (callback: (value: string | null) => void) => {
      watchers.add(callback);
      return () => watchers.delete(callback);
    },
  };
  const deps: NewsDeps = { pending, version, catalog: () => CATALOG, browserName: 'chrome' };
  return { deps, pending };
}

function show(deps: NewsDeps) {
  const onHelp = vi.fn();
  const onClosed = vi.fn();
  render(News, { deps, onHelp, onClosed });
  return { onHelp, onClosed };
}

const line = () => screen.getByRole('status');

describe('the line of what is new', () => {
  it('after an update from 1.0.0: once, announced, and forgotten once shown', async () => {
    const { deps, pending } = fakeDeps('1.0.0');
    show(deps);
    await waitFor(() => expect(line().textContent).toContain('New in 1.1:'));
    // The Firefox news are left out in Chrome.
    expect(line().textContent).toContain('Close others · Plain');
    expect(line().textContent).not.toContain('Containers');
    await waitFor(() => expect(pending.value).toBeNull());
    // Still there in this view after it was forgotten.
    expect(screen.getByRole('button', { name: 'Hide what is new' })).toBeTruthy();
  });

  it('nothing without a stored version (a fresh install, or shown before)', async () => {
    const { deps } = fakeDeps(null);
    show(deps);
    await tick();
    await tick();
    expect(line().textContent?.trim()).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('"More" opens the list with links into the help; × hides the line', async () => {
    const { deps } = fakeDeps('1.0.0');
    const { onHelp, onClosed } = show(deps);
    const more = await screen.findByRole('button', { name: 'More' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('news-list')?.hidden).toBe(true);
    await fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('news-list')?.hidden).toBe(false);
    expect(screen.getByText('Closes the other tabs.')).toBeTruthy();
    // One link per piece of news that has a part of the help, named after it.
    const links = screen.getAllByRole('button', { name: /^In the help: / });
    expect(links).toHaveLength(1);
    await fireEvent.click(links[0]!);
    expect(onHelp).toHaveBeenCalledWith('controls');

    await fireEvent.click(screen.getByRole('button', { name: 'Hide what is new' }));
    expect(line().textContent?.trim()).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it('comes when the update is noted after the view started', async () => {
    const { deps, pending } = fakeDeps(null);
    show(deps);
    await tick();
    await pending.setValue('1.0.0');
    await waitFor(() => expect(line().textContent).toContain('New in 1.1:'));
  });

  it('skipped milestones together, newest first, each under its version', async () => {
    const { deps } = fakeDeps('1.0.0', '1.3.1');
    show(deps);
    await waitFor(() => expect(line().textContent).toContain('New in 1.1 to 1.3:'));
    expect(line().textContent).toContain('Later · Close others · Plain');
    const headings = screen.getAllByRole('heading', { hidden: true }).map((h) => h.textContent);
    expect(headings).toEqual(['Version 1.3', 'Version 1.1']);
  });
});

describe('which news to show', () => {
  it('a patch only, or a milestone with nothing to show: nothing, and the version forgotten', async () => {
    for (const [from, to] of [
      ['1.1.0', '1.1.4'],
      ['1.1.2', '1.2.0'],
      ['soon', '1.1.0'],
    ] as const) {
      const { deps, pending } = fakeDeps(from, to);
      expect(await readNews(deps)).toBeUndefined();
      expect(pending.value).toBeNull();
    }
  });

  it('a range from the developer menu: the news up to where it ends, then forgotten', async () => {
    const { deps, pending } = fakeDeps(rangePending('1.0', '1.1'), '1.3.0');
    const shown = await readNews(deps);
    expect(shown && newsRange(shown)).toEqual(['1.1', '1.1']);
    expect(shown?.from).toBe('1.0>1.1');
    show(deps);
    await waitFor(() => expect(line().textContent).toContain('New in 1.1:'));
    await waitFor(() => expect(pending.value).toBeNull());
    // Also past the version running: the news of a coming milestone, seen before its release.
    const later = fakeDeps(rangePending('1.0', '1.3'), '1.1.0');
    expect((await readNews(later.deps))?.milestones.map((m) => m.milestone)).toEqual([
      '1.3',
      '1.1',
    ]);
    // After a real update, never past the version running.
    const update = fakeDeps('1.0.0', '1.1.0');
    expect((await readNews(update.deps))?.milestones.map((m) => m.milestone)).toEqual(['1.1']);
    // A range with nothing in it is forgotten as a patch is.
    const empty = fakeDeps(rangePending('1.1', '1.2'), '1.3.0');
    expect(await readNews(empty.deps)).toBeUndefined();
    expect(empty.pending.value).toBeNull();
  });

  it('a failed read: nothing now, and the version stays for the next view', async () => {
    const { deps, pending } = fakeDeps('1.0.0', '1.1.0', true);
    expect(await readNews(deps)).toBeUndefined();
    expect(pending.value).toBe('1.0.0');
  });

  it('a failed write to forget it: the line still shows, and comes again next time', async () => {
    const { deps, pending } = fakeDeps('1.0.0');
    pending.setValue = () => Promise.reject(new Error('disk full'));
    const shown = await readNews(deps);
    expect(shown && newsRange(shown)).toEqual(['1.1', '1.1']);
    expect(shown && newsTitles(shown)).toBe('Close others · Plain');
    show(deps);
    await waitFor(() => expect(line().textContent).toContain('New in 1.1:'));
    expect(pending.value).toBe('1.0.0');
  });
});

describe('the line in the tree window', () => {
  it('reads the stored version, this build and the news of the interface', () => {
    vi.spyOn(browser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.1.0',
    });
    expect(NEWS_DEPS.pending).toBe(newsPendingSetting);
    expect(NEWS_DEPS.version).toBe('1.1.0');
    expect(NEWS_DEPS.browserName).toBe('chrome');
    vi.restoreAllMocks();
  });

  it('the news of the interface; the samples only while the developer menu has them on', async () => {
    expect(await NEWS_DEPS.catalog()).toBe(t.news.milestones);
    await devNewsSamplesSetting.setValue(true);
    const withSamples = await NEWS_DEPS.catalog();
    expect(Object.keys(withSamples)).toEqual(
      expect.arrayContaining(['0.98', '0.99', ...Object.keys(t.news.milestones)]),
    );
    await devNewsSamplesSetting.setValue(false);
    expect(await NEWS_DEPS.catalog()).toBe(t.news.milestones);
    // A failed read: the real news only.
    const failing = { getValue: () => Promise.reject(new Error('storage gone')) };
    expect(await newsCatalog(failing)).toBe(t.news.milestones);
  });

  it('a range over the samples shows two milestones in the line', async () => {
    const { deps } = fakeDeps(rangePending('0.98', '1.1'));
    const shown = await readNews({
      ...deps,
      catalog: () => newsCatalog({ getValue: () => Promise.resolve(true) }),
    });
    expect(shown && newsRange(shown)).toEqual(['0.99', '1.1']);
    // Without the samples, 0.98 to 1.1 is the news of 1.1 alone.
    const real = await readNews({ ...deps, catalog: () => t.news.milestones });
    expect(real && newsRange(real)).toEqual(['1.1', '1.1']);
  });
});
