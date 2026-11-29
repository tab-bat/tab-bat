import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from './index';

/** The setup's texts that depend on the browser and the settings. */
describe('the setup texts', () => {
  afterEach(() => setLocale('en'));

  it('name only the ways the side panel opens here', () => {
    expect(t.setup.placePanelHow(true, 'Alt+Shift+S', false)).toBe(
      'It opens when you ask: from the quick list at the toolbar icon, with Alt+Shift+S or from Chrome’s side panel menu. Chrome never opens it when the browser starts.',
    );
    expect(t.setup.placePanelHow(false, '', true)).toBe(
      'It opens when you ask: with a shortcut or from Firefox’s sidebar menu.',
    );
    setLocale('de');
    expect(t.setup.placePanelHow(true, 'Alt+Umschalt+S', true)).toBe(
      'Sie öffnet sich, wenn du willst: aus der Schnellwahl am Symbol in der Symbolleiste, mit Alt+Umschalt+S oder über das Seitenleisten-Menü von Firefox.',
    );
  });

  it('offer a folder as storage location only where the browser has folders', () => {
    expect(t.setup.backupText(true)).toContain('a folder, WebDAV or a Tab-Bat server');
    expect(t.setup.backupText(false)).toBe(
      'Set up a storage location: WebDAV or a Tab-Bat server.',
    );
    setLocale('de');
    expect(t.setup.backupText(false)).toBe(
      'Richte einen Speicherort ein: WebDAV oder einen Tab-Bat-Server.',
    );
  });
});
