/** "Clear archive": what its question says before anything is deleted. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import { TestTree } from '@/lib/tree/test-tree';
import { confirmAction } from '@/lib/ui/ask.svelte';
import { connectedView } from '@/test/view';
import Archive from './Archive.svelte';

vi.mock('@/lib/ui/ask.svelte', async (original) => ({
  ...(await original<typeof import('@/lib/ui/ask.svelte')>()),
  confirmAction: vi.fn(() => Promise.resolve(false)),
}));

it('says how many of the windows hold something the user chose to keep; no deletes nothing', async () => {
  const tree = new TestTree();
  tree.window('named', { archivedAt: 3, name: 'Trip' });
  tree.window('noted', { archivedAt: 2 });
  tree.window('plain', { archivedAt: 1 });
  tree.tab('named-1', 'named');
  tree.tab('noted-1', 'noted', { note: 'read this' });
  tree.tab('plain-1', 'plain');
  const { client, sent } = connectedView(tree.nodes);
  client.archiveOpen = true;
  const { rerender } = render(Archive, { client, windowIds: ['named', 'noted', 'plain'] });

  await fireEvent.click(await screen.findByRole('button', { name: t.dialogs.clearArchive }));
  expect(vi.mocked(confirmAction)).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: 'Delete all 3 archived windows?',
      text: '2 of them have a name, a mark or a note. Undo (Ctrl+Z) brings them back.',
    }),
  );
  await rerender({ client, windowIds: ['plain'] });
  await fireEvent.click(screen.getByRole('button', { name: t.dialogs.clearArchive }));
  expect(vi.mocked(confirmAction)).toHaveBeenLastCalledWith(
    expect.objectContaining({
      title: 'Delete the archived window?',
      text: 'Undo (Ctrl+Z) brings it back.',
    }),
  );
  await rerender({ client, windowIds: ['named'] });
  await fireEvent.click(screen.getByRole('button', { name: t.dialogs.clearArchive }));
  expect(vi.mocked(confirmAction)).toHaveBeenLastCalledWith(
    expect.objectContaining({
      text: 'It has a name, a mark or a note. Undo (Ctrl+Z) brings it back.',
    }),
  );
  expect(sent).toEqual([]);
});
