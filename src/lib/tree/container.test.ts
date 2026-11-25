import { describe, expect, it } from 'vitest';
import { containerOf, isContainerId } from './container';

describe('Firefox containers', () => {
  it('keeps real containers only, never the default or a private store', () => {
    expect(containerOf('firefox-container-1')).toBe('firefox-container-1');
    expect(containerOf('firefox-container-1234567890')).toBe('firefox-container-1234567890');
    expect(containerOf('firefox-default')).toBeUndefined();
    expect(containerOf('firefox-private')).toBeUndefined();
    expect(containerOf(undefined)).toBeUndefined();
    expect(containerOf(3)).toBeUndefined();
    // Chrome's cookie store ids are numbers as text.
    expect(containerOf('0')).toBeUndefined();
  });

  it('checks a container id from outside', () => {
    expect(isContainerId('firefox-container-7')).toBe(true);
    expect(isContainerId('firefox-container-')).toBe(false);
    expect(isContainerId('firefox-container-12345678901')).toBe(false);
    expect(isContainerId(' firefox-container-7')).toBe(false);
    expect(isContainerId('firefox-container-7/../x')).toBe(false);
    expect(isContainerId({})).toBe(false);
  });
});
