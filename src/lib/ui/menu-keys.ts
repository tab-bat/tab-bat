/**
 * Keys for every menu: ↑/↓ move between the entries (round), Home/End to the first
 * and last, Esc closes, Tab closes as well; the focus goes into the menu when it opens and
 * back to what opened it when it closes. Used as `use:menuKeys={{ onClose }}` on the
 * element with `role="menu"`.
 */
export interface MenuKeysOptions {
  /** Close the menu (Esc, Tab). */
  onClose: () => void;
  /** Where the focus goes back to; else what had it when the menu opened. */
  returnTo?: HTMLElement | null;
  /** Focus the first entry when the menu opens (not for a menu opened by the mouse). */
  focusFirst?: boolean;
  /**
   * Esc first goes here: true when it did something else than closing (back one level, out
   * of a list of choices); then the menu stays open.
   */
  onEscape?: () => boolean;
}

const ITEMS = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';

/**
 * The entries one can go to, in order. An entry marked `aria-disabled` stays one: the keys
 * reach it, so that a screen reader reads why it cannot be used; choosing it does nothing.
 * Only a natively disabled button is skipped.
 */
export function menuItems(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(ITEMS)].filter(
    (item) => !(item as HTMLButtonElement).disabled,
  );
}

/** Where the page was scrolled to. */
export interface ScrollSpot {
  x: number;
  y: number;
}

/**
 * Whether the page really moved since a menu opened. A scroll event can arrive a frame
 * after the scrolling that caused it, so one that comes just after the menu opened may
 * belong to scrolling from before; only a changed position closes the menu.
 */
export function scrolledSince(opened: ScrollSpot | undefined, now: ScrollSpot): boolean {
  return opened === undefined || opened.x !== now.x || opened.y !== now.y;
}

/** Which entry a key goes to from `current` (index), or undefined for keys menus ignore. */
export function nextIndex(key: string, current: number, count: number): number | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case 'ArrowDown':
      return current < 0 ? 0 : (current + 1) % count;
    case 'ArrowUp':
      return current < 0 ? count - 1 : (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return undefined;
  }
}

export function menuKeys(menu: HTMLElement, options: MenuKeysOptions) {
  let current = options;
  const before = current.returnTo ?? (document.activeElement as HTMLElement | null);
  if (current.focusFirst !== false) queueMicrotask(() => menuItems(menu)[0]?.focus());

  const onKeydown = (event: KeyboardEvent) => {
    const items = menuItems(menu);
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape' && current.onEscape?.()) return;
      current.onClose();
      return;
    }
    const index = nextIndex(
      event.key,
      items.indexOf(document.activeElement as HTMLElement),
      items.length,
    );
    if (index === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    items[index]!.focus();
  };
  menu.addEventListener('keydown', onKeydown);
  return {
    update(next: MenuKeysOptions) {
      current = next;
    },
    destroy() {
      menu.removeEventListener('keydown', onKeydown);
      // Back to what opened it, unless the focus went somewhere else on purpose.
      const focus = document.activeElement;
      if (!focus || focus === document.body || menu.contains(focus)) {
        (current.returnTo ?? before)?.focus?.();
      }
    },
  };
}
