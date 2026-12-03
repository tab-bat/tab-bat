/**
 * The settings page "What is new" (decision 0020): every milestone's news for this browser,
 * a heading per version, links into the help, the developer menu's sample news while they
 * are switched on, and nothing changed about the line after an update.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { allNews, withSamples } from '@/lib/news';
import { devNewsSamplesSetting, newsPendingSetting } from '@/lib/settings';
import NewsPage from './NewsPage.svelte';

const help = vi.hoisted(() => ({ parts: [] as string[] }));
vi.mock('../open-help', () => ({
  openHelp: (part: string) => {
    help.parts.push(part);
    return Promise.resolve();
  },
}));

const headings = () => [...document.querySelectorAll('h3')].map((h) => h.textContent?.trim());
const versions = (catalog: Parameters<typeof allNews>[0]) =>
  allNews(catalog, 'chrome').map(({ milestone }) => t.news.version(milestone));

describe('the settings page "What is new"', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    help.parts = [];
  });
  afterEach(() => cleanup());

  it('lists every milestone, newest first, for this browser, and leaves the line alone', async () => {
    await newsPendingSetting.setValue('1.0.0');
    render(NewsPage);
    const milestones = allNews(t.news.milestones, 'chrome');
    expect(headings()).toEqual(versions(t.news.milestones));
    const titles = [...document.querySelectorAll('li b')].map((b) => b.textContent);
    expect(titles).toEqual(
      milestones.flatMap(({ entries }) => entries.map((entry) => `${entry.title}:`)),
    );
    // Firefox-only news only in Firefox (the tests run as Chrome).
    const firefoxOnly = Object.values(t.news.milestones)
      .flatMap((news) => (Array.isArray(news) ? news : []))
      .filter((entry) => entry.only === 'firefox');
    for (const entry of firefoxOnly) expect(titles).not.toContain(`${entry.title}:`);

    // A link opens the help at its part, by name.
    const first = milestones[0]!.entries.find((entry) => entry.help)!;
    await fireEvent.click(screen.getByRole('button', { name: `${t.news.inHelp}: ${first.title}` }));
    expect(help.parts).toEqual([first.help]);
    // Only read: what the line after an update has not shown yet stays.
    expect(await newsPendingSetting.getValue()).toBe('1.0.0');
  });

  it('shows the sample news while the developer menu has them on', async () => {
    render(NewsPage);
    expect(headings()).toEqual(versions(t.news.milestones));
    await devNewsSamplesSetting.setValue(true);
    const both = withSamples(t.news.milestones, t.devMenu.sampleNews, true);
    await vi.waitFor(() => expect(headings()).toEqual(versions(both)));
    await devNewsSamplesSetting.setValue(false);
    await vi.waitFor(() => expect(headings()).toEqual(versions(t.news.milestones)));
  });
});
