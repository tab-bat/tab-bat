import { t } from '@/lib/i18n';
import { isMac } from '@/lib/platform';

/** A keyboard shortcut: alternative key combinations, each a list of keys, and its action. */
export interface Shortcut {
  keys: string[][];
  action: string;
}

/**
 * The keyboard shortcuts of the tree view, as shown in the help and on the settings page,
 * in the interface language.
 */
export function shortcuts(mac = isMac): Shortcut[] {
  const s = t.shortcuts;
  const { ctrl, shift, enter, space } = s.keys;
  // Many Mac keyboards have no Page, Home, End or forward Delete keys; Macs use ⌘ and the
  // arrows, and the Delete key (⌫) instead.
  const del = mac ? '⌫' : s.keys.delete;
  const [home, end] = mac
    ? [
        [ctrl, '↑'],
        [ctrl, '↓'],
      ]
    : [[s.keys.home], [s.keys.end]];
  const alt = mac ? '⌥' : 'Alt';
  return [
    { keys: [['↑'], ['↓']], action: s.previousNext },
    { keys: [['←'], ['→']], action: s.collapseExpand },
    { keys: [home, end], action: s.firstLast },
    {
      keys: mac
        ? [
            [alt, ctrl, '←'],
            [alt, ctrl, '→'],
          ]
        : [
            [alt, s.keys.home],
            [alt, s.keys.end],
          ],
      action: s.windowFirstLast,
    },
    { keys: [['A']], action: s.activeTab },
    { keys: [['S']], action: s.jumpBack },
    {
      keys: mac
        ? [
            [alt, ctrl, '↑'],
            [alt, ctrl, '↓'],
          ]
        : [
            [alt, s.keys.pageUp],
            [alt, s.keys.pageDown],
          ],
      action: s.openWindows,
    },
    {
      keys: [
        [ctrl, shift, '←'],
        [ctrl, shift, '→'],
      ],
      action: s.collapseAll,
    },
    { keys: [[enter]], action: s.open },
    { keys: [[alt, enter]], action: s.openLastOpen },
    { keys: [['+'], ['−']], action: s.plusMinus },
    { keys: [[space]], action: s.toggleSelection },
    {
      keys: [
        [shift, '↑'],
        [shift, '↓'],
      ],
      action: s.extendSelection,
    },
    { keys: [[ctrl, 'A']], action: s.selectAll },
    { keys: [[del]], action: s.closeOrDelete },
    ...(mac ? [] : [{ keys: [[s.keys.backspace]], action: s.closeKeepSaved }]),
    { keys: [[shift, del]], action: s.deleteWithChildren },
    { keys: [['F2']], action: s.rename },
    { keys: [['F']], action: s.favorite },
    { keys: [[alt, shift, 'F']], action: s.quickList },
    { keys: [[alt, shift, 'Q']], action: s.openTree },
    { keys: [[alt, shift, 'S']], action: s.sidePanel },
    { keys: [['N'], [s.keys.insert]], action: s.insertNote },
    { keys: [[shift, 'N']], action: s.insertSeparator },
    { keys: [[ctrl, enter]], action: s.saveNote },
    {
      keys: [
        [alt, '↑'],
        [alt, '↓'],
      ],
      action: s.moveUpDown,
    },
    {
      keys: [
        [alt, shift, '↑'],
        [alt, shift, '↓'],
      ],
      action: s.moveHeading,
    },
    {
      keys: mac
        ? [
            [alt, shift, ctrl, '←'],
            [alt, shift, ctrl, '→'],
          ]
        : [
            [alt, shift, s.keys.home],
            [alt, shift, s.keys.end],
          ],
      action: s.moveToEdge,
    },
    { keys: [[ctrl, 'X']], action: s.moveByClick },
    { keys: [[mac ? alt : ctrl]], action: s.copyDrag },
    { keys: [['Tab'], [shift, 'Tab']], action: s.indentOutdent },
    { keys: [[ctrl, 'C']], action: s.copy },
    { keys: [[ctrl, 'V']], action: s.paste },
    { keys: [[shift, 'F10']], action: s.contextMenu },
    { keys: [[ctrl, 'F'], ['/']], action: s.search },
    { keys: [[enter], [shift, enter]], action: s.hits },
    { keys: [['Esc']], action: s.escape },
    { keys: [[ctrl, 'Z']], action: s.undo },
    {
      keys: [
        [ctrl, 'Y'],
        [ctrl, shift, 'Z'],
      ],
      action: s.redo,
    },
    { keys: [['?']], action: s.help },
  ];
}
