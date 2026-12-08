import { describe, expect, it } from 'vitest';
import { createBackup, listWindows, readImportFile, type ImportWindow } from '../backup';
import { listId, TestTree } from '../tree/test-tree';
import { MAIN_LIST } from '../tree/types';
import { chosenState, groupWindows } from './window-groups';

const names = { main: 'My list', locked: 'Private list' };
const home = listId('home');
const test = listId('test');
const secret = listId('secret');

const window = (id: string, list = MAIN_LIST): ImportWindow => ({
  id,
  label: id,
  named: false,
  tabs: 1,
  wasOpen: false,
  listId: list,
});

const ids = (groups: ReturnType<typeof groupWindows>) =>
  groups?.map((group) => ({
    name: group.name,
    locked: group.locked,
    windows: group.windows.map((w) => w.id),
  }));

describe('the windows of an import, by list', () => {
  it('a file without lists, all in one: one flat list, no groups', () => {
    expect(groupWindows({}, [window('a'), window('b')], names)).toBeUndefined();
    expect(groupWindows({}, [], names)).toBeUndefined();
  });

  it("OneTab's list reads flat, however many windows", () => {
    const text = ['https://a.example/ | A', '', 'https://b.example/ | B'].join('\n');
    const { backup } = readImportFile(text);
    expect(listWindows(backup)).toHaveLength(2);
    expect(groupWindows(backup, listWindows(backup), names)).toBeUndefined();
  });

  it('a backup that names its lists: grouped by them, also when it is one', () => {
    const lists = [
      { id: MAIN_LIST, name: 'Home' },
      { id: test, name: 'Test' },
    ];
    expect(ids(groupWindows({ lists }, [window('a')], names))).toEqual([
      { name: 'Home', locked: false, windows: ['a'] },
    ]);
    // Interleaved in the file: each list's windows together, lists by their first window.
    const windows = [window('t1', test), window('a'), window('t2', test)];
    expect(ids(groupWindows({ lists }, windows, names))).toEqual([
      { name: 'Test', locked: false, windows: ['t1', 't2'] },
      { name: 'Home', locked: false, windows: ['a'] },
    ]);
  });

  it('lists without a name: the main list by its word, another by its id', () => {
    const windows = [window('a'), window('h', home)];
    expect(ids(groupWindows({}, windows, names))).toEqual([
      { name: 'My list', locked: false, windows: ['a'] },
      { name: 'home', locked: false, windows: ['h'] },
    ]);
    expect(
      ids(groupWindows({ lists: [{ id: MAIN_LIST, name: '' }] }, [window('a')], names)),
    ).toEqual([{ name: 'My list', locked: false, windows: ['a'] }]);
  });

  it('a private list still sealed: "Private list", nothing from inside, after the others', () => {
    const backup = {
      lists: [{ id: secret, name: 'Hidden name', private: true }],
      sealed: [{ listId: secret, data: 'x' }],
    };
    const groups = groupWindows(backup, [window('a')], names);
    expect(ids(groups)).toEqual([
      { name: 'My list', locked: false, windows: ['a'] },
      { name: 'Private list', locked: true, windows: [] },
    ]);
    expect(JSON.stringify(groups)).not.toContain('Hidden name');
    // Only sealed lists, nothing else: still a group, so that it shows what is there.
    expect(ids(groupWindows({ sealed: [{ listId: secret, data: 'x' }] }, [], names))).toEqual([
      { name: 'Private list', locked: true, windows: [] },
    ]);
  });

  it('an entry in the clear for a list the file has sealed: still no name', () => {
    const backup = {
      lists: [{ id: secret, name: 'Hidden name' }],
      sealed: [{ listId: secret, data: 'x' }],
    };
    expect(ids(groupWindows(backup, [window('s', secret)], names))).toEqual([
      { name: 'Private list', locked: true, windows: ['s'] },
    ]);
  });

  it('a private list opened with its key: its name, like any list', () => {
    const backup = { lists: [{ id: secret, name: 'Diary', private: true }] };
    expect(ids(groupWindows(backup, [window('s', secret)], names))).toEqual([
      { name: 'Diary', locked: false, windows: ['s'] },
    ]);
  });

  it('a backup written by Tab-Bat with two lists', () => {
    const tree = new TestTree();
    tree.window('w1', { name: 'Work' });
    tree.tab('t1', 'w1', { url: 'https://a.example/' });
    tree.window('w2', { listId: test });
    tree.tab('t2', 'w2', { url: 'https://b.example/', title: 'B' });
    const backup = createBackup([...tree.nodes.values()], 1, [
      { id: MAIN_LIST, name: 'Home' },
      { id: test, name: 'Test' },
    ]);
    expect(ids(groupWindows(backup, listWindows(backup), names))).toEqual([
      { name: 'Home', locked: false, windows: ['w1'] },
      { name: 'Test', locked: false, windows: ['w2'] },
    ]);
  });
});

describe('what a group checkbox shows', () => {
  const windows = [window('a'), window('b')];
  it('none, some or all', () => {
    expect(chosenState(windows, new Set())).toBe('none');
    expect(chosenState(windows, new Set(['a', 'x']))).toBe('some');
    expect(chosenState(windows, new Set(['a', 'b']))).toBe('all');
    expect(chosenState([], new Set(['a']))).toBe('none');
  });
});
