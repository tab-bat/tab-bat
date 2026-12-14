import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { storedIconFor, type IconMark, type IconSize, type StoredIcon } from './icon-mark';
import { treeTitle, type ShownProfile } from './profile';
import { followPageProfile, followProfile, followToolbarIconDrawing } from './profile-page';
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

/** The toolbar icon drawn by a page: its store, and drawings that wait until let go. */
function toolbar() {
  const state = { stored: null as unknown, writes: [] as StoredIcon[], failRead: false };
  const waiting: { mark: IconMark; done: () => void; fail: () => void }[] = [];
  const pixelsOf = (mark: IconMark): Record<IconSize, Uint8ClampedArray> => ({
    16: new Uint8ClampedArray(16 * 16 * 4).fill(mark.letter.charCodeAt(0)),
    32: new Uint8ClampedArray(32 * 32 * 4).fill(mark.letter.charCodeAt(0)),
  });
  const stop = followToolbarIconDrawing({
    read: () =>
      state.failRead ? Promise.reject(new Error('no storage')) : Promise.resolve(state.stored),
    draw: (mark) =>
      new Promise((resolve, reject) =>
        waiting.push({
          mark,
          done: () => resolve(pixelsOf(mark)),
          fail: () => reject(new Error('no canvas')),
        }),
      ),
    write: (icon) => {
      state.writes.push(icon);
      state.stored = icon;
      return Promise.resolve();
    },
  });
  return { state, waiting, stop };
}

describe('followToolbarIconDrawing', () => {
  it('draws the toolbar icon for the profile shown and stores it for the background', async () => {
    const { state, waiting, stop } = toolbar();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(waiting).toEqual([]);
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await expect.poll(() => waiting.length).toBe(1);
    waiting[0]!.done();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0]!.mark).toEqual(waiting[0]!.mark);
    expect(storedIconFor(state.stored, waiting[0]!.mark)).toEqual(state.writes[0]);
    // Off: nothing drawn, the stored one stays for when it is on again.
    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(waiting).toHaveLength(1);
    expect(state.writes).toHaveLength(1);
    stop();
  });

  it('a page opened with a fitting icon stored draws nothing', async () => {
    const first = toolbar();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await expect.poll(() => first.waiting.length).toBe(1);
    first.waiting[0]!.done();
    await expect.poll(() => first.state.writes.length).toBe(1);
    first.stop();
    const second = toolbar();
    second.state.stored = first.state.stored;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(second.waiting).toEqual([]);
    second.stop();
  });

  it('a drawing for an older look is not stored; a failed one stores nothing', async () => {
    const { state, waiting, stop } = toolbar();
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await expect.poll(() => waiting.length).toBe(1);
    await profileSetting.setValue({ show: true, name: 'Home', color: 'green' });
    await expect.poll(() => waiting.length).toBe(2);
    waiting[1]!.done();
    waiting[0]!.done();
    await expect.poll(() => state.writes.length).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.writes.map((icon) => icon.mark.letter)).toEqual(['H']);

    await profileSetting.setValue({ show: true, name: 'Away', color: 'gray' });
    await expect.poll(() => waiting.length).toBe(3);
    waiting[2]!.fail();
    state.failRead = true;
    await profileSetting.setValue({ show: true, name: 'Later', color: 'gray' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(waiting).toHaveLength(3);
    expect(state.writes).toHaveLength(1);
    stop();
  });
});
