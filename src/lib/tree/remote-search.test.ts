import { describe, expect, it } from 'vitest';
import { remoteHitKey, remoteHits, searchWords, tabMatches, textMatches } from './remote-search';
import { Tree } from './tree';
import type { TabNode } from './types';
import { ROOT_ID } from './types';

const tab = (id: string, title: string, extra: Partial<TabNode> = {}) =>
  ({
    id,
    type: 'tab',
    chromeTabId: null,
    url: `https://${id}.example`,
    title,
    pinned: false,
    active: false,
    ...extra,
  }) as const;

/** Another computer's tree: a named window, an unnamed one, an archived one, an empty one. */
function remoteTree(): Tree {
  const tree = Tree.empty();
  tree.insert(
    { id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0, name: 'Vacation Italy' },
    ROOT_ID,
  );
  tree.insert(tab('hotel', 'Hotel by the lake'), 'w1');
  tree.insert(tab('train', 'Train to Rome'), 'w1');
  tree.insert({ id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  tree.insert({ id: 'n', type: 'note', text: 'Note' }, 'w2');
  tree.insert(tab('rome', 'Rome travel guide', { note: 'Plan vacation' }), 'n');
  tree.insert(tab('work', 'Work'), 'w2');
  tree.insert(
    { id: 'w3', type: 'window', chromeWindowId: null, createdAt: 0, archivedAt: 5 },
    ROOT_ID,
  );
  tree.insert(tab('old', 'Old Rome'), 'w3');
  tree.insert(
    { id: 'w4', type: 'window', chromeWindowId: null, createdAt: 0, name: 'Empty Rome' },
    ROOT_ID,
  );
  return tree;
}

describe('search in read-only trees', () => {
  it('words in lower case, without empty ones', () => {
    expect(searchWords('  Rome   TRAIN ')).toEqual(['rome', 'train']);
    expect(searchWords('   ')).toEqual([]);
  });

  it('every word somewhere in the texts, in any case', () => {
    expect(textMatches(['rome', 'train'], 'Train to', undefined, 'ROME')).toBe(true);
    expect(textMatches(['rome', 'bus'], 'Train to Rome')).toBe(false);
    expect(textMatches([], 'x')).toBe(true);
    const node = (extra: Partial<TabNode> = {}): TabNode => ({
      ...tab('x', 'X', extra),
      parentId: 'w',
      children: [],
    });
    expect(tabMatches(['plan'], node({ note: 'Plan vacation' }))).toBe(true);
    expect(tabMatches(['example'], node())).toBe(true);
  });

  const remotes = [{ machine: { id: 'pc' }, nodes: [...remoteTree().all()] }];
  const ids = (words: string) => remoteHits(remotes, searchWords(words)).map((h) => h.nodeId);

  it('a window by its name, else its tabs; archived and empty windows left out', () => {
    expect(ids('vacation')).toEqual(['w1', 'rome']);
    expect(ids('rome')).toEqual(['train', 'rome']);
    expect(ids('lake hotel')).toEqual(['hotel']);
    expect(ids('nothing')).toEqual([]);
    expect(ids('')).toEqual([]);
  });

  it('hits carry the computer and a key of their own; a computer with an error is skipped', () => {
    const hits = remoteHits(
      [
        { machine: { id: 'b' }, nodes: [...remoteTree().all()], error: 'offline' },
        { machine: { id: 'a' }, nodes: [...remoteTree().all()] },
      ],
      ['hotel'],
    );
    expect(hits).toEqual([{ key: remoteHitKey('a', 'hotel'), machineId: 'a', nodeId: 'hotel' }]);
    expect(remoteHitKey('a', 'x')).not.toBe(remoteHitKey('b', 'x'));
  });

  it('a tree with missing nodes does not break the search', () => {
    const nodes = [...remoteTree().all()].filter((n) => n.id !== 'train' && n.id !== 'w2');
    expect(remoteHits([{ machine: { id: 'pc' }, nodes }], ['rome'])).toEqual([]);
  });
});
