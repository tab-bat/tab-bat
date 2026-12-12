import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { treeTitle, type ShownProfile } from './profile';
import { followPageProfile, followProfile } from './profile-page';
import { profileSetting } from './settings';

beforeEach(() => fakeBrowser.reset());

describe('followProfile', () => {
  it('says the profile once read and on each change of its look, until stopped', async () => {
    const seen: (string | undefined)[] = [];
    const stop = followProfile((profile) => seen.push(profile?.name));
    await expect.poll(() => seen).toEqual([undefined]);
    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await expect.poll(() => seen).toEqual([undefined, 'Work']);
    stop();
    await profileSetting.setValue({ show: true, name: 'Home', color: 'red' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).toEqual([undefined, 'Work']);
  });
});

describe('followProfile, first read and change', () => {
  it('drops a first read that ends after a change was seen', async () => {
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    const seen: (string | undefined)[] = [];
    const stop = followProfile((profile) => seen.push(profile?.name));
    await profileSetting.setValue({ show: true, name: 'Home', color: 'red' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen).toEqual(['Home']);
    stop();
  });
});

/** A page's title and icon, with drawings that wait until let go. */
function page() {
  const state = { title: '', icon: '/icon/32.png' };
  const waiting: { profile: ShownProfile; done: (href: string) => void; fail: () => void }[] = [];
  const stop = followPageProfile({
    title: (profile) => treeTitle('1.5.0', profile),
    setTitle: (title) => (state.title = title),
    setIcon: (href) => (state.icon = href),
    plainIcon: '/icon/32.png',
    drawIcon: (profile) =>
      new Promise((resolve, reject) =>
        waiting.push({ profile, done: resolve, fail: () => reject(new Error('no canvas')) }),
      ),
  });
  return { state, waiting, stop };
}

describe('followPageProfile', () => {
  it('names the profile in the title and draws the icon; off, both as before', async () => {
    const { state, waiting, stop } = page();
    await expect.poll(() => state.title).toBe('Tab-Bat 1.5.0');
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await expect.poll(() => state.title).toBe('Tab-Bat · Work · 1.5.0');
    await expect.poll(() => waiting.length).toBe(1);
    waiting[0]!.done('data:work');
    await expect.poll(() => state.icon).toBe('data:work');
    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await expect.poll(() => state).toEqual({ title: 'Tab-Bat 1.5.0', icon: '/icon/32.png' });
    stop();
  });

  it('drops an icon drawn for an older look, and keeps the plain one when drawing fails', async () => {
    const { state, waiting, stop } = page();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await expect.poll(() => waiting.length).toBe(1);
    await profileSetting.setValue({ show: true, name: 'Home', color: 'green' });
    await expect.poll(() => waiting.length).toBe(2);
    waiting[1]!.done('data:home');
    waiting[0]!.done('data:work');
    await expect.poll(() => state.icon).toBe('data:home');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.icon).toBe('data:home');

    await profileSetting.setValue({ show: true, name: 'Away', color: 'gray' });
    await expect.poll(() => waiting.length).toBe(3);
    await profileSetting.setValue({ show: true, name: 'Later', color: 'gray' });
    await expect.poll(() => waiting.length).toBe(4);
    // A failure of a drawing no longer wanted changes nothing.
    waiting[2]!.fail();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.icon).toBe('data:home');
    waiting[3]!.fail();
    await expect.poll(() => state.icon).toBe('/icon/32.png');
    expect(state.title).toBe('Tab-Bat · Later · 1.5.0');
    stop();
  });
});
