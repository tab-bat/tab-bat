import { describe, expect, it } from 'vitest';
import { defaultMachineName, machineLabel } from './machine-label';

describe('machineLabel', () => {
  const chrome = { name: 'Desktop', browser: 'Chrome', id: 'a1b2c3' };
  const firefox = { name: 'Desktop', browser: 'Firefox', id: 'd4e5f6' };

  it('adds the browser, so that browsers on one computer can share its name', () => {
    expect(machineLabel(chrome, [chrome, firefox])).toBe('Desktop · Chrome');
    expect(machineLabel(firefox, [chrome, firefox])).toBe('Desktop · Firefox');
  });

  it('does not repeat a browser that is in the name already', () => {
    const named = { name: 'Firefox Laptop', browser: 'Firefox', id: 'x' };
    expect(machineLabel(named, [named])).toBe('Firefox Laptop');
  });

  it('adds the start of the id for the same name and browser (a reinstall)', () => {
    const old = { ...chrome, id: 'ffff00' };
    expect(machineLabel(chrome, [chrome, old])).toBe('Desktop · Chrome (a1b2)');
    expect(machineLabel(old, [chrome, old])).toBe('Desktop · Chrome (ffff)');
  });

  it('shows the name alone when the browser is not known (an unreadable file)', () => {
    const unknown = { name: 'b7c1', browser: '', id: 'b7c1' };
    expect(machineLabel(unknown, [unknown])).toBe('b7c1');
  });
});

describe('defaultMachineName', () => {
  it('names an unnamed computer after its system, else after its browser', () => {
    expect(defaultMachineName('win', 'Chrome')).toBe('Windows');
    expect(defaultMachineName('mac', 'Firefox')).toBe('Mac');
    expect(defaultMachineName(undefined, 'Firefox')).toBe('Firefox');
  });
});
