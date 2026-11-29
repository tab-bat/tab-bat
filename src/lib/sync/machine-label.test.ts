import { describe, expect, it } from 'vitest';
import { browserName, defaultMachineName, machineLabel } from './machine-label';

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

describe('the name of the browser', () => {
  const CHROME_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const brands = (...names: string[]) => names.map((brand) => ({ brand }));
  const chromium = (...names: string[]) =>
    browserName({ userAgent: CHROME_AGENT, brands: brands('Not_A Brand', 'Chromium', ...names) });

  it('browsers that say their name in the user agent', () => {
    expect(browserName({ userAgent: `${CHROME_AGENT} Edg/131.0.0.0` })).toBe('Edge');
    expect(browserName({ userAgent: `${CHROME_AGENT} OPR/115.0.0.0` })).toBe('Opera');
    expect(browserName({ userAgent: `${CHROME_AGENT} Vivaldi/7.0` })).toBe('Vivaldi');
    expect(browserName({ userAgent: `${CHROME_AGENT} YaBrowser/24.10` })).toBe('Yandex');
    expect(
      browserName({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      }),
    ).toBe('Firefox');
  });

  it('Brave by its own mark', () => {
    expect(browserName({ userAgent: CHROME_AGENT, brave: true, brands: brands('Brave') })).toBe(
      'Brave',
    );
  });

  it('Chrome by its brand, also headless and for testing', () => {
    expect(chromium('Google Chrome')).toBe('Chrome');
    expect(chromium('HeadlessChrome')).toBe('Chrome');
    expect(chromium('Google Chrome for Testing')).toBe('Chrome');
  });

  it('another Chromium browser by the brand it gives, else "Chromium"', () => {
    expect(chromium('Avast Secure Browser')).toBe('Avast Secure Browser');
    expect(chromium()).toBe('Chromium');
    expect(
      browserName({ userAgent: CHROME_AGENT, brands: brands('Not)A;Brand', 'Chromium') }),
    ).toBe('Chromium');
    expect(chromium('x'.repeat(100))).toHaveLength(40);
  });

  it('without any signal: Chrome', () => {
    expect(browserName({ userAgent: CHROME_AGENT })).toBe('Chrome');
    expect(browserName({ userAgent: CHROME_AGENT, brands: [] })).toBe('Chrome');
    expect(browserName({ userAgent: CHROME_AGENT, brands: brands(' ') })).toBe('Chrome');
    expect(
      browserName({ userAgent: CHROME_AGENT, brands: [{ brand: 42 as unknown as string }] }),
    ).toBe('Chrome');
  });

  it('reads this browser when asked without signals', () => {
    expect(typeof browserName()).toBe('string');
  });
});
