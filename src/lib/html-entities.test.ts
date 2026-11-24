import { describe, expect, it } from 'vitest';
import { decodeEntities } from './html-entities';

describe('character references from outside', () => {
  it('named, decimal and hexadecimal ones', () => {
    expect(decodeEntities('a &amp; b &lt;&#62; &#x26; &QUOT;')).toBe('a & b <> & "');
  });

  it('invalid ones stay as they are instead of throwing', () => {
    expect(decodeEntities('&#x110000; &#0; &#99999999999; &unknown;')).toBe(
      '&#x110000; &#0; &#99999999999; &unknown;',
    );
  });
});
