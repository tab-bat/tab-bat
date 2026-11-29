import { describe, expect, it } from 'vitest';
import { composing } from './composing';

describe('a key press of an input method', () => {
  it('while a word is composed', () => {
    expect(composing({ isComposing: true, keyCode: 13 })).toBe(true);
  });

  it('the key that ends the composition where it is reported after it (code 229)', () => {
    expect(composing({ isComposing: false, keyCode: 229 })).toBe(true);
  });

  it('any other key is not', () => {
    expect(composing({ isComposing: false, keyCode: 13 })).toBe(false);
    expect(composing({ isComposing: false, keyCode: 27 })).toBe(false);
  });
});
