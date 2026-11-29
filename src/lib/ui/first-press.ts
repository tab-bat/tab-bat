/**
 * The row under the first press of a double-click. The browser sends `dblclick` to whatever
 * is under the second press; if the list moved in between (the background woke up and the
 * list followed the active tab, rows drawn anew), that was another row, and another entry
 * opened. A double-click acts on the row of its first press instead.
 */
export class FirstPress {
  private rowId: string | undefined;

  /**
   * Notes a press (`mousedown`) anywhere in the page: the first of a series of clicks
   * (`detail` 1) sets the row it was on, or none; later presses of the series keep it.
   */
  press(event: { detail: number; target: EventTarget | null }): void {
    if (event.detail <= 1) this.rowId = rowIdOf(event.target);
  }

  /** The row a double-click is for: the one under its first press, or none. */
  get row(): string | undefined {
    return this.rowId;
  }
}

/** The entry of the row an element is in (`.row[data-id]`), if any. */
function rowIdOf(target: EventTarget | null): string | undefined {
  // Not every target is an element (the page itself, a text node).
  const element = target as Partial<Element> | null;
  return element?.closest?.<HTMLElement>('.row[data-id]')?.dataset.id;
}
