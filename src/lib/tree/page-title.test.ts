import { describe, expect, it } from 'vitest';
import {
  asksForLogin,
  canGetTitle,
  isOwnTitle,
  leftBehind,
  knownNoTitle,
  lookAtPage,
  NO_PAGE_MS,
  NO_TITLE_MS,
  pageArrived,
  startsNoLoad,
  samePage,
  showsOnlyAddress,
  TITLE_SETTLE_AGAIN_MS,
  TITLE_SETTLE_LOADING_MS,
  TITLE_SETTLE_MS,
  TITLE_WAIT_MS,
  titleTargets,
  windowForTitles,
  type OpenTab,
  type PageSeen,
  type PageTab,
  type TitleTabRecord,
} from './page-title';
import { listId, TestTree } from './test-tree';

const PAGE = 'https://example.com/page';

describe('samePage', () => {
  it.each([
    ['as it is', PAGE, PAGE],
    ['http became https', 'http://example.com/page', PAGE],
    ['with www.', PAGE, 'https://www.example.com/page'],
    ['without www.', 'https://www.example.com/page', PAGE],
    ['a slash at the end', PAGE, 'https://example.com/page/'],
    ['another part after #', PAGE, 'https://example.com/page#top'],
    ['tracking parts gone', 'https://example.com/page?a=1&utm_source=x&fbclid=y', `${PAGE}?a=1`],
  ])('the same: %s', (_, asked, shown) => expect(samePage(asked, shown)).toBe(true));

  it.each([
    ['https became http', PAGE, 'http://example.com/page'],
    ['another path', PAGE, 'https://example.com/login'],
    ['another language', 'https://example.com/', 'https://example.com/de/'],
    ['another host', PAGE, 'https://login.example.com/page'],
    ['another port', PAGE, 'https://example.com:8443/page'],
    ['another query', 'https://example.com/watch?v=1', 'https://example.com/watch?v=2'],
    ['a query gone', 'https://example.com/watch?v=1', 'https://example.com/watch'],
    ['a page named after #', 'https://example.com/#/a', 'https://example.com/#/b'],
    ['the browser’s own page', PAGE, 'about:blank'],
  ])('another page: %s', (_, asked, shown) => expect(samePage(asked, shown)).toBe(false));
});

describe('what counts as a title', () => {
  it('the page’s own words, not its address or the name of its host', () => {
    expect(isOwnTitle('A page', PAGE, PAGE)).toBe(true);
    expect(isOwnTitle('Example.com: home', PAGE, PAGE)).toBe(true);
    for (const title of ['', '  ', PAGE, 'example.com/page', 'example.com']) {
      expect(isOwnTitle(title, PAGE, PAGE), title).toBe(false);
    }
    // Firefox while the site asks for a login; the address asked for, seen at another one.
    const local = 'http://127.0.0.1:8080/x';
    expect(isOwnTitle('127.0.0.1:8080', local, local)).toBe(false);
    expect(isOwnTitle('example.com/page', PAGE, 'https://other.example/')).toBe(false);
  });

  it('nor one that is the address or host with letters as the browser shows them', () => {
    const url = 'https://xn--mnchen-3ya.example/a';
    expect(isOwnTitle('münchen.example', url, url)).toBe(false);
    expect(isOwnTitle('münchen.example/a', url, url)).toBe(false);
    expect(isOwnTitle('https://münchen.example/a', url, url)).toBe(false);
    expect(isOwnTitle('München', url, url)).toBe(true);
    expect(isOwnTitle('münchen.example: Start', url, url)).toBe(true);
    expect(showsOnlyAddress({ title: 'münchen.example/a', url })).toBe(true);
  });

  it('an entry without a title, or with its address as one, has none', () => {
    expect(showsOnlyAddress({ title: '', url: PAGE })).toBe(true);
    expect(showsOnlyAddress({ title: PAGE, url: PAGE })).toBe(true);
    expect(showsOnlyAddress({ title: 'A page', url: PAGE })).toBe(false);
  });

  it('only web pages are opened, no files', () => {
    expect(canGetTitle(PAGE)).toBe(true);
    expect(canGetTitle('https://example.com/setup.exe.html')).toBe(true);
    for (const end of ['csv', 'epub', 'img', 'bin']) {
      expect(canGetTitle(`https://example.com/a.${end}`), end).toBe(false);
    }
    for (const url of ['https://example.com/a.ZIP?x=1', 'about:config', 'file:///c:/a.html', '']) {
      expect(canGetTitle(url), url).toBe(false);
    }
  });
});

describe('titles known not to be the page’s', () => {
  it.each([
    'Just a moment...',
    'Nur einen Moment…',
    'Loading…',
    'Loading',
    'Please wait',
    'Attention Required! | Cloudflare',
    'しばらくお待ちください...',
  ])('interim: %s', (title) => expect(knownNoTitle(title)).toBe('interim'));

  it.each([
    '404 Not Found',
    '404',
    'Error 404 (Not Found)!!1',
    'HTTP Status 404 – Not Found',
    '403 Forbidden',
    '502 Bad Gateway',
    '503 Service Temporarily Unavailable',
    'Page not found - Example',
    'Access Denied',
    'example.com | 522: Connection timed out',
    'Datenschutzfehler',
  ])('error: %s', (title) => expect(knownNoTitle(title)).toBe('error'));

  it.each([
    'Loading bay doors: a guide',
    'Loading - Wikipedia',
    '500 recipes for winter',
    'Film 404: how it was made',
    'Forbidden City',
    'Not found love yet',
    'One moment in time',
    'Area 451',
    'Security errors in practice',
  ])('a title of its own: %s', (title) => expect(knownNoTitle(title)).toBeUndefined());
});

describe('titleTargets', () => {
  const tree = new TestTree();
  tree.window('w', { listId: listId('open') });
  tree.tab('bare', 'w', { title: 'https://example.com/bare' });
  tree.tab('named', 'w');
  tree.tab('child', 'named', { title: '' });
  tree.group('g', 'w');
  tree.tab('grouped', 'g', { title: 'example.com/grouped' });
  tree.tab('open', 'w', { title: 'https://example.com/open', chromeTabId: 7 });
  tree.tab('inner', 'w', { title: 'about:config', url: 'about:config' });
  tree.window('p', { listId: listId('private') });
  tree.tab('hidden', 'p', { title: '' });
  const keptPrivate = (id: string) => id === 'private';
  const of = (ids: string[], missing: boolean) =>
    titleTargets(tree.nodes, ids, { missing, keptPrivate });

  it('of a window or group: its saved tabs that show only their address, each once', () => {
    expect(of(['w'], true)).toEqual(['bare', 'child', 'grouped']);
    expect(of(['g', 'w'], true)).toEqual(['grouped', 'bare', 'child']);
  });

  it('a tab itself, without the tabs below it', () => {
    expect(of(['named'], false)).toEqual(['named']);
    expect(of(['named'], true)).toEqual([]);
    expect(of(['open', 'inner', 'gone'], false)).toEqual([]);
  });

  it('nothing of a list kept private', () => {
    expect(of(['p', 'hidden'], false)).toEqual([]);
  });
});

describe('lookAtPage', () => {
  /** Looks every 250 ms at what a page shows by then; gives the result and when. */
  function watch(states: [from: number, tab: PageTab][], title = '', page = PAGE) {
    let seen: PageSeen | undefined;
    for (let now = 250; now <= TITLE_WAIT_MS + 250; now += 250) {
      const tab = states.findLast(([from]) => from <= now)?.[1] ?? {};
      const look = lookAtPage({ url: page, title }, tab, seen, { now, waited: now });
      seen = look.seen;
      if (look.result) return { at: now, result: look.result };
    }
    return undefined;
  }
  const done = (title: string, more: PageTab = {}): PageTab => ({
    url: PAGE,
    title,
    status: 'complete',
    ...more,
  });
  const none = { kind: 'none' };

  it('waits until the title stays, as many pages change it after loading', () => {
    const favIconUrl = 'https://example.com/i.png';
    const found = watch([
      [0, { url: '', title: '', status: 'loading' }],
      [500, done('Loading …')],
      [1000, done('A page', { favIconUrl })],
    ]);
    expect(found).toEqual({
      at: 1000 + TITLE_SETTLE_MS,
      result: { kind: 'title', title: 'A page', favIconUrl },
    });
  });

  it('takes a title that stays while the page never ends loading', () => {
    expect(watch([[250, done('A page', { status: 'loading' })]])).toEqual({
      at: 250 + TITLE_SETTLE_LOADING_MS,
      result: { kind: 'title', title: 'A page' },
    });
  });

  it('gives up on a page that does not answer, one without a title, and a download', () => {
    const silent = watch([[0, { url: '', status: 'loading' }]]);
    expect(silent).toEqual({ at: TITLE_WAIT_MS, result: none });
    const bare = watch([[250, done('example.com/page')]]);
    expect(bare).toEqual({ at: 250 + NO_TITLE_MS, result: none });
    const blank = { url: 'about:blank', title: 'example.com/a', status: 'complete' };
    expect(watch([[250, blank]])).toEqual({ at: 250 + NO_PAGE_MS, result: none });
  });

  it('a title that keeps changing counts when the time is over', () => {
    const changing = Array.from({ length: 70 }, (_, n): [number, PageTab] => [
      n * 250,
      done(`${n} new`),
    ]);
    expect(watch(changing)).toMatchObject({ at: TITLE_WAIT_MS, result: { kind: 'title' } });
  });

  it('a page elsewhere gives no title; one that only passes another address does', () => {
    const login = { url: 'https://example.com/login', title: 'Sign in', status: 'complete' };
    expect(watch([[250, login]])?.result).toEqual({ kind: 'elsewhere' });
    const passing = watch([
      [250, login],
      [750, done('A page')],
    ]);
    expect(passing?.result.kind).toBe('title');
  });

  it('Firefox’s own page about an error is no title', () => {
    const favIconUrl = 'chrome://global/skin/icons/info.svg';
    const found = watch([
      [250, done('Problem loading page')],
      [500, done('Problem loading page', { favIconUrl })],
    ]);
    expect(found?.result).toEqual(none);
  });

  it('Chrome’s warning about a certificate is no title, in any language', () => {
    for (const title of ['Datenschutzfehler', 'Privacy error', 'Error de privacidad']) {
      expect(watch([[250, done(title)]]), title).toEqual({
        at: 250 + TITLE_SETTLE_MS,
        result: none,
      });
    }
  });

  it('an interim page is waited for, and its title never taken', () => {
    const passing = watch([
      [250, done('Just a moment...')],
      [9000, done('A page')],
    ]);
    expect(passing?.result).toEqual({ kind: 'title', title: 'A page' });
    expect(watch([[250, done('Just a moment...')]])).toEqual({ at: TITLE_WAIT_MS, result: none });
  });

  it('a server’s page about an error is no title', () => {
    expect(watch([[250, done('404 Not Found')]])?.result).toEqual(none);
  });

  it('a good title gives way only to one that stays longer', () => {
    const asGood = 'What the user knows';
    expect(watch([[250, done('A new one')]], asGood)).toEqual({
      at: 250 + TITLE_SETTLE_AGAIN_MS,
      result: { kind: 'title', title: 'A new one' },
    });
    const passing = watch(
      [
        [250, done('Almost there')],
        [3250, done(asGood)],
      ],
      asGood,
    );
    expect(passing).toEqual({
      at: 3250 + TITLE_SETTLE_MS,
      result: { kind: 'title', title: asGood },
    });
    const changing = Array.from({ length: 70 }, (_, n): [number, PageTab] => [
      n * 250,
      done(`${n} new`),
    ]);
    expect(watch(changing, asGood)).toEqual({ at: TITLE_WAIT_MS, result: none });
    // One that was never the page's own is no good title.
    expect(watch([[250, done('A page')]], '404 Not Found')?.at).toBe(250 + TITLE_SETTLE_MS);
  });

  it('a host with umlauts that cannot be reached gives no title', () => {
    const url = 'http://xn--mnchen-3ya.invalid/x';
    expect(watch([[250, { ...done('münchen.invalid'), url }]], '', url)?.result).toEqual(none);
  });

  it('knows Firefox asking for a login', () => {
    const asking = { url: PAGE, title: 'example.com', status: 'loading', active: true };
    expect(asksForLogin(asking)).toBe(true);
    expect(asksForLogin({ ...asking, title: 'A page' })).toBe(false);
    expect(asksForLogin({ ...asking, active: false })).toBe(false);
  });
});

describe('windowForTitles', () => {
  const normal = (id: number, more = {}) => ({ id, type: 'normal', incognito: false, ...more });

  it('takes the one used last, else any; never a private one, a popup or Tab-Bat’s own', () => {
    const others = [normal(3, { incognito: true }), { id: 4, type: 'popup' }];
    const windows = [normal(1), normal(2), ...others];
    expect(windowForTitles(windows, [1], null)).toBe(1);
    expect(windowForTitles(windows, [3, 4, 1], null)).toBe(1);
    expect(windowForTitles(windows, [undefined], null)).toBe(2);
    expect(windowForTitles(windows, [2], 2)).toBe(1);
    expect(windowForTitles(others, [3], null)).toBeUndefined();
  });
});

describe('leftBehind', () => {
  const record = (more: Partial<TitleTabRecord> = {}): TitleTabRecord => ({
    nodeId: 'saved',
    url: PAGE,
    windowId: 1,
    ...more,
  });
  const tab = (id: number, more: Partial<OpenTab> = {}): OpenTab => ({
    id,
    windowId: 1,
    url: PAGE,
    ...more,
  });
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('saved', 'w', { url: PAGE });
  tree.tab('mine', 'w', { url: PAGE, chromeTabId: 5 });
  const nodes = [...tree.nodes.values()];
  const alone = nodes.filter((node) => node.id !== 'mine');
  const same = { sameSession: true };
  const next = { sameSession: false };

  it('in the same session: by id, never a tab of the tree', () => {
    expect(leftBehind([record({ tabId: 9 })], [tab(5), tab(9), tab(10)], nodes, same)).toEqual([9]);
    expect(leftBehind([record({ tabId: 5 })], [tab(5)], nodes, same)).toEqual([]);
  });

  it('in the same session, stopped while it opened: the last one the tree does not know', () => {
    const blank = tab(11, { url: 'about:blank', title: 'example.com/page' });
    expect(leftBehind([record()], [tab(5), tab(9), blank], nodes, same)).toEqual([11]);
    expect(leftBehind([record()], [tab(5), tab(9, { windowId: 2 })], nodes, same)).toEqual([]);
  });

  it('after a browser start: by address, only where no other entry has it', () => {
    expect(leftBehind([record({ tabId: 5 })], [tab(1), tab(2)], alone, next)).toEqual([2]);
    expect(leftBehind([record({ tabId: 5 })], [tab(1), tab(2)], nodes, next)).toEqual([]);
  });

  it('a tab in front, pinned, grouped or private is the user’s', () => {
    for (const more of [{ active: true }, { pinned: true }, { groupId: 3 }, { incognito: true }]) {
      for (const session of [same, next]) {
        expect(leftBehind([record({ tabId: 9 })], [tab(9, more)], alone, session)).toEqual([]);
      }
    }
  });

  it('in a private window opened for titles: by id in the same session, also in front', () => {
    const inPrivate = record({ tabId: 9, windowId: 4, inPrivate: true });
    const there = tab(9, { windowId: 4, incognito: true, active: true });
    expect(leftBehind([inPrivate], [there], alone, same)).toEqual([9]);
    // Never a tab of the user's private windows: one the tree knows, another id, after a start.
    expect(leftBehind([inPrivate], [tab(5, { incognito: true })], nodes, same)).toEqual([]);
    expect(leftBehind([inPrivate], [{ ...there, id: 8 }], alone, same)).toEqual([]);
    expect(leftBehind([inPrivate], [there], alone, next)).toEqual([]);
  });

  it('a private window stopped while it opened: its only tab, at the address', () => {
    const opening = record({ windowId: -1, inPrivate: true });
    const only = tab(9, { windowId: 4, incognito: true, active: true });
    expect(leftBehind([opening], [only], alone, same)).toEqual([9]);
    // A private window with more tabs is the user's.
    const other = tab(10, { windowId: 4, incognito: true, url: 'https://example.com/other' });
    expect(leftBehind([opening], [only, other], alone, same)).toEqual([]);
    // A normal tab at the address is not taken for it.
    expect(leftBehind([opening], [tab(9, { windowId: 4 })], alone, same)).toEqual([]);
  });
});

describe('startsNoLoad', () => {
  it('the same address up to the part after #: the browser may only scroll', () => {
    const page = 'https://example.com/a';
    expect(startsNoLoad(page, `${page}#part`)).toBe(true);
    expect(startsNoLoad(`${page}#one`, `${page}#two`)).toBe(true);
    expect(startsNoLoad(page, page)).toBe(true);
    expect(startsNoLoad(page, 'https://example.com/b#part')).toBe(false);
    expect(startsNoLoad(page, `${page}?q=1`)).toBe(false);
  });
});

describe('pageArrived', () => {
  const next = 'https://example.com/next';
  it('a new tab: at once', () => {
    expect(pageArrived(next, undefined, { url: 'about:blank' }, false)).toBe(true);
  });

  it('a tab sent on: only once a load started, at the address asked for or another', () => {
    // Firefox: the page before, still done loading, after the tab was sent on.
    expect(pageArrived(next, PAGE, { url: PAGE }, false)).toBe(false);
    expect(pageArrived(next, PAGE, { url: next }, false)).toBe(false);
    // Chrome: the page before's address while the next one loads.
    expect(pageArrived(next, PAGE, { url: PAGE }, true)).toBe(false);
    expect(pageArrived(next, PAGE, { url: next }, true)).toBe(true);
    expect(pageArrived(next, PAGE, { url: 'https://www.example.com/next/' }, true)).toBe(true);
    // Led elsewhere: looked at, and found to be elsewhere.
    expect(pageArrived(next, PAGE, { url: 'https://example.com/login' }, true)).toBe(true);
  });

  it('the same address as the page before: once a load started', () => {
    expect(pageArrived(PAGE, PAGE, { url: PAGE }, false)).toBe(false);
    expect(pageArrived(PAGE, PAGE, { url: PAGE }, true)).toBe(true);
  });
});
