import { describe, expect, it } from 'vitest';
import { insecureUrl } from './insecure';

describe('unencrypted connections over a network others may read', () => {
  it.each([
    ['http://example.com/dav', true],
    ['http://203.0.113.5:8787', true],
    ['http://[2001:db8::1]/', true],
    ['https://example.com/dav', false],
    ['http://localhost:8787', false],
    ['http://127.0.0.1:8787', false],
    ['http://[::1]:8787', false],
    ['http://nas.local/dav', false],
    ['http://nas/dav', false],
    ['http://192.168.1.10/dav', false],
    ['http://10.0.0.2', false],
    ['http://172.20.0.1', false],
    ['http://172.40.0.1', true],
    ['http://[fd00::5]/', false],
    ['not an address', false],
  ])('%s → %s', (url, insecure) => {
    expect(insecureUrl(url)).toBe(insecure);
  });
});
