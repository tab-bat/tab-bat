import { describe, expect, it } from 'vitest';
import type { WindowBounds } from '../screen';
import {
  pairByPinned,
  pairByPinnedIntoPrivate,
  isPrivateForSure,
  mayBecome,
  pairIntoPrivate,
  pairWindows,
  tabsOnTheWay,
  unclearWindows,
  type LastOpenRule,
  type MatchOptions,
  type MatchWindow,
  type PinnedMatchWindow,
} from './window-match';

const page = (name: string) => (name.includes(':') ? name : `https://example.com/${name}`);

/** A window `key` whose tabs show the given pages (example.com/<name>, or a full address). */
function w(key: string, pages: string[], bounds?: WindowBounds): MatchWindow<string> {
  return { key, urls: pages.map(page), ...(bounds ? { bounds } : {}) };
}

/** The pairs as `open=saved`, sorted. */
function paired(
  open: MatchWindow<string>[],
  saved: MatchWindow<string>[],
  options?: MatchOptions<string, string>,
): string[] {
  return pairWindows(open, saved, options)
    .map((p) => `${p.open}=${p.saved}`)
    .sort();
}

const at = (left: number): WindowBounds => ({ left, top: 0, width: 800, height: 600 });

describe('pairWindows', () => {
  it('links windows with the same tabs', () => {
    expect(paired([w('o', ['a', 'b'])], [w('s', ['a', 'b'])])).toEqual(['o=s']);
  });

  it('a small window that shares its page with a larger one is not taken for it', () => {
    // A new tab and one page, that page also open in a larger window.
    const small = ['chrome://newtab/', 'x'];
    const large = ['x', 'a', 'b'];
    expect(
      paired([w('oSmall', small), w('oLarge', large)], [w('sLarge', large), w('sSmall', small)]),
    ).toEqual(['oLarge=sLarge', 'oSmall=sSmall']);
    // The browser shows another new tab page after the start: still no swap.
    expect(
      paired(
        [w('oSmall', ['chrome://new-tab-page/', 'x']), w('oLarge', ['x', 'a'])],
        [w('sLarge', ['x', 'a']), w('sSmall', small)],
      ),
    ).toEqual(['oLarge=sLarge', 'oSmall=sSmall']);
    // Only the small one is open: it is the small saved window, not the large one.
    expect(paired([w('oSmall', small)], [w('sLarge', ['x', 'a']), w('sSmall', small)])).toEqual([
      'oSmall=sSmall',
    ]);
  });

  it('when in doubt, no link: two saved windows match as well', () => {
    expect(
      paired([w('o', ['a', 'b'])], [w('s1', ['a', 'b', 'p']), w('s2', ['a', 'b', 'q'])]),
    ).toEqual([]);
    // Two open windows for one saved window, as well each.
    expect(
      paired([w('o1', ['a', 'b', 'p']), w('o2', ['a', 'b', 'q'])], [w('s', ['a', 'b'])]),
    ).toEqual([]);
  });

  it('a clearly better match wins over the next one', () => {
    expect(
      paired(
        [w('o', ['a', 'b', 'c', 'd'])],
        [w('s1', ['a', 'b', 'c', 'd', 'e']), w('s2', ['a', 'b', 'q'])],
      ),
    ).toEqual(['o=s1']);
  });

  it('a pair in doubt is linked once its rival found a better match', () => {
    // o2 is s2 exactly; with s2 taken, o1 has only s1 left.
    expect(
      paired(
        [w('o1', ['a', 'b']), w('o2', ['a', 'b', 'q'])],
        [w('s1', ['a', 'b', 'p']), w('s2', ['a', 'b', 'q'])],
      ),
    ).toEqual(['o1=s1', 'o2=s2']);
  });

  it('windows with the same tabs are told apart by their place on the screen', () => {
    expect(
      paired(
        [w('o1', ['a'], at(0)), w('o2', ['a'], at(900))],
        [w('s2', ['a'], at(910)), w('s1', ['a'], at(5))],
      ),
    ).toEqual(['o1=s1', 'o2=s2']);
    // Without a place, twins still find one each.
    expect(paired([w('o1', ['a']), w('o2', ['a'])], [w('s1', ['a']), w('s2', ['a'])])).toHaveLength(
      2,
    );
  });

  it('new tab pages and pages without an address say nothing about a window', () => {
    // Shared new tab pages alone are no match.
    expect(paired([w('o', ['about:newtab', 'x'])], [w('s', ['about:newtab', 'y'])])).toEqual([]);
    // They do not count against a match either.
    expect(
      paired(
        [w('o', ['chrome://newtab/', 'chrome://newtab/', 'about:blank', 'x'])],
        [w('s', ['x', 'y'])],
      ),
    ).toEqual(['o=s']);
    // Unloaded tabs without an address count as nothing.
    expect(paired([w('o', ['', '', 'x'])], [w('s', ['x', 'a', 'b'])])).toEqual([]);
    expect(paired([w('o', ['', '', 'x', 'a'])], [w('s', ['x', 'a', 'b'])])).toEqual(['o=s']);
    // A window of only a new tab is not linked to one that is exactly that: a new window
    // would take on a saved window that showed only a new tab.
    expect(paired([w('o', ['chrome://newtab/'])], [w('s', ['chrome://newtab/'])])).toEqual([]);
    expect(
      paired([w('o', ['about:newtab', 'about:blank'])], [w('s', ['about:newtab', 'about:blank'])]),
    ).toEqual([]);
    // Was a bug (#284): at a browser start, a window open before that held only a new tab
    // is the same window coming back; left unpaired, one more stayed saved at every start.
    expect(
      paired([w('o', ['chrome://newtab/'])], [w('s', ['chrome://newtab/'])], { blankPairs: true }),
    ).toEqual(['o=s']);
    expect(
      paired([w('o', ['chrome://newtab/'])], [w('s', ['about:blank'])], { blankPairs: true }),
    ).toEqual([]);
    // With one telling page, the blank ones count for being the same window.
    expect(
      paired(
        [w('o', ['chrome://newtab/', 'x'])],
        [w('s1', ['chrome://newtab/', 'x']), w('s2', ['x'])],
      ),
    ).toEqual(['o=s1']);
  });

  it('counts the same address twice in a window twice', () => {
    expect(
      paired([w('o', ['x', 'x', 'y'])], [w('s1', ['x', 'y']), w('s2', ['x', 'x', 'y'])]),
    ).toEqual(['o=s2']);
  });

  it('links windows that differ by one or two tabs, not those that share too few', () => {
    expect(
      paired([w('o', ['a', 'b', 'c', 'd', 'e'])], [w('s', ['a', 'b', 'c', 'd', 'f'])]),
    ).toEqual(['o=s']);
    expect(paired([w('o', ['a', 'b', 'c', 'd'])], [w('s', ['a', 'b', 'e', 'f'])])).toEqual(['o=s']);
    expect(paired([w('o', ['a', 'p', 'q', 'r'])], [w('s', ['a', 'b', 'c'])])).toEqual([]);
  });

  it('rare pages weigh more than pages open in many windows', () => {
    // "x" is in every window; "r" only in o and s2.
    expect(
      paired(
        [w('o', ['x', 'r']), w('o2', ['x', 'k'])],
        [w('s1', ['x', 'm']), w('s2', ['x', 'r']), w('s3', ['x', 'n'])],
      ),
    ).toEqual(['o=s2']);
  });

  it('a new window with two pages of a saved window of nine is not linked to it', () => {
    const favorites = w('favorites', ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9']);
    const open = [w('o', ['f2', 'f7'])];
    expect(paired(open, [favorites])).toEqual([]);
    // It is left without a clear match.
    expect(unclearWindows(open, [favorites], [])).toEqual(['o']);
  });

  it('one page in common is too few for a larger window', () => {
    const saved = [w('vacation', ['a', 'b', 'c', 'd']), w('work', ['a', 'x'])];
    expect(paired([w('o', ['c'])], saved)).toEqual([]);
    // Half of the pages of "work" is enough, and "vacation" is far behind.
    expect(paired([w('o', ['a'])], saved)).toEqual(['o=work']);
  });

  it('never pairs what may not be paired', () => {
    expect(paired([w('o', ['a'])], [w('s', ['a'])], { mayPair: () => false })).toEqual([]);
    expect(
      paired([w('o', ['a'])], [w('s1', ['a']), w('s2', ['a'])], { mayPair: (_, s) => s === 's2' }),
    ).toEqual(['o=s2']);
  });

  it('a preferred saved window wins a tie', () => {
    const saved = [w('s1', ['a', 'b', 'p']), w('s2', ['a', 'b', 'q'])];
    expect(paired([w('o', ['a', 'b'])], saved, { preferred: (s) => s === 's2' })).toEqual(['o=s2']);
  });

  it('every window is in one pair at most', () => {
    const pairs = pairWindows(
      [w('o1', ['a', 'b']), w('o2', ['a', 'b']), w('o3', ['c'])],
      [w('s1', ['a', 'b']), w('s2', ['c']), w('s3', ['a', 'b', 'c'])],
    );
    expect(new Set(pairs.map((p) => p.open)).size).toBe(pairs.length);
    expect(new Set(pairs.map((p) => p.saved)).size).toBe(pairs.length);
  });

  describe('a saved window by the tabs that were open when it closed', () => {
    const reading = (): MatchWindow<string> => ({
      ...w('reading', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']),
      lastOpen: ['a', 'b', 'c'].map(page),
    });

    const rule = (lastOpenRule: LastOpenRule) => ({ lastOpenRule });
    /** "reading" of ten pages with only `open` open when it closed. */
    const only = (open: string[]): MatchWindow<string> => ({
      ...reading(),
      lastOpen: open.map(page),
    });

    it('pairs with a window of those tabs, though they are less than half of it', () => {
      for (const r of ['exact', 'two', 'half'] as const) {
        expect(paired([w('o', ['a', 'b', 'c'])], [reading()], rule(r))).toEqual(['o=reading']);
      }
      expect(paired([w('o', ['a', 'b', 'c'])], [{ ...reading(), lastOpen: undefined }])).toEqual(
        [],
      );
    });

    it('not with a window of its other tabs, nor in doubt with another saved window', () => {
      expect(paired([w('o', ['d', 'e'])], [reading()], rule('half'))).toEqual([]);
      // Another saved window had the same three pages open: no clear match, no link.
      const other = {
        ...w('other', ['a', 'b', 'c', 'x', 'y', 'z', 'q']),
        lastOpen: reading().lastOpen,
      };
      expect(paired([w('o', ['a', 'b', 'c'])], [reading(), other], rule('half'))).toEqual([]);
      // One that holds just these pages is the same window: it comes first.
      expect(paired([w('o', ['a', 'b', 'c'])], [reading(), w('same', ['a', 'b', 'c'])])).toEqual([
        'o=same',
      ]);
    });

    it('by all its tabs still, when the open window holds more than were open', () => {
      expect(paired([w('o', ['a', 'b', 'c', 'd', 'e', 'f', 'g'])], [reading()])).toEqual([
        'o=reading',
      ]);
    });

    it('blank pages among them tell nothing', () => {
      const saved = { ...reading(), lastOpen: ['chrome://newtab/'] };
      expect(paired([w('o', ['chrome://newtab/'])], [saved], rule('half'))).toEqual([]);
    });

    it('one page that was open is enough only where the user asked for the link', () => {
      expect(paired([w('o', ['a'])], [only(['a'])], rule('half'))).toEqual(['o=reading']);
      expect(paired([w('o', ['a'])], [only(['a'])], rule('two'))).toEqual([]);
      expect(paired([w('o', ['a'])], [only(['a'])], rule('exact'))).toEqual([]);
      // The default is the strictest.
      expect(paired([w('o', ['a'])], [only(['a'])])).toEqual([]);
    });

    it('two pages in common at the start; a new window shows just those pages', () => {
      // One of two that were open.
      expect(paired([w('o', ['a'])], [only(['a', 'b'])], rule('two'))).toEqual([]);
      expect(paired([w('o', ['a'])], [only(['a', 'b'])], rule('exact'))).toEqual([]);
      // One page open twice is one page, not two.
      const twice = [w('o', ['a', 'a'])];
      expect(paired(twice, [only(['a', 'a'])], rule('two'))).toEqual([]);
      expect(paired(twice, [only(['a', 'a'])], rule('exact'))).toEqual([]);
      // A page that was open and one that was not.
      expect(paired([w('o', ['x', 'a'])], [only(['a'])], rule('two'))).toEqual([]);
      expect(paired([w('o', ['x', 'a'])], [only(['a'])], rule('exact'))).toEqual([]);
      // Two that were open and a third: half of the larger at the start, not just those.
      const three = [w('o', ['a', 'b', 'x'])];
      expect(paired(three, [only(['a', 'b'])], rule('two'))).toEqual(['o=reading']);
      expect(paired(three, [only(['a', 'b'])], rule('exact'))).toEqual([]);
      // Just the two, blank pages beside them telling nothing.
      const two = [w('o', ['a', 'chrome://newtab/', 'b'])];
      expect(paired(two, [only(['a', 'b'])], rule('exact'))).toEqual(['o=reading']);
    });
  });

  it('looks only at saved windows that share an address with an open one', () => {
    // What a saved window remembers is read only for those looked at.
    const read: string[] = [];
    const watched = (key: string, pages: string[]): MatchWindow<string> => ({
      ...w(key, pages),
      get lastOpen() {
        read.push(key);
        return undefined;
      },
    });
    const saved = [
      watched('s', ['a', 'b']),
      ...Array.from({ length: 50 }, (_, i) => watched(`x${i}`, [`x${i}`])),
    ];
    expect(paired([w('o', ['a', 'b'])], saved)).toEqual(['o=s']);
    expect(read).toEqual(['s']);
    // At a start, windows of blank pages only are looked at too.
    read.length = 0;
    const blank = watched('blank', ['chrome://newtab/']);
    paired([w('o', ['chrome://newtab/'])], [...saved, blank], { blankPairs: true });
    expect(read).toEqual(['blank']);
  });

  it('identical windows are taken first, whatever the place on the screen', () => {
    // The second saved window shows the same pages plus a blank one, and lies where the open
    // window is: it is not identical, the first one is.
    expect(
      paired(
        [w('o', ['x'], at(0))],
        [w('s1', ['x'], at(500)), w('s2', ['x', 'about:blank'], at(0))],
      ),
    ).toEqual(['o=s1']);
  });

  it('a match exactly as much better than the next one as the margin asks is clear', () => {
    // Found by search, on purpose: the rival's similarity times the margin equals the pair's
    // on an exact float boundary, which only `>` and not `>=` counts as clear.
    const pages = (letters: string) => [...letters].map((letter) => `https://e.com/${letter}`);
    const open = [
      { key: 'o0', urls: pages('abdehikl') },
      { key: 'o1', urls: pages('bdghjk') },
    ];
    const saved = [
      { key: 's0', urls: pages('bcdeg') },
      { key: 's1', urls: pages('abdk') },
      { key: 's2', urls: pages('cghijk') },
    ];
    expect(paired(open, saved)).toEqual(['o0=s1', 'o1=s2']);
  });

  it('two windows with no page at all are not the same window', () => {
    expect(paired([w('o', [])], [w('s', [])], { blankPairs: true })).toEqual([]);
    expect(paired([w('o', [])], [w('s', ['chrome://newtab/'])], { blankPairs: true })).toEqual([]);
  });

  it('a window with all its addresses the same is not in doubt because of a window that only resembles it', () => {
    const pages = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    expect(
      paired([w('o', pages)], [w('same', pages), w('close', [...pages.slice(0, 9), 'z'])]),
    ).toEqual(['o=same']);
  });
});

describe('unclearWindows', () => {
  it('names the open windows not linked that share a page with a saved window', () => {
    const open = [w('linked', ['a', 'b']), w('doubt', ['p', 'q']), w('other', ['z'])];
    const saved = [w('s', ['a', 'b']), w('s1', ['p', 'q', 'r']), w('s2', ['p', 'q', 't'])];
    const pairs = pairWindows(open, saved);
    expect(pairs).toEqual([{ open: 'linked', saved: 's' }]);
    // "other" shares nothing: it has no match at all, not an unclear one.
    expect(unclearWindows(open, saved, pairs)).toEqual(['doubt']);
  });

  it('pages that tell nothing and windows that may not be paired do not count', () => {
    const open = [w('o', ['chrome://newtab/', 'x'])];
    expect(unclearWindows(open, [w('s', ['chrome://newtab/', 'y'])], [])).toEqual([]);
    expect(unclearWindows(open, [w('s', ['x', 'y', 'z'])], [], { mayPair: () => false })).toEqual(
      [],
    );
  });
});

describe('tabsOnTheWay', () => {
  /** Tabs as `name`: `+` open now, `*` open at close. */
  const tabs = (...names: string[]) =>
    names.map((name) => ({
      key: name.replace(/[+*]/g, ''),
      url: page(name.replace(/[+*]/g, '')),
      open: name.includes('+'),
      openAtClose: name.includes('*'),
    }));

  it('a window that remembers no tabs open at close: all saved tabs', () => {
    expect(tabsOnTheWay(tabs('a+', 'b+', 'c', 'd'))).toEqual(['c', 'd']);
  });

  it('just the pages open at close shown (a reopen from the history): none', () => {
    expect(tabsOnTheWay(tabs('a+*', 'b+*', 'c', 'd'))).toEqual([]);
    expect(tabsOnTheWay(tabs('a+*', 'b+*', 'c+*', 'd+*', 'e', 'f', 'g', 'h'))).toEqual([]);
  });

  it('none also when a page open at close is linked to a saved tab at the same address', () => {
    // The open a took the saved a that was not open at close; the other a waits.
    const [savedA, openA, b] = tabs('a+', 'a*', 'b+*');
    expect(tabsOnTheWay([savedA!, openA!, b!])).toEqual([]);
  });

  it('some of the pages open at close shown: the others open at close only', () => {
    expect(tabsOnTheWay(tabs('a+*', 'b+*', 'c*', 'd', 'e'))).toEqual(['c']);
  });

  it('a page shown that was not open at close (another program): all saved tabs', () => {
    expect(tabsOnTheWay(tabs('a+*', 'c+', 'b*', 'd'))).toEqual(['b', 'd']);
  });

  it('blank pages say nothing either way', () => {
    const blank = { key: 'n', url: 'chrome://newtab/', open: true, openAtClose: false };
    expect(tabsOnTheWay([...tabs('a+*', 'b+*', 'c'), blank])).toEqual([]);
  });
});

describe('pairByPinned', () => {
  /** A tab: `*name` pinned, `name!` open at close (saved windows), else plain. */
  const t = (spec: string) => ({
    url: page(spec.replace(/^\*/, '').replace(/!$/, '')),
    pinned: spec.startsWith('*'),
    openAtClose: spec.endsWith('!'),
  });
  const pw = (key: string, tabs: string[]): PinnedMatchWindow<string> => ({
    key,
    tabs: tabs.map(t),
  });
  const pairs = (
    open: PinnedMatchWindow<string>[],
    saved: PinnedMatchWindow<string>[],
    options?: Pick<MatchOptions<string, string>, 'mayPair'>,
  ) =>
    pairByPinned(open, saved, options)
      .map((p) => `${p.open}=${p.saved}`)
      .sort();
  const NEW_TAB = 'about:newtab';

  it('a window of only the pinned tabs of one saved window, beside a new tab, is that window', () => {
    const open = pw('o', ['*p', NEW_TAB]);
    const saved = pw('s', ['*p!', 'a', 'b', 'c']);
    expect(pairs([open], [saved])).toEqual(['o=s']);
    // Its one page is not enough by the rule that pairs windows otherwise.
    expect(
      pairWindows(
        [w('o', ['p', NEW_TAB])],
        [{ ...w('s', ['p', 'a', 'b', 'c']), lastOpen: [page('p')] }],
        {
          lastOpenRule: 'two',
        },
      ),
    ).toEqual([]);
  });

  it('two saved windows with the same pinned tabs: neither', () => {
    const open = pw('o', ['*p', NEW_TAB]);
    expect(pairs([open], [pw('s', ['*p!', 'a']), pw('r', ['*p!', 'b'])])).toEqual([]);
  });

  it('two open windows of the same pinned tabs: neither', () => {
    const saved = pw('s', ['*p!', 'a']);
    expect(pairs([pw('o', ['*p', NEW_TAB]), pw('q', ['*p'])], [saved])).toEqual([]);
  });

  it('not with an unpinned telling tab in the open window', () => {
    expect(pairs([pw('o', ['*p', 'x'])], [pw('s', ['*p!', 'a'])])).toEqual([]);
    // Not even with a page of the saved window.
    expect(pairs([pw('o', ['*p', 'a'])], [pw('s', ['*p!', 'a'])])).toEqual([]);
    // Nor with the address of one of its pinned tabs, unpinned.
    expect(pairs([pw('o', ['*p', 'q'])], [pw('s', ['*p!', '*q!', 'a'])])).toEqual([]);
  });

  it('not when a pinned tab of the saved window was not open when it closed', () => {
    expect(pairs([pw('o', ['*p', NEW_TAB])], [pw('s', ['*p', 'a!'])])).toEqual([]);
    expect(pairs([pw('o', ['*p', NEW_TAB])], [pw('s', ['*p!', '*q', 'a'])])).toEqual([]);
  });

  it('only the same pinned pages: not some of them, not more', () => {
    const saved = pw('s', ['*p!', '*q!', 'a']);
    expect(pairs([pw('o', ['*p', NEW_TAB])], [saved])).toEqual([]);
    expect(pairs([pw('o', ['*p', '*q', '*r'])], [saved])).toEqual([]);
    expect(pairs([pw('o', ['*q', '*p', NEW_TAB])], [saved])).toEqual(['o=s']);
  });

  it('not a window of blank pages only, nor a saved window without pinned tabs', () => {
    expect(pairs([pw('o', [NEW_TAB])], [pw('s', ['a!'])])).toEqual([]);
    expect(pairs([pw('o', ['*' + NEW_TAB])], [pw('s', ['*' + NEW_TAB + '!', 'a'])])).toEqual([]);
  });

  it('not where they may not pair (private windows, private lists)', () => {
    const open = pw('o', ['*p', NEW_TAB]);
    expect(pairs([open], [pw('s', ['*p!'])], { mayPair: () => false })).toEqual([]);
    // One that may not pair is no rival either.
    expect(
      pairs([open], [pw('s', ['*p!']), pw('r', ['*p!'])], { mayPair: (_, s) => s === 's' }),
    ).toEqual(['o=s']);
  });
});

describe('pairIntoPrivate', () => {
  const into = (
    open: (MatchWindow<string> & { unknown?: number })[],
    saved: MatchWindow<string>[],
    normal: MatchWindow<string>[] = [],
    minPages?: number,
  ) =>
    pairIntoPrivate(
      open,
      saved,
      normal,
      minPages === undefined ? {} : { minPages: () => minPages },
    ).map((p) => `${p.open}=${p.saved}`);
  const lastOpen = (window: MatchWindow<string>, names: string[]) => ({
    ...window,
    lastOpen: names.map(page),
  });

  it('a window of exactly the pages open at close, or of all pages; never of most of them', () => {
    const s = lastOpen(w('s', ['a', 'b', 'c', 'd']), ['a', 'b']);
    expect(into([w('o', ['b', 'a', 'about:blank'])], [s])).toEqual(['o=s']);
    expect(into([w('o', ['a', 'b', 'c', 'd'])], [s])).toEqual(['o=s']);
    expect(into([w('o', ['a', 'b', 'c'])], [s])).toEqual([]);
    expect(into([w('o', ['a'])], [s])).toEqual([]);
    expect(into([w('o', ['a', 'b', 'x'])], [s])).toEqual([]);
    expect(into([w('o', ['about:blank'])], [w('s', ['about:blank'])])).toEqual([]);
  });

  it('a page without an address yet stands for one that is missing, and no more', () => {
    const open = { key: 'o', urls: [page('a'), page('b'), ''], unknown: 1 };
    expect(into([open], [w('s', ['a', 'b', 'c'])])).toEqual(['o=s']);
    expect(into([open], [w('s', ['a', 'b', 'c', 'd'])])).toEqual([]);
  });

  it('pages without an address yet: two known ones at least, and no other saved window fits', () => {
    const one = { key: 'o', urls: [page('a'), '', ''], unknown: 2 };
    const two = { key: 'o', urls: [page('a'), page('b'), ''], unknown: 1 };
    const s = w('s', ['a', 'b', 'c']);
    expect(into([one], [s], [], 1)).toEqual([]);
    expect(into([two], [s], [w('n', ['a', 'b', 'q'])])).toEqual([]);
    expect(into([two], [s, w('r', ['a', 'b', 'q'])])).toEqual([]);
    expect(into([two], [s], [w('n', ['a', 'p', 'q'])])).toEqual(['o=s']);
  });

  it('a normal window that fits as well goes first, for one open window', () => {
    const s = w('s', ['a', 'b']);
    const n = w('n', ['a', 'b']);
    expect(into([w('o', ['a', 'b'])], [s], [n])).toEqual([]);
    expect(into([w('o', ['a', 'b']), w('q', ['a', 'b'])], [s], [n])).toEqual(['q=s']);
    expect(into([w('o', ['a', 'b'])], [s], [w('n', ['a', 'b', 'c'])])).toEqual(['o=s']);
  });

  it('one page: only where no normal window has it, and only where one is enough', () => {
    const s = w('s', ['a']);
    expect(into([w('o', ['a'])], [s], [w('n', ['b'])], 1)).toEqual(['o=s']);
    expect(into([w('o', ['a'])], [s], [w('n', ['a', 'b', 'c'])], 1)).toEqual([]);
    expect(into([w('o', ['a'])], [s])).toEqual([]);
    expect(into([w('o', ['a', 'a'])], [w('s', ['a', 'a'])])).toEqual([]);
  });

  it('two private windows that fit as well: the first given, each once', () => {
    const saved = [w('s', ['a', 'b']), w('r', ['a', 'b'])];
    expect(into([w('o', ['a', 'b'])], saved)).toEqual(['o=s']);
    expect(into([w('o', ['a', 'b']), w('q', ['a', 'b'])], saved)).toEqual(['o=s', 'q=r']);
  });
});

describe('mayBecome', () => {
  const s = w('s', ['a', 'b', 'c']);
  it('while all it shows is in the saved window, with no more tabs than that has', () => {
    expect(mayBecome({ urls: [page('a'), 'about:newtab'] }, s)).toBe(true);
    expect(mayBecome({ urls: ['', page('b')], unknown: 1 }, s)).toBe(true);
    expect(mayBecome({ urls: [page('a'), page('x')] }, s)).toBe(false);
    expect(mayBecome({ urls: [page('a'), page('a')] }, s)).toBe(false);
    expect(mayBecome({ urls: [page('a'), '', '', ''], unknown: 3 }, s)).toBe(false);
    expect(mayBecome({ urls: ['about:newtab'] }, s)).toBe(false);
  });
});

describe('isPrivateForSure', () => {
  const s = w('s', ['a', 'b']);
  const sure = (
    names: string[],
    own: MatchWindow<string>[],
    normal: MatchWindow<string>[] = [],
    unknown = 0,
  ) => isPrivateForSure({ ...w('o', names), unknown }, own, normal);
  it('once it is one, and no other saved window has its pages and more', () => {
    expect(sure(['a', 'b'], [s])).toBe(true);
    expect(sure(['a'], [s])).toBe(false);
    expect(sure(['a', 'b'], [s], [w('n', ['a', 'x', 'y'])])).toBe(true);
    expect(sure(['a', 'b'], [s], [w('n', ['a', 'b', 'c'])])).toBe(false);
    expect(sure(['a', 'b'], [s, w('r', ['a', 'b', 'c'])])).toBe(false);
    expect(sure(['a', 'b'], [w('r', ['a', 'b', 'c'])], [], 1)).toBe(false);
  });
});

describe('pairByPinnedIntoPrivate', () => {
  const pin = (name: string, pinned = true, openAtClose = true) => ({
    url: page(name),
    pinned,
    openAtClose,
  });
  const open = { key: 'o', tabs: [pin('p'), { url: 'about:newtab', pinned: false }] };
  const into = (
    saved: PinnedMatchWindow<string>[],
    normal: PinnedMatchWindow<string>[] = [],
    from: PinnedMatchWindow<string>[] = [open],
  ) => pairByPinnedIntoPrivate(from, saved, normal).map((p) => `${p.open}=${p.saved}`);
  const s = { key: 's', tabs: [pin('p'), pin('a', false)] };

  it('takes the window of exactly its pinned pages, the first of two that fit', () => {
    expect(into([s])).toEqual(['o=s']);
    expect(into([s, { ...s, key: 'r' }])).toEqual(['o=s']);
    expect(into([s], [], [{ key: 'o', tabs: [pin('p'), pin('x', false)] }])).toEqual([]);
    expect(into([{ key: 's', tabs: [pin('p', true, false)] }])).toEqual([]);
  });

  it('not where normal windows fit as well, or have the one page', () => {
    expect(into([s], [{ key: 'n', tabs: [pin('p', false)] }])).toEqual([]);
    const two = { key: 'o', tabs: [pin('p'), pin('q')] };
    const both = { key: 's', tabs: [pin('p'), pin('q')] };
    expect(into([both], [{ ...both, key: 'n' }], [two])).toEqual([]);
    expect(into([both], [{ key: 'n', tabs: [pin('p')] }], [two])).toEqual(['o=s']);
  });
});
