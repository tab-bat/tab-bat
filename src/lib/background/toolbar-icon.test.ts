import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { shownProfile, type ShownProfile } from '../profile';
import { profileSetting } from '../settings';
import { createToolbarIcon, followProfileIcon, type ToolbarIconDeps } from './toolbar-icon';

function fakes() {
  const state = { written: [] as string[], logged: [] as string[], fail: false };
  const write = (what: string) => {
    if (state.fail) return Promise.reject(new Error('gone'));
    state.written.push(what);
    return Promise.resolve();
  };
  const deps: ToolbarIconDeps = {
    setMarked: (profile) => write(`${profile.letter} ${profile.color.id}`),
    setPlain: () => write('plain'),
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
    expect(state.written).toEqual(['W red', 'H green', 'plain']);
  });

  it('writes one change after another, the last one last', async () => {
    const { state, icon } = fakes();
    void icon.changed(work);
    void icon.changed(home);
    await icon.changed(undefined);
    expect(state.written).toEqual(['W red', 'H green', 'plain']);
  });

  it('after a failed write, writes the same look again with the next change', async () => {
    const { state, icon } = fakes();
    state.fail = true;
    await icon.changed(work);
    expect(state.logged).toEqual(['toolbar-icon-error']);
    state.fail = false;
    await icon.changed(work);
    expect(state.written).toEqual(['W red']);
  });
});

describe('followProfileIcon', () => {
  beforeEach(() => fakeBrowser.reset());

  it('follows the stored setting, as checked', async () => {
    const { state, icon } = fakes();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    followProfileIcon(icon);
    await expect.poll(() => state.written).toEqual(['W red']);
    // Switched off: the plain icon; the name stays stored.
    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await expect.poll(() => state.written).toEqual(['W red', 'plain']);
    // A damaged color falls back to the first one.
    await profileSetting.setValue({ show: true, name: 'Work', color: 42 });
    await expect.poll(() => state.written).toEqual(['W red', 'plain', 'W blue']);
  });
});
