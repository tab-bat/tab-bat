/** "This profile": off by default, the device's name suggested, values kept when off. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { MAX_PROFILE_NAME_LENGTH } from '@/lib/limits';
import { profileSetting, syncSetting } from '@/lib/settings';
import Profile from './Profile.svelte';

beforeEach(() => fakeBrowser.reset());

const box = () =>
  screen.getByRole('checkbox', { name: new RegExp(t.options.profileShow) }) as HTMLInputElement;
const nameField = () =>
  screen.getByRole('textbox', {
    name: new RegExp(`^${t.options.profileName}`),
  }) as HTMLInputElement;
const color = (id: 'red' | 'blue') =>
  screen.getByRole('radio', { name: t.options.profileColors[id] }) as HTMLInputElement;

describe('Profile', () => {
  it('is off by default, with the first color and no name', async () => {
    render(Profile);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(box().checked).toBe(false);
    expect(nameField().value).toBe('');
    expect(color('blue').checked).toBe(true);
  });

  it('switched on, takes the device name as the name; name and color are stored', async () => {
    await syncSetting.setValue({ ...syncSetting.fallback, machineName: ' Laptop ' });
    render(Profile);
    await vi.waitFor(() => expect(nameField().placeholder).toBe('Laptop'));
    await fireEvent.click(box());
    await vi.waitFor(async () =>
      expect(await profileSetting.getValue()).toEqual({
        show: true,
        name: 'Laptop',
        color: 'blue',
      }),
    );
    await fireEvent.change(nameField(), { target: { value: '  Work   stuff ' } });
    await fireEvent.click(color('red'));
    await vi.waitFor(async () =>
      expect(await profileSetting.getValue()).toEqual({
        show: true,
        name: 'Work stuff',
        color: 'red',
      }),
    );
  });

  it('the name field takes no more than is kept, and shows the name as it is kept', async () => {
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    render(Profile);
    await vi.waitFor(() => expect(nameField().value).toBe('Work'));
    expect(nameField().maxLength).toBe(MAX_PROFILE_NAME_LENGTH);
    await fireEvent.change(nameField(), { target: { value: 'Work  ' } });
    expect(nameField().value).toBe('Work');
  });

  it('switched off, keeps name and color; on again, keeps the name it had', async () => {
    await syncSetting.setValue({ ...syncSetting.fallback, machineName: 'Laptop' });
    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    render(Profile);
    await vi.waitFor(() => expect(box().checked).toBe(true));
    expect(nameField().value).toBe('Work');
    expect(color('red').checked).toBe(true);
    await fireEvent.click(box());
    await vi.waitFor(async () =>
      expect(await profileSetting.getValue()).toEqual({ show: false, name: 'Work', color: 'red' }),
    );
    await fireEvent.click(box());
    await vi.waitFor(async () =>
      expect(await profileSetting.getValue()).toEqual({ show: true, name: 'Work', color: 'red' }),
    );
  });
});
