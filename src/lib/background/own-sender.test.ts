import { describe, expect, it } from 'vitest';
import { fromOwnPage } from './own-sender';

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
