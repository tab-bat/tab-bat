/** The two settings for dragging under Appearance: the defaults are shown, a choice is stored. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { dropBlockSetting, dropPreviewSetting } from '@/lib/settings';
import DropBlock from './DropBlock.svelte';
import DropPreview from './DropPreview.svelte';

beforeEach(() => fakeBrowser.reset());

const radio = (name: string) =>
  screen.getByRole('radio', {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
  }) as HTMLInputElement;

describe('DropPreview', () => {
  it('only the mark by default; a choice is stored', async () => {
    render(DropPreview);
    await vi.waitFor(() => expect(radio(t.options.dropPreviewChoices.off).checked).toBe(true));
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    await fireEvent.click(radio(t.options.dropPreviewChoices.placeholder));
    await vi.waitFor(async () => expect(await dropPreviewSetting.getValue()).toBe('placeholder'));
  });

  it('shows what is stored, each choice with its picture', async () => {
    await dropPreviewSetting.setValue('preview');
    const { container } = render(DropPreview);
    await vi.waitFor(() => expect(radio(t.options.dropPreviewChoices.preview).checked).toBe(true));
    const pictures = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(pictures.some((src) => src?.includes('drop-preview-placeholder'))).toBe(true);
  });
});

it('a choice this version does not have shows as the default', async () => {
  await dropPreviewSetting.setValue('copy' as never);
  await dropBlockSetting.setValue('glow' as never);
  render(DropPreview);
  render(DropBlock);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(radio(t.options.dropPreviewChoices.off).checked).toBe(true);
  expect(radio(t.options.dropBlockChoices.off).checked).toBe(true);
});

describe('DropBlock', () => {
  it('not shown by default; a choice is stored', async () => {
    render(DropBlock);
    await vi.waitFor(() => expect(radio(t.options.dropBlockChoices.off).checked).toBe(true));
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    await fireEvent.click(radio(t.options.dropBlockChoices.barTint));
    await vi.waitFor(async () => expect(await dropBlockSetting.getValue()).toBe('barTint'));
  });

  it('shows what is stored', async () => {
    await dropBlockSetting.setValue('bar');
    render(DropBlock);
    await vi.waitFor(() => expect(radio(t.options.dropBlockChoices.bar).checked).toBe(true));
  });
});
