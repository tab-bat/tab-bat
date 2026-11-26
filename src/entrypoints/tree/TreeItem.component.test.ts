/**
 * A row of the tree, rendered with a real `TreeClient` behind a fake connection to the
 * background: naming a window and editing a note, as the keyboard does it.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { FromViewMessage } from '@/lib/messages';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';
import TreeItem from './TreeItem.svelte';

/** A view of a window with a tab and a note; what it sent to the background. */
function view() {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1, name: 'Old name' });
  tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
  tree.note('n', 'w', { text: 'A note' });
  return connectedView(tree.nodes);
}

const renames = (sent: FromViewMessage[]) => sent.filter((m) => m.type === 'rename');

describe('renaming in a row', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('the rename button opens the name, Enter sends the new one', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'w' });
    await fireEvent.click(screen.getByRole('button', { name: 'Name window' }));
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    expect(input.value).toBe('Old name');
    expect(document.activeElement).toBe(input);
    await fireEvent.input(input, { target: { value: 'Work' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'w', name: 'Work' }]);
    expect(client.renamingId).toBeUndefined();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('Escape keeps the old name and sends nothing', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'w' });
    client.startRename('w');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    await fireEvent.input(input, { target: { value: 'Typo' } });
    await fireEvent.keyDown(input, { key: 'Escape' });
    expect(renames(sent)).toEqual([]);
    expect(client.renamingId).toBeUndefined();
  });

  it('Enter and Escape of an input method composing the name leave the field open', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'w' });
    client.startRename('w');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    await fireEvent.input(input, { target: { value: 'しごと' } });
    // Enter picks the candidate, Escape drops it: neither ends the rename.
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    await fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    // Where the key is reported after the composition's end, only its code marks it.
    await fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(renames(sent)).toEqual([]);
    expect(client.renamingId).toBe('w');
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'w', name: 'しごと' }]);
  });

  it('a note: Ctrl+Enter and Escape of an input method neither save nor drop it', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'n' });
    client.startRename('n');
    const area = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
    await fireEvent.input(area, { target: { value: 'メモ' } });
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true, isComposing: true });
    await fireEvent.keyDown(area, { key: 'Escape', isComposing: true });
    expect(renames(sent)).toEqual([]);
    expect(client.renamingId).toBe('n');
  });

  it('leaving the field saves what was typed', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'w' });
    client.startRename('w');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Window name' });
    await fireEvent.input(input, { target: { value: 'Kept' } });
    await fireEvent.blur(input);
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'w', name: 'Kept' }]);
  });

  it('a note takes Enter as a new line and saves with Ctrl+Enter', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'n' });
    await fireEvent.click(screen.getByRole('button', { name: 'Edit note' }));
    const area = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
    await fireEvent.input(area, { target: { value: 'Line one\nLine two' } });
    await fireEvent.keyDown(area, { key: 'Enter' });
    expect(renames(sent)).toEqual([]);
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true });
    expect(renames(sent)).toEqual([{ type: 'rename', nodeId: 'n', name: 'Line one\nLine two' }]);
  });

  it('a note emptied and saved is deleted, not kept empty', async () => {
    const { client, sent } = view();
    render(TreeItem, { client, id: 'n' });
    client.startRename('n');
    const area = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Note' });
    await fireEvent.input(area, { target: { value: '  ' } });
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true });
    expect(sent.filter((m) => m.type === 'delete')).toEqual([{ type: 'delete', nodeId: 'n' }]);
    expect(renames(sent)).toEqual([]);
  });
});

describe('the arrow of a window row', () => {
  beforeEach(() => fakeBrowser.reset());

  it('names the window, by its name or else by what the row shows', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w', { chromeTabId: 10, title: 'Example' });
    tree.window('v', { chromeWindowId: 2, collapsed: true });
    tree.tab('b', 'v', { chromeTabId: 20, title: 'Mail' });
    const { client } = connectedView(tree.nodes);
    render(TreeItem, { client, id: 'w' });
    render(TreeItem, { client, id: 'v' });
    expect(screen.getByRole('button', { name: 'Collapse window “Work”' })).toBeTruthy();
    const unnamed = screen.getByRole('button', { name: /^Expand window “.+”$/ });
    expect(unnamed.getAttribute('aria-label')).not.toBe('Expand window “”');
  });
});
