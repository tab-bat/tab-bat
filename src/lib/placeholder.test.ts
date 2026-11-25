import { describe, expect, it } from 'vitest';
import { notOpenedReason, placeholderTarget, placeholderUrl, shownReason } from './placeholder';

describe('placeholder', () => {
  it('keeps the original URL and title', () => {
    const url = placeholderUrl('file:///C:/notes/todo.txt', 'todo.txt & mehr', 'file-access');

    expect(placeholderTarget(url)).toEqual({
      url: 'file:///C:/notes/todo.txt',
      title: 'todo.txt & mehr',
    });
  });

  it('names the browser’s own pages as such, other addresses as unsafe', () => {
    expect(notOpenedReason('chrome://quit')).toBe('browser-page');
    expect(notOpenedReason('about:config')).toBe('browser-page');
    expect(notOpenedReason('javascript:alert(1)')).toBe('unsafe');
    expect(notOpenedReason('data:text/html,x')).toBe('unsafe');
  });

  it('works out the reason from the address, not from what the address of the page says', () => {
    const own = 'chrome-extension://ownid';
    // A ready-made placeholder address with a reason that does not fit.
    expect(shownReason('javascript:alert(1)', 'file-access', own)).toBe('unsafe');
    expect(shownReason('data:text/html,x', 'blocked', own)).toBe('unsafe');
    expect(shownReason('chrome://quit', 'file-access', own)).toBe('browser-page');
    expect(shownReason('https://example.com', 'file-access', own)).toBe('blocked');
    expect(shownReason('https://example.com', 'unsafe', own)).toBe('blocked');
    expect(shownReason('https://example.com', null, own)).toBe('blocked');
    expect(shownReason('', null, own)).toBe('unsafe');
    // The reasons the background gives, for addresses they fit.
    expect(shownReason('file:///C:/notes.txt', 'file-access', own)).toBe('file-access');
    expect(shownReason('file:///C:/notes.txt', 'blocked', own)).toBe('blocked');
    expect(shownReason('about:config', 'browser-page', own)).toBe('browser-page');
  });

  it('ignores other URLs', () => {
    expect(placeholderTarget('https://example.com/placeholder.html?url=x')).toBeUndefined();
  });
});
