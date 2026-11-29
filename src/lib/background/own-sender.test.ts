import { describe, expect, it, vi } from 'vitest';
import { fromOwnPage, ownMessagesOnly, ownPortsOnly } from './own-sender';

const ID = 'ownid';
const ORIGIN = 'chrome-extension://ownid';

describe('only Tab-Bat’s own pages talk to the background', () => {
  it.each([
    [{ id: ID, url: `${ORIGIN}/tree.html` }, true],
    [{ id: ID, url: `${ORIGIN}/options.html#sync` }, true],
    // A content script or a page of a website: the extension's id, another address.
    [{ id: ID, url: 'https://example.com/' }, false],
    [{ id: ID, url: 'chrome-extension://ownid.example.com/x' }, false],
    [{ id: ID }, false],
    [{ id: 'otherid', url: 'chrome-extension://otherid/page.html' }, false],
    [{ url: `${ORIGIN}/tree.html` }, false],
    [undefined, false],
  ])('%o → %s', (sender, own) => {
    expect(fromOwnPage(sender, ID, ORIGIN)).toBe(own);
  });

  it('nothing counts as its own without a known origin', () => {
    expect(fromOwnPage({ id: ID, url: '/tree.html' }, ID, '')).toBe(false);
  });
});

type Sender = { id?: string; url?: string };
const isOwn = (sender: Sender | undefined) => fromOwnPage(sender, ID, ORIGIN);
const OWN: Sender = { id: ID, url: `${ORIGIN}/options.html` };
const FOREIGN: Sender[] = [
  { id: ID, url: 'https://example.com/' },
  { id: 'otherid', url: 'chrome-extension://otherid/page.html' },
  {},
];

describe('the listeners of the background', () => {
  it('a request from an own page is handled and answered', () => {
    const handle = vi.fn((message: { type: string }) => `did ${message.type}`);
    const listener = ownMessagesOnly(isOwn, handle);
    expect(listener({ type: 'export-all' }, OWN)).toBe('did export-all');
    expect(handle).toHaveBeenCalledWith({ type: 'export-all' }, OWN);
  });

  it('a request from anywhere else is not handled and gets no answer', () => {
    const handle = vi.fn(() => 'the backup with every key');
    const listener = ownMessagesOnly(isOwn, handle);
    for (const sender of [...FOREIGN, undefined]) {
      expect(listener({ type: 'export-all' }, sender)).toBeUndefined();
    }
    expect(handle).not.toHaveBeenCalled();
  });

  it('a view connects only from an own page, under the name of the views', () => {
    const accepted: unknown[] = [];
    const listener = ownPortsOnly('tree-view', isOwn, (port: { name: string; sender?: Sender }) =>
      accepted.push(port),
    );
    const view = { name: 'tree-view', sender: OWN };
    listener(view);
    expect(accepted).toEqual([view]);
    for (const sender of FOREIGN) listener({ name: 'tree-view', sender });
    listener({ name: 'tree-view' });
    listener({ name: 'another', sender: OWN });
    expect(accepted).toEqual([view]);
  });
});
