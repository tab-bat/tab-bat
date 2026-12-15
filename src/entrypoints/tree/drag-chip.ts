/**
 * The compact drag image (experiment 9 in Labs): instead of the browser's picture of the
 * dragged row, a small chip at the pointer with the entry's icon and name, or for several
 * entries how many. It is made for the start of a drag only: the browser takes its picture
 * then, so the chip is put in the page out of view (Firefox draws only an element that is in
 * the page) and taken out again right after. Nothing of it is stored or logged.
 */
import { t } from '@/lib/i18n';
import { chipWords, entryName, shortened } from '@/lib/tree/drop-place';
import type { WindowLabelMode } from '@/lib/tree/labels';
import type { NodeId, TreeNode } from '@/lib/tree/types';

/** The longest name the chip shows; longer ones end in "…". */
export const CHIP_NAME_MAX = 32;

/** The words on the chip: the one entry's name (or its kind), or how many there are. */
export function chipText(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  dragged: readonly NodeId[],
  mode: WindowLabelMode,
): string {
  const words = chipWords(nodes, dragged);
  if (!words) return '';
  switch (words.kind) {
    case 'tabs':
      return t.common.tabs(words.count);
    case 'windows':
      return t.common.windows(words.count);
    case 'entries':
      return t.tree.dragEntries(words.count);
    case 'one': {
      const name = entryName(nodes, words.id, mode);
      if (name) return shortened(name, CHIP_NAME_MAX);
      const type = nodes.get(words.id)?.type;
      return type === 'window'
        ? t.treeItem.kindWindow
        : type === 'note'
          ? t.treeItem.kindNote
          : type === 'separator'
            ? t.treeItem.kindSeparator
            : type === 'group'
              ? t.treeItem.kindGroup
              : t.treeItem.kindTab;
    }
  }
}

/**
 * Sets the chip as the drag image: with a copy of the row's icon (for one entry) and the
 * words. The chip stays in the page until the browser took its picture.
 */
export function setDragChip(data: DataTransfer, text: string, icon: Element | null): void {
  const chip = document.createElement('div');
  chip.className = 'drag-chip';
  chip.dataset.dragChip = '';
  chip.setAttribute('aria-hidden', 'true');
  if (icon) {
    const copy = icon.cloneNode(true) as Element;
    copy.removeAttribute('loading');
    copy.classList.add('drag-chip-icon');
    chip.append(copy);
  }
  const words = document.createElement('span');
  words.className = 'drag-chip-text';
  words.textContent = text;
  chip.append(words);
  document.body.append(chip);
  data.setDragImage(chip, 10, 10);
  setTimeout(() => chip.remove(), 0);
}
