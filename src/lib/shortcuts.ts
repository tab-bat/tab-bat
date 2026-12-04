import { t } from '@/lib/i18n';
import { own } from '@/lib/guards';
import { isFirefox, isMac } from '@/lib/platform';

/** A keyboard shortcut: alternative key combinations, each a list of keys, and its action. */
export interface Shortcut {
  keys: string[][];
  action: string;
}

/**
 * The keyboard shortcuts of the tree view, as shown in the help and on the settings page,
 * in the interface language. The shortcuts that work anywhere in the browser are the
 * browser's to assign: `browserShortcuts` lists them as the browser reports them.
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
    // A Mac's ⌫ deletes (above), so these two are not there.
    ...(mac
      ? []
      : [
          { keys: [[s.keys.backspace]], action: s.closeKeepSaved },
          { keys: [[shift, s.keys.backspace]], action: s.closeOthersKept },
        ]),
    { keys: [[shift, del]], action: s.deleteWithChildren },
    { keys: [['F2']], action: s.rename },
    { keys: [['F']], action: s.favorite },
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

/** A command as `commands.getAll()` reports it. */
export interface BrowserCommand {
  name?: string;
  shortcut?: string;
  description?: string;
}

/** A shortcut that works anywhere in the browser; no keys when none is set. */
export interface BrowserShortcut {
  name: string;
  keys: string[];
  action: string;
}

/** Modifier symbols a Mac writes in front of the key, without a "+" ("⇧⌥F"). */
const MAC_SYMBOLS = /^[⌘⌥⇧⌃]+/;

/**
 * The keys of a shortcut as the browser writes it ("Alt+Shift+F", on a Mac "⇧⌥F"), with the
 * key names of the interface. Empty when no key is set.
 */
export function shortcutKeys(shortcut: string | undefined, mac = isMac): string[] {
  const text = shortcut?.trim() ?? '';
  if (!text) return [];
  const { ctrl, shift, home, end, pageUp, pageDown, insert, delete: del, space } = t.shortcuts.keys;
  const names: Record<string, string> = {
    // Firefox writes Ctrl for ⌘ on a Mac, and MacCtrl for the Control key there.
    Ctrl: ctrl,
    Command: '⌘',
    MacCtrl: '⌃',
    Alt: mac ? '⌥' : 'Alt',
    Option: '⌥',
    Shift: shift,
    // Chrome writes the keys in the browser's language (German: "Alt+Umschalttaste+Q"); other
    // languages' names stay as the browser wrote them.
    Strg: ctrl,
    Umschalttaste: shift,
    Home: home,
    End: end,
    PageUp: pageUp,
    PageDown: pageDown,
    Insert: insert,
    Delete: del,
    Space: space,
    Up: '↑',
    Down: '↓',
    Left: '←',
    Right: '→',
    Comma: ',',
    Period: '.',
  };
  const symbols = MAC_SYMBOLS.exec(text)?.[0] ?? '';
  const parts =
    text.includes('+') && text.length > 1
      ? text.split('+')
      : [...symbols, ...(text.slice(symbols.length) ? [text.slice(symbols.length)] : [])];
  return parts.map((part) => own(names, part.trim()) ?? part.trim()).filter(Boolean);
}

/**
 * Tab-Bat's shortcuts anywhere in the browser, from what `commands.getAll()` reports: what is
 * really set, also "not set", in the order of the texts. A command without a text of its own
 * (the browser's "activate the extension") shows only when a key is set for it. In Firefox
 * the side panel command opens or closes the sidebar of the current window, and says so.
 */
export function browserShortcuts(
  commands: readonly BrowserCommand[],
  mac = isMac,
  firefox = isFirefox,
): BrowserShortcut[] {
  const texts = firefox
    ? { ...t.shortcuts.commands, 'side-panel': t.shortcuts.sidebarCommand }
    : t.shortcuts.commands;
  const order = Object.keys(texts);
  const rank = (name: string) => {
    const index = order.indexOf(name);
    return index < 0 ? order.length : index;
  };
  return commands
    .flatMap((command): BrowserShortcut[] => {
      const name = command.name ?? '';
      const keys = shortcutKeys(command.shortcut, mac);
      const text = own(texts, name);
      if (text) return [{ name, keys, action: text }];
      if (!keys.length) return [];
      return [{ name, keys, action: command.description?.trim() || t.shortcuts.toolbarButton }];
    })
    .sort((a, b) => rank(a.name) - rank(b.name));
}
