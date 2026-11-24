import { describe, expect, it } from 'vitest';
import { notOpenedReason, placeholderTarget, placeholderUrl } from './placeholder';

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

  it('ignores other URLs', () => {
    expect(placeholderTarget('https://example.com/placeholder.html?url=x')).toBeUndefined();
  });
});
