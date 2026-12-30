import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { setLocale } from '../i18n/locale';
import { placeKeyState, placeKeyText, type PlaceKeyFacts } from './place-key';

afterEach(() => setLocale('en'));

const facts = (more: Partial<PlaceKeyFacts> = {}): PlaceKeyFacts => ({
  check: false,
  keyHere: false,
  fits: false,
  onlyOwn: false,
  sealedOther: false,
  ...more,
});

describe('placeKeyState', () => {
  it('empty: no key check there and no key here, so this device makes the key', () => {
    expect(placeKeyState(facts())).toBe('empty');
    // What else lies there does not make a key here: only a key check says "in use".
    expect(placeKeyState(facts({ onlyOwn: true }))).toBe('empty');
  });

  it('a place without a key check takes the key here', () => {
    expect(placeKeyState(facts({ keyHere: true }))).toBe('fits');
  });

  it('encrypted files but no key check: unknown, with and without a key here, never empty', () => {
    expect(placeKeyState(facts({ sealedOther: true }))).toBe('unknown');
    expect(placeKeyState(facts({ sealedOther: true, keyHere: true }))).toBe('unknown');
    // Only this device's own: they go aside, as with another key.
    expect(placeKeyState(facts({ sealedOther: true, onlyOwn: true }))).toBe('empty');
    expect(placeKeyState(facts({ sealedOther: true, onlyOwn: true, keyHere: true }))).toBe('own');
  });

  it('in use: a key check there and no key here, whatever else is known', () => {
    expect(placeKeyState(facts({ check: true }))).toBe('in-use');
    // Without a key here nothing can fit, and own files do not let a new key in.
    expect(placeKeyState(facts({ check: true, onlyOwn: true }))).toBe('in-use');
    expect(placeKeyState(facts({ check: true, fits: true }))).toBe('in-use');
  });

  it('the key here fits the key check there', () => {
    expect(placeKeyState(facts({ check: true, keyHere: true, fits: true }))).toBe('fits');
    expect(placeKeyState(facts({ check: true, keyHere: true, fits: true, onlyOwn: true }))).toBe(
      'fits',
    );
  });

  it('in use with another key, unless only this device’s files are there', () => {
    expect(placeKeyState(facts({ check: true, keyHere: true }))).toBe('other-key');
    expect(placeKeyState(facts({ check: true, keyHere: true, onlyOwn: true }))).toBe('own');
  });
});

describe('placeKeyText', () => {
  it('in use: asks for its key here and says where a device that has it shows it', () => {
    const text = placeKeyText('in-use', 'code', true);
    expect(text).toContain('already used by other devices');
    expect(text).toContain('TBK-…');
    expect(text).toContain('let one of those devices confirm this one');
    expect(text).toContain(
      `Settings → ${t.options.pages.data} → ${t.options.storageHeading} → ${t.options.keyHeading} → “${t.options.syncShowKey}”`,
    );
  });

  it('offers joining only where it works', () => {
    expect(placeKeyText('in-use', 'code', false)).not.toContain('confirm');
    expect(placeKeyText('other-key', 'code', false)).not.toContain('confirm');
    expect(placeKeyText('other-key', 'code', true)).toContain('confirm');
  });

  it('in use with another key: says so, and that this device then uses that key', () => {
    const text = placeKeyText('other-key', 'code', true);
    expect(text).toContain('another key than this device’s');
    expect(text).toContain(`“${t.options.syncShowKey}”`);
  });

  it('a passphrase: asks for that, with no key to show', () => {
    for (const state of ['in-use', 'other-key'] as const) {
      const text = placeKeyText(state, 'passphrase', true);
      expect(text).toContain('passphrase');
      expect(text).not.toContain('TBK');
      expect(text).not.toContain(t.options.syncShowKey);
    }
  });

  it('in German, with the path as the settings name it', () => {
    setLocale('de');
    const text = placeKeyText('in-use', 'code', true);
    expect(text).toContain('schon von anderen Geräten genutzt');
    expect(text).toContain(
      `Einstellungen → ${t.options.pages.data} → ${t.options.storageHeading} → ${t.options.keyHeading} → „${t.options.syncShowKey}“`,
    );
    expect(placeKeyText('other-key', 'passphrase', false)).toContain('Passphrase');
  });
});
