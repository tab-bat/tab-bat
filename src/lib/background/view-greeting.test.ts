import { describe, expect, it } from 'vitest';
import type { RemoteTree } from './sync-engine';
import { goingOnNow } from './view-greeting';

const nothing = { remotes: [], openOnOthers: new Map(), nextOpening: new Map() };

describe('what a view that connects is told beside the tree', () => {
  it('nothing when nothing goes on', () => {
    expect(goingOnNow(nothing)).toEqual([]);
  });

  it('a window that opens again with its next tab in a moment, as the other views see it', () => {
    const messages = goingOnNow({ ...nothing, nextOpening: new Map([['w', 'next']]) });
    expect(messages).toEqual([
      { type: 'next-opening', windows: [{ windowId: 'w', tabId: 'next' }] },
    ]);
  });

  it('titles being fetched', () => {
    const messages = goingOnNow({ ...nothing, titles: { done: 1, total: 3 } });
    expect(messages).toEqual([{ type: 'title-progress', done: 1, total: 3 }]);
  });

  it('the other trees and what is open on other devices', () => {
    const remote = { machine: { id: 'm' } } as unknown as RemoteTree;
    const messages = goingOnNow({
      ...nothing,
      remotes: [remote],
      openOnOthers: new Map([['s', ['Laptop']]]),
    });
    expect(messages).toEqual([
      { type: 'remotes', remotes: [remote] },
      { type: 'presence', open: { s: ['Laptop'] } },
    ]);
  });
});
