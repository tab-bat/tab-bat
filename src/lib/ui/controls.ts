/** What gets its keys itself while it has the focus: a button, choice, link or menu. */
const CONTROLS = 'button, select, a, summary, [role="menu"]';

/**
 * Whether a key went to a button, choice, link or menu, which then does with it what it does:
 * Enter presses the button that has the focus. What else takes keys for a whole area (the
 * tree, the quick list, the other devices' rows) leaves them alone then. Null for no target
 * (only `closest` is asked).
 */
export function onControl(target: Pick<Element, 'closest'> | null): boolean {
  return Boolean(target?.closest(CONTROLS));
}
