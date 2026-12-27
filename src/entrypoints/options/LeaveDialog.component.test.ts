/**
 * Leaving a private list, as the user sees the question: a list none of whose entries this
 * device holds offers no copy to take along, since one made here would be empty.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import LeaveDialog from './LeaveDialog.svelte';

function show() {
  const { component } = render(LeaveDialog, {
    loadKey: () => Promise.resolve('TBK-key'),
  });
  return component;
}

describe('the question before leaving a private list', () => {
  it('offers a copy for a list whose entries are kept here', async () => {
    const dialog = show();
    void dialog.open({ id: 'list-a', name: 'Diary', openPrivately: false });
    await tick();
    expect(screen.queryByText('Take a copy along')).not.toBeNull();
    expect(screen.queryByText(/This device holds none of this list’s entries/)).toBeNull();
  });

  it('offers no copy for a list none of whose entries are here, and says why', async () => {
    const dialog = show();
    const answer = dialog.open({
      id: 'list-a',
      name: 'Diary',
      openPrivately: false,
      noCopy: 'empty',
    });
    await tick();
    expect(screen.queryByText('Take a copy along')).toBeNull();
    expect(screen.queryByText(/This device holds none of this list’s entries/)).not.toBeNull();
    expect(screen.queryByText(/Hide on this device/)).not.toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Leave list', hidden: true }));
    expect(await answer).toEqual({ mode: 'none' });
  });

  it('says that its open windows close, or that its private windows stay', async () => {
    const dialog = show();
    void dialog.open({ id: 'list-a', name: 'Diary', openPrivately: false });
    await tick();
    expect(screen.queryByText(/Its open windows close/)).not.toBeNull();
    void dialog.open({ id: 'list-a', name: 'Diary', openPrivately: true });
    await tick();
    expect(screen.queryByText(/Its open private windows stay open/)).not.toBeNull();
  });

  it('offers no copy for a list whose entries here cannot be read, and says so', async () => {
    const dialog = show();
    void dialog.open({ id: 'list-a', name: 'Diary', openPrivately: false, noCopy: 'damaged' });
    await tick();
    expect(screen.queryByText('Take a copy along')).toBeNull();
    expect(screen.queryByText(/cannot be read, so no copy can be taken along/)).not.toBeNull();
  });
});
