/** The strip with this profile's name: only while shown, with the name read out. */
import { render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { colorOf } from '@/lib/profile';
import { profileSetting } from '@/lib/settings';
import ProfileStrip from './ProfileStrip.svelte';

beforeEach(() => fakeBrowser.reset());

describe('ProfileStrip', () => {
  it('shows nothing while off, the name in its color while on, nothing again when off', async () => {
    const { container } = render(ProfileStrip);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent?.trim()).toBe('');

    await profileSetting.setValue({ show: true, name: 'Work', color: 'red' });
    await vi.waitFor(() => screen.getByText('Work'));
    const strip = container.querySelector<HTMLElement>('.profile')!;
    expect(strip.textContent).toBe(`${t.tree.profileLabel}Work`);
    expect(strip.style.getPropertyValue('--profile-light')).toBe(colorOf('red').light.fill);
    expect(strip.style.getPropertyValue('--profile-dark')).toBe(colorOf('red').dark.fill);

    await profileSetting.setValue({ show: false, name: 'Work', color: 'red' });
    await vi.waitFor(() => expect(container.querySelector('.profile')).toBeNull());
  });
});
