import { describe, expect, it } from 'vitest';
import { placeholderTarget, placeholderUrl } from './placeholder';

describe('placeholder', () => {
  it('keeps the original URL and title', () => {
    const url = placeholderUrl('file:///C:/notes/todo.txt', 'todo.txt & mehr', 'file-access');

    expect(placeholderTarget(url)).toEqual({
      url: 'file:///C:/notes/todo.txt',
      title: 'todo.txt & mehr',
    });
  });

  it('ignores other URLs', () => {
    expect(placeholderTarget('https://example.com/placeholder.html?url=x')).toBeUndefined();
  });
});
