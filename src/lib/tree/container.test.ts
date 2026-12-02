import { describe, expect, it } from 'vitest';
import { containerOf, hasContainerTabs, isContainerId, showsContainerMark } from './container';
import { TestTree } from './test-tree';

describe('Firefox containers', () => {
  it('keeps real containers only, never the default or a private store', () => {
    expect(containerOf('firefox-container-1')).toBe('firefox-container-1');
    expect(containerOf('firefox-container-1234567890')).toBe('firefox-container-1234567890');
    expect(containerOf('firefox-default')).toBeUndefined();
    expect(containerOf('firefox-private')).toBeUndefined();
    expect(containerOf(undefined)).toBeUndefined();
    expect(containerOf(3)).toBeUndefined();
    // Chrome's cookie store ids are numbers as text.
    expect(containerOf('0')).toBeUndefined();
  });

  it('checks a container id from outside', () => {
    expect(isContainerId('firefox-container-7')).toBe(true);
    expect(isContainerId('firefox-container-')).toBe(false);
    expect(isContainerId('firefox-container-12345678901')).toBe(false);
    expect(isContainerId(' firefox-container-7')).toBe(false);
    expect(isContainerId('firefox-container-7/../x')).toBe(false);
    expect(isContainerId({})).toBe(false);
  });

  it('knows whether any tab of the tree is in a container', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1 });
    expect(hasContainerTabs(tree.nodes.values())).toBe(false);
    tree.tab('b', 'w', { container: 'firefox-default' });
    expect(hasContainerTabs(tree.nodes.values())).toBe(false);
    tree.tab('c', 'w', { container: 'firefox-container-4' });
    expect(hasContainerTabs(tree.nodes.values())).toBe(true);
  });

  it('marks a tab in a container in Firefox only, open or saved', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1, container: 'firefox-container-2' });
    tree.tab('b', 'w', { container: 'firefox-container-3' });
    tree.tab('c', 'w', { chromeTabId: 2 });
    tree.tab('d', 'w', { container: 'firefox-default' });
    const node = (id: string) => tree.nodes.get(id)!;
    expect(showsContainerMark(node('a'), true)).toBe(true);
    expect(showsContainerMark(node('b'), true)).toBe(true);
    expect(showsContainerMark(node('c'), true)).toBe(false);
    expect(showsContainerMark(node('d'), true)).toBe(false);
    expect(showsContainerMark(node('w'), true)).toBe(false);
    // Chrome: a backup from Firefox keeps the field, the row shows nothing.
    expect(showsContainerMark(node('a'), false)).toBe(false);
  });
});
