/**
 * After an action whose control went away or was disabled (the shared dialog gave the focus
 * back to it, then the action removed it), the focus moves to `to`, usually the status line
 * that says what happened, instead of falling to the start of the page. A focus the user
 * moved elsewhere meanwhile stays where it is.
 */
export function focusIfLost(to: HTMLElement | undefined): void {
  const active = document.activeElement;
  const lost =
    active === null ||
    active === document.body ||
    !active.isConnected ||
    (active instanceof HTMLElement && active.matches(':disabled'));
  if (lost) to?.focus();
}
