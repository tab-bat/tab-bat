import { describe, expect, it } from 'vitest';
import { neededOrigins, originsToDrop } from './permissions';

describe('access that nothing needs any more is given back', () => {
  it('what is needed', () => {
    expect(neededOrigins('https://dav.example.com/remote.php/x', undefined, false)).toEqual([
      'https://dav.example.com/*',
    ]);
    expect(neededOrigins(undefined, 'http://nas:8787', true)).toEqual([
      'http://nas:8787/*',
      '<all_urls>',
    ]);
    expect(neededOrigins('not an address', '', false)).toEqual([]);
  });

  it('an old address and the page search go, what is in use and in the manifest stays', () => {
    const granted = [
      'https://old.example.com/*',
      'https://dav.example.com/*',
      '<all_urls>',
      'http://localhost/*',
    ];
    expect(originsToDrop(granted, ['https://dav.example.com/*'], ['http://localhost/*'])).toEqual([
      'https://old.example.com/*',
      '<all_urls>',
    ]);
    expect(originsToDrop(granted, ['https://dav.example.com/*', '<all_urls>'], [])).toEqual([
      'https://old.example.com/*',
      'http://localhost/*',
    ]);
    expect(originsToDrop(['*://dav.example.com/*'], ['https://dav.example.com/*'])).toEqual([]);
  });
});
