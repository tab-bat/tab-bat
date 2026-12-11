/**
 * Leaving a private list, as the user sees the question: a list nothing of which is kept on
 * this device offers no copy to take along, since one made here would hold none of its entries.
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
    void dialog.open({ id: 'list-a', name: 'Diary' });
    await tick();
    expect(screen.queryByText('Take a copy along')).not.toBeNull();
    expect(screen.queryByText(/Nothing of this list is kept on this device/)).toBeNull();
  });

  it('offers no copy for a list nothing of which is kept here, and says why', async () => {
    const dialog = show();
    const answer = dialog.open({ id: 'list-a', name: 'Diary', nothingHere: true });
    await tick();
    expect(screen.queryByText('Take a copy along')).toBeNull();
    expect(screen.queryByText(/Nothing of this list is kept on this device/)).not.toBeNull();
    expect(screen.queryByText(/Hide on this device/)).not.toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Leave list', hidden: true }));
    expect(await answer).toEqual({ mode: 'none' });
  });
});
