import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { shownProfile, type ShownProfile } from '../profile';
import { profileSetting } from '../settings';
import {
  createToolbarIcon,
  followProfileIcon,
  iconMarkedItem,
  type ToolbarIconDeps,
} from './toolbar-icon';

/** The icon's writes, and the session's flag as a background before this one may have left it. */
function fakes({ marked = false as boolean | 'unreadable' } = {}) {
  const state = {
    written: [] as string[],
    logged: [] as string[],
    fail: false,
    marked,
  };
  const write = (what: string) => {
    if (state.fail) return Promise.reject(new Error('gone'));
    state.written.push(what);
    return Promise.resolve();
  };
  const deps: ToolbarIconDeps = {
    setMarked: (profile) => write(`${profile.letter} ${profile.color.id}`),
    setPlain: () => write('plain'),
    marked: {
      read: () =>
        state.marked === 'unreadable'
          ? Promise.reject(new Error('no session'))
          : Promise.resolve(state.marked),
      write: (on) => {
        state.written.push(`flag ${on}`);
        state.marked = on;
        return Promise.resolve();
      },
    },
    log: (kind) => void state.logged.push(kind),
  };
  return { state, icon: createToolbarIcon(deps) };
}

const work = shownProfile({ show: true, name: 'Work', color: 'red' }) as ShownProfile;
const home = shownProfile({ show: true, name: 'Home', color: 'green' }) as ShownProfile;

describe('the toolbar icon', () => {
  it('writes nothing while the profile was never shown: off changes nothing', async () => {
    const { state, icon } = fakes();
    await icon.changed(undefined);
    expect(state.written).toEqual([]);
  });

  it('marks the icon when shown, and puts the plain one back when no longer shown', async () => {
    const { state, icon } = fakes();
    await icon.changed(work);
    await icon.changed(shownProfile({ show: true, name: 'Work', color: 'red' }));
    await icon.changed(home);
    await icon.changed(undefined);
    expect(state.written).toEqual([
      'flag true',
      'W red',
      'flag true',
      'H green',
      'plain',
      'flag false',
    ]);
    expect(state.marked).toBe(false);
  });

  it('a background started after the letter was set writes the plain icon when off', async () => {
    const { state, icon } = fakes({ marked: true });
    await icon.changed(undefined);
    expect(state.written).toEqual(['plain', 'flag false']);
  });

  it('a session flag it cannot read counts as the letter maybe being there', async () => {
    const { state, icon } = fakes({ marked: 'unreadable' });
    await icon.changed(undefined);
    expect(state.written).toEqual(['plain', 'flag false']);
  });

  it('writes one change after another, the last one last', async () => {
    const { state, icon } = fakes();
    void icon.changed(work);
    void icon.changed(home);
    await icon.changed(undefined);
    expect(state.written.filter((w) => !w.startsWith('flag'))).toEqual([
      'W red',
      'H green',
      'plain',
    ]);
  });

  it('after a failed write, writes the same look again with the next change', async () => {
    const { state, icon } = fakes();
    state.fail = true;
    await icon.changed(work);
    expect(state.logged).toEqual(['toolbar-icon-error']);
    state.fail = false;
    await icon.changed(work);
    expect(state.written.filter((w) => !w.startsWith('flag'))).toEqual(['W red']);
  });
});

describe('followProfileIcon', () => {
  beforeEach(() => fakeBrowser.reset());

  it('follows the stored setting, as checked', async () => {
    const { state, icon } = fakes();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    followProfileIcon(icon);
    const icons = () => state.written.filter((w) => !w.startsWith('flag'));
    await expect.poll(icons).toEqual(['W red']);
    // Switched off: the plain icon; the name stays stored.
    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await expect.poll(icons).toEqual(['W red', 'plain']);
    // A damaged color falls back to the first one.
    await profileSetting.setValue({ show: true, name: 'Work', color: 42 });
    await expect.poll(icons).toEqual(['W red', 'plain', 'W blue']);
  });

  it('drops a first read that ends after a change was seen', async () => {
    const { state, icon } = fakes();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    followProfileIcon(icon);
    // Changed before the first read has answered.
    await profileSetting.setValue({ show: true, name: 'Home', color: 'green' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.written.filter((w) => !w.startsWith('flag'))).toEqual(['H green']);
  });

  it('keeps its flag in the session only', () => {
    expect(iconMarkedItem.key).toBe('session:profileIconMarked');
  });
});
