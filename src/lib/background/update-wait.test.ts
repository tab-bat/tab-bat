import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  aWindowStays,
  heldSince,
  onWindowsChange,
  QUIET_MS,
  RecentTabs,
  stillHolds,
  UNSETTLED_MAX_MS,
  updateHold,
  type HoldDeps,
} from './update-wait';

const OWN = 'moz-extension://own/';
const window = (...urls: string[]) => ({ tabs: urls.map((url) => ({ url })) });

afterEach(() => {
  vi.restoreAllMocks();
  fakeBrowser.reset();
});

describe('whether a window stays open when the extension reloads', () => {
  it('Tab-Bat’s own pages close, and a window with nothing else with them', () => {
    expect(aWindowStays([], OWN)).toBe(false);
    expect(aWindowStays([window(`${OWN}tree.html`)], OWN)).toBe(false);
    expect(aWindowStays([window(`${OWN}tree.html`), window(`${OWN}options.html`, OWN)], OWN)).toBe(
      false,
    );
  });

  it('Tab-Bat’s page in a tab next to another page: that window stays', () => {
    expect(aWindowStays([window(`${OWN}tree.html`, 'https://a.example/')], OWN)).toBe(true);
  });

  it('a new tab, a page of the browser and a page of another extension stay', () => {
    for (const url of ['about:newtab', 'about:addons', 'moz-extension://other/page.html']) {
      expect(aWindowStays([window(`${OWN}tree.html`), window(url)], OWN)).toBe(true);
    }
  });

  it('a tab without an address yet says nothing: a window of Tab-Bat’s own opens like that', () => {
    expect(aWindowStays([window('about:blank'), window(''), {}, { tabs: [{}] }], OWN)).toBe(false);
  });
});

const MINUTE = 60_000;

describe('what holds the reload back though a window stays', () => {
  const tab = (id: number, url: string, status = 'complete') => ({ id, url, status });
  const held = (tabs: ReturnType<typeof tab>[], before = {}, now = 5000, own = false) =>
    heldSince([{ tabs: [tab(1, `${OWN}tree.html`)] }, { tabs }], OWN, own, before, now);

  it('a saved window opens: its tabs without an address, and the ones that load', () => {
    const tabs = [
      tab(2, 'https://a.example/'),
      tab(3, 'about:blank', 'loading'),
      tab(4, 'about:blank'),
      tab(5, 'https://b.example/', 'loading'),
      tab(6, ''),
    ];
    expect(held(tabs)).toEqual({ 3: 5000, 4: 5000, 5: 5000, 6: 5000 });
    expect(stillHolds(held(tabs), 5000)).toBe(true);
  });

  it('all tabs show their pages, or are unloaded: nothing holds', () => {
    const tabs = [tab(2, 'https://a.example/'), tab(3, 'about:newtab')];
    expect(held(tabs)).toEqual({});
    expect(stillHolds({}, 5000)).toBe(false);
  });

  it('a page of Tab-Bat’s own that loads goes with the reload anyway', () => {
    expect(held([tab(2, `${OWN}options.html`, 'loading')])).toEqual({});
  });

  it('what Tab-Bat itself has going on holds as well', () => {
    expect(stillHolds(held([tab(2, 'https://a.example/')], {}, 5000, true), 5000)).toBe(true);
  });

  it('a tab that stays blank holds for its time only, and not longer with each look', () => {
    const blank = [tab(3, 'about:blank')];
    const first = held(blank, {}, 0);
    const later = held(blank, first, UNSETTLED_MAX_MS - 1);
    expect(stillHolds(later, UNSETTLED_MAX_MS - 1)).toBe(true);
    const over = held(blank, later, UNSETTLED_MAX_MS);
    expect(stillHolds(over, UNSETTLED_MAX_MS)).toBe(false);
    // One that opens now has its own time, and one that was done starts anew.
    const next = held([...blank, tab(4, '')], over, UNSETTLED_MAX_MS);
    expect(stillHolds(next, UNSETTLED_MAX_MS)).toBe(true);
    expect(held(blank, held([], over), 9 * MINUTE)).toEqual({ 3: 9 * MINUTE });
  });

  it('longer than Firefox waits for the answer of a page', () => {
    expect(UNSETTLED_MAX_MS).toBeGreaterThan(5 * MINUTE);
  });

  it('a clock set back: the time starts anew instead of lasting for hours', () => {
    expect(held([tab(3, '')], { 3: 90 * MINUTE }, MINUTE)).toEqual({ 3: MINUTE });
  });
});

describe('the quiet time since the last tab event', () => {
  it('a tab that came or went a moment ago, until nothing happened for a while', () => {
    const clock = { now: 0 };
    const recent = new RecentTabs(() => clock.now);
    expect(recent.quiet()).toBe(true);
    recent.note(1);
    clock.now = QUIET_MS - 1;
    expect(recent.quiet()).toBe(false);
    recent.note(2);
    clock.now += QUIET_MS - 1;
    expect(recent.quiet()).toBe(false);
    clock.now += 1;
    expect(recent.quiet()).toBe(true);
  });

  it('a page that changes its address every second does not hold for ever; another tab does', () => {
    const clock = { now: 0 };
    const recent = new RecentTabs(() => clock.now);
    for (; clock.now < UNSETTLED_MAX_MS; clock.now += 1000) {
      recent.note(1);
      expect(recent.quiet()).toBe(false);
    }
    recent.note(1);
    expect(recent.quiet()).toBe(true);
    recent.note(2);
    expect(recent.quiet()).toBe(false);
  });
});

describe('the hold as the background has it', () => {
  const own = browser.runtime.getURL('/');
  const deps = (): HoldDeps => ({
    ownWork: () => Promise.resolve(false),
    recent: new RecentTabs(),
    look: vi.fn(),
  });
  const page = (id: number, url: string, status = 'complete') => ({ id, url, status });
  const open = (...tabs: ReturnType<typeof page>[]) =>
    vi
      .spyOn(browser.windows, 'getAll')
      .mockResolvedValue([window(`${own}tree.html`), { tabs }] as never);

  it('Chrome keeps the window: nothing is held back', () => {
    expect(updateHold(deps(), false)).toBeUndefined();
    expect(updateHold(deps())).toBeUndefined();
  });

  it('Firefox: asks for the windows with their tabs, and keeps the version in the session', async () => {
    const getAll = vi
      .spyOn(browser.windows, 'getAll')
      .mockResolvedValue([window(`${own}tree.html`)] as never);
    const hold = updateHold(deps(), true)!;
    expect(await hold.reason()).toBe('no-window-would-stay');
    expect(getAll).toHaveBeenCalledWith({ populate: true });
    open(page(2, 'https://a.example/'));
    expect(await hold.reason()).toBeUndefined();
    expect(await hold.waiting.getValue()).toBeNull();
    await hold.waiting.setValue('1.8.0');
    expect(await browser.storage.session.get()).toEqual({ waitingUpdate: '1.8.0' });
  });

  it('waits while a tab is on its way, Tab-Bat opens something, or a tab just changed', async () => {
    const given = deps();
    const hold = updateHold(given, true)!;
    open(page(2, 'https://a.example/'), page(3, 'about:blank', 'loading'));
    expect(await hold.reason()).toBe('windows-not-settled');
    open(page(2, 'https://a.example/'));
    expect(await hold.reason()).toBeUndefined();
    given.ownWork = () => Promise.resolve(true);
    expect(await updateHold(given, true)!.reason()).toBe('windows-not-settled');
    given.ownWork = () => Promise.resolve(false);
    given.recent.note(2);
    expect(await updateHold(given, true)!.reason()).toBe('windows-not-settled');
  });

  it('the time of a tab outlasts a sleeping background; no address is kept for it', async () => {
    let now = 1000;
    const given = { ...deps(), now: () => now };
    open(page(2, 'https://a.example/'), page(3, 'https://slow.example/', 'loading'));
    expect(await updateHold(given, true)!.reason()).toBe('windows-not-settled');
    expect(await browser.storage.session.get()).toEqual({ updateHeld: { 3: 1000 } });
    now += UNSETTLED_MAX_MS;
    expect(await updateHold(given, true)!.reason()).toBeUndefined();
  });

  it('looks later by a timer, and by an alarm if the background sleeps by then', async () => {
    vi.useFakeTimers();
    try {
      const alarm = vi.spyOn(browser.alarms, 'create').mockResolvedValue(undefined as never);
      const given = deps();
      const hold = updateHold(given, true)!;
      hold.lookLater();
      hold.lookLater();
      expect(alarm).toHaveBeenCalledWith('waiting-update', { when: Date.now() + MINUTE });
      await vi.advanceTimersByTimeAsync(QUIET_MS * 2);
      expect(given.look).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('looks again when a window or tab opens, closes, moves, shows a page or is done', () => {
    const listeners: Record<string, (...args: never[]) => void> = {};
    const catching = (name: string, event: { addListener: unknown }) =>
      vi
        .spyOn(event as { addListener: (listener: never) => void }, 'addListener')
        .mockImplementation((listener) => void (listeners[name] = listener));
    catching('window', browser.windows.onCreated);
    catching('tab', browser.tabs.onCreated);
    catching('updated', browser.tabs.onUpdated);
    catching('removed', browser.tabs.onRemoved);
    catching('attached', browser.tabs.onAttached);
    catching('alarm', browser.alarms.onAlarm);
    const look = vi.fn();
    const recent = new RecentTabs();
    const note = vi.spyOn(recent, 'note');
    onWindowsChange(recent, look);
    const looksWith = (name: string, args: unknown[], noted?: number) => {
      look.mockClear();
      note.mockClear();
      listeners[name]!(...(args as never[]));
      expect(note.mock.calls).toEqual(noted === undefined ? [] : [[noted]]);
      return look.mock.calls.length;
    };
    expect(looksWith('window', [{}])).toBe(1);
    expect(looksWith('tab', [{ id: 1 }], 1)).toBe(1);
    expect(looksWith('removed', [2], 2)).toBe(1);
    expect(looksWith('attached', [3], 3)).toBe(1);
    expect(looksWith('updated', [4, { url: 'https://a.example/' }], 4)).toBe(1);
    expect(looksWith('updated', [5, { status: 'complete' }], 5)).toBe(1);
    expect(looksWith('updated', [6, { title: 'x' }])).toBe(0);
    expect(looksWith('alarm', [{ name: 'waiting-update' }])).toBe(1);
    expect(looksWith('alarm', [{ name: 'sync' }])).toBe(0);
  });
});
