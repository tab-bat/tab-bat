/**
 * For a dialog with a question, as an attachment: a click on one of its buttons counts only as
 * the first of a series. A question can open between the two clicks of a double-click on what
 * asked for it, and the second one would otherwise answer it, unread.
 */
export function onlyFirstClick(dialog: HTMLElement): () => void {
  const refuse = (event: MouseEvent) => {
    // Keys give 0.
    if (event.detail <= 1 || !(event.target as Element | null)?.closest('button')) return;
    event.preventDefault();
    event.stopPropagation();
  };
  dialog.addEventListener('click', refuse, true);
  return () => dialog.removeEventListener('click', refuse, true);
}
